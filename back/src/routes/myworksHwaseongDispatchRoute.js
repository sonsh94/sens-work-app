'use strict';

const api = '/api/myworks-hwaseong-dispatch';
const hwaseong = ['화성', 'hs', 'hwaseong'];
const asId = value => String(value ?? '');
const validTask = value => /^[a-zA-Z0-9_:.\-]{1,191}$/.test(value);
const validUserId = value => /^[1-9][0-9]{0,19}$/.test(value);
const dateInKorea = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format();
const isHwaseong = site => hwaseong.includes(String(site ?? '').trim().toLowerCase());
function requestTimestamp(value) {
  const time = String(value ?? '').trim().replace(' ', 'T');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(time)) return null;
  const timestamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(time) ? time : time + '+09:00');
  return Number.isFinite(timestamp) ? timestamp : null;
}


async function todayTasks(date, token) {
  const query = new URLSearchParams({ month: date.slice(0, 7), include_today: '1' });
  const response = await fetch(`http://127.0.0.1:3001/api/myworks-execution/report?${query}`, {
    headers: { 'x-access-token': token, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('MyWorks report unavailable');
  const report = await response.json();
  if (!Array.isArray(report.details)) throw new Error('Invalid MyWorks report');

  const siteTotals = (report.sites ?? []).filter(row => isHwaseong(row.site));
  const expected = siteTotals.reduce((total, row) => total + Number(row.total), 0);
  const available = report.details.filter(row => isHwaseong(row?.site)).length;
  if (available < expected) throw new Error('MyWorks report omits task details');

  const tasks = [];
  const ids = new Set();
  for (const row of report.details) {
    if (row?.planned_date !== date || !isHwaseong(row.site_code || row.site)) continue;
    if (!Object.hasOwn(row, 'division')) throw new Error('MyWorks report omits division');
    if (String(row.division ?? '').trim().toUpperCase() !== 'DS') continue;
    const id = asId(row.id);
    if (!validTask(id) || ids.has(id)) throw new Error('Invalid MyWorks task identifier');
    ids.add(id);
    tasks.push({
      id,
      requestedAt: requestTimestamp(row.requested_at),
      line: row.line_name,
      equipment: row.equipment_name,
      issue: row.issue,
    });
  }
  return tasks.sort((a, b) => (b.requestedAt ?? -Infinity) - (a.requestedAt ?? -Infinity) || a.id.localeCompare(b.id));
}

module.exports = function (app, { pool, verify, loadTasks = todayTasks, today = dateInKorea }) {
  const requireHeader = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.get('x-access-token')) return res.status(403).json({ message: '로그인이 필요합니다.' });
    next();
  };

  const requireParticipant = async (req, res, next) => {
    const owner = process.env.SWORKS_HWASEONG_OWNER_USER_ID;
    const userIdx = req.verifiedToken?.userIdx;
    if (!owner || !validUserId(asId(userIdx))) {
      return res.status(403).json({ message: '이 페이지에 접근할 권한이 없습니다.' });
    }
    try {
      const [rows] = await pool.query('SELECT userID, site, `group` FROM Users WHERE userIdx = ? AND status = ?', [userIdx, 'A']);
      const [user] = rows;
      const applicantViewers = (process.env.SWORKS_HWASEONG_APPLICANT_VIEWER_IDS || '').split(',').map(value => value.trim());
      const canViewApplicants = user?.userID === owner || applicantViewers.includes(asId(userIdx));
      const eligible = String(user?.group ?? '').trim().toUpperCase() === 'PEE1' &&
        String(user?.site ?? '').trim().toUpperCase() === 'HS';
      if (!eligible) {
        return res.status(403).json({ message: 'PEE1 그룹의 HS 사이트 계정만 이용할 수 있습니다.' });
      }
      req.hwaseongParticipant = { id: asId(userIdx), canViewApplicants };
      next();
    } catch {
      res.status(503).json({ message: '접근 권한을 확인할 수 없습니다.' });
    }
  };

  const getTasks = async (req, res, date) => {
    try {
      return await loadTasks(date, req.get('x-access-token'));
    } catch {
      res.status(502).json({ message: 'MyWorks 작업을 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.' });
      return null;
    }
  };

  app.get(`${api}/access`, requireHeader, verify, requireParticipant, (_req, res) => res.status(204).end());

  app.get(api, requireHeader, verify, requireParticipant, async (req, res) => {
    const date = today();
    const tasks = await getTasks(req, res, date);
    if (!tasks) return;
    const { id, canViewApplicants } = req.hwaseongParticipant;
    try {
      const [mine] = await pool.query(
        'SELECT CAST(myworks_id AS CHAR) AS taskId FROM myworks_hwaseong_interest WHERE planned_date = ? AND user_idx = ?',
        [date, id],
      );
      const selected = new Set(mine.map(row => row.taskId));
      const applicants = new Map();
      if (canViewApplicants) {
        const [rows] = await pool.query(
          `SELECT CAST(interest.myworks_id AS CHAR) AS taskId,
                  Users.nickname AS name, Users.\`group\` AS team
             FROM myworks_hwaseong_interest AS interest
             LEFT JOIN Users ON Users.userIdx = interest.user_idx
            WHERE interest.planned_date = ?
            ORDER BY Users.nickname, interest.user_idx`,
          [date],
        );
        for (const { taskId, name, team } of rows) {
          if (!applicants.has(taskId)) applicants.set(taskId, []);
          applicants.get(taskId).push({ name: name || '이름 확인 불가', team });
        }
      }
      res.json({
        date, canApply: true, isOwner: canViewApplicants,
        tasks: tasks.map(task => ({
          ...task,
          interested: selected.has(task.id),
          ...(canViewApplicants ? { applicants: applicants.get(task.id) ?? [] } : {}),
        })),
      });
    } catch {
      res.status(503).json({ message: '참여 신청 내역을 불러올 수 없습니다.' });
    }
  });

  app.put(`${api}/:taskId`, requireHeader, verify, requireParticipant, async (req, res) => {
    const { id } = req.hwaseongParticipant;
    const date = today();
    const { taskId } = req.params;
    const { interested, date: pageDate } = req.body ?? {};
    if (!validTask(taskId) || typeof interested !== 'boolean') {
      return res.status(400).json({ message: '작업 번호 또는 참여 신청 상태가 올바르지 않습니다.' });
    }
    if (pageDate !== date) return res.status(409).json({ message: '날짜가 변경됐습니다. 새로고침해 주세요.' });
    const tasks = await getTasks(req, res, date);
    if (!tasks) return;
    if (!tasks.some(task => task.id === taskId)) {
      return res.status(404).json({ message: '오늘 화성 작업에서 이 항목을 찾을 수 없습니다.' });
    }
    try {
      if (interested) {
        await pool.query(
          `INSERT INTO myworks_hwaseong_interest (planned_date, myworks_id, user_idx)
           VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE user_idx = user_idx`,
          [date, taskId, id],
        );
      } else {
        await pool.query(
          'DELETE FROM myworks_hwaseong_interest WHERE planned_date = ? AND myworks_id = ? AND user_idx = ?',
          [date, taskId, id],
        );
      }
      res.json({ taskId, interested });
    } catch {
      res.status(503).json({ message: '참여 신청을 저장할 수 없습니다.' });
    }
  });
};
