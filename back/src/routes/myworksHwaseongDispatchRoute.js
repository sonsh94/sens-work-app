'use strict';

const api = '/api/myworks-hwaseong-dispatch';
const hwaseong = ['화성', 'hs', 'hwaseong'];
const asId = value => String(value ?? '');
const validTask = value => /^[a-zA-Z0-9_:.\-]{1,191}$/.test(value);
const validWorker = value => /^[1-9][0-9]{0,19}$/.test(value);
const dateInKorea = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format();
const isHwaseong = site => hwaseong.includes(String(site ?? '').trim().toLowerCase());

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
    if (row?.planned_date !== date || !isHwaseong(row.site)) continue;
    const id = asId(row.id);
    if (!validTask(id) || ids.has(id)) throw new Error('Invalid MyWorks task identifier');
    ids.add(id);
    tasks.push({
      id,
      orderNo: row.order_no,
      line: row.line_name,
      equipment: row.equipment_name,
      issue: row.issue,
      outcome: row.outcome,
    });
  }
  return tasks;
}

module.exports = function (app, { pool, verify, loadTasks = todayTasks, today = dateInKorea }) {
  const requireHeader = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.get('x-access-token')) return res.status(403).json({ message: '로그인이 필요합니다.' });
    next();
  };

  const ownerOnly = async (req, res, next) => {
    const owner = process.env.SWORKS_HWASEONG_OWNER_USER_ID;
    const userIdx = req.verifiedToken?.userIdx;
    if (!owner || !validWorker(asId(userIdx))) {
      return res.status(403).json({ message: '이 페이지에 접근할 권한이 없습니다.' });
    }
    try {
      const [rows] = await pool.query('SELECT userID FROM Users WHERE userIdx = ? AND status = ?', [userIdx, 'A']);
      if (rows.length !== 1 || rows[0].userID !== owner) {
        return res.status(403).json({ message: '이 페이지에 접근할 권한이 없습니다.' });
      }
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

  app.get(api, requireHeader, verify, ownerOnly, async (req, res) => {
    const date = today();
    const tasks = await getTasks(req, res, date);
    if (!tasks) return;
    try {
      const [[workers], [assignments]] = await Promise.all([
        pool.query('SELECT CAST(userIdx AS CHAR) AS id, nickname AS name, \`group\` AS team FROM Users WHERE status = ? AND LOWER(TRIM(site)) IN (?) ORDER BY nickname, userIdx', ['A', hwaseong]),
        pool.query('SELECT CAST(myworks_id AS CHAR) AS taskId, CAST(worker_user_idx AS CHAR) AS workerId FROM myworks_hwaseong_assignment WHERE planned_date = ?', [date]),
      ]);
      const byTask = new Map(assignments.map(row => [row.taskId, row.workerId]));
      res.json({ date, workers, tasks: tasks.map(task => ({ ...task, workerId: byTask.get(task.id) ?? null })) });
    } catch {
      res.status(503).json({ message: '작업자와 배정 내역을 불러올 수 없습니다.' });
    }
  });

  app.put(`${api}/:taskId`, requireHeader, verify, ownerOnly, async (req, res) => {
    const date = today();
    const { taskId } = req.params;
    const { workerId, date: pageDate } = req.body ?? {};
    if (!validTask(taskId) || (workerId !== null && (typeof workerId !== 'string' || !validWorker(workerId)))) {
      return res.status(400).json({ message: '작업 번호 또는 작업자가 올바르지 않습니다.' });
    }
    if (pageDate !== date) return res.status(409).json({ message: '날짜가 변경됐습니다. 새로고침해 주세요.' });
    const tasks = await getTasks(req, res, date);
    if (!tasks) return;
    if (!tasks.some(task => task.id === taskId)) {
      return res.status(404).json({ message: '오늘 화성 작업에서 이 항목을 찾을 수 없습니다.' });
    }
    try {
      if (workerId === null) {
        await pool.query('DELETE FROM myworks_hwaseong_assignment WHERE planned_date = ? AND myworks_id = ?', [date, taskId]);
      } else {
        const [result] = await pool.query(
          `INSERT INTO myworks_hwaseong_assignment (planned_date, myworks_id, worker_user_idx, updated_by)
           SELECT ?, ?, userIdx, ? FROM Users WHERE userIdx = ? AND status = 'A' AND LOWER(TRIM(site)) IN (?)
           ON DUPLICATE KEY UPDATE worker_user_idx = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP`,
          [date, taskId, req.verifiedToken.userIdx, workerId, hwaseong, workerId, req.verifiedToken.userIdx],
        );
        if (!result.affectedRows) return res.status(400).json({ message: '배정할 수 있는 화성 작업자가 아닙니다.' });
      }
      res.json({ taskId, workerId });
    } catch {
      res.status(503).json({ message: '배정을 저장할 수 없습니다.' });
    }
  });
};
