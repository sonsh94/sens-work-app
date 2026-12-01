'use strict';
const { pool } = require('../../config/database');
const { summarize } = require('../services/overseasWorkload');

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
exports.get = async (req, res) => {
  const q = req.query;
  if (!validDate(q.from) || !validDate(q.to) || q.from > q.to) {
    return res.status(400).json({ error: '올바른 조회 시작일과 종료일을 입력해주세요.' });
  }
  if ((Date.parse(q.to) - Date.parse(q.from)) / 86400000 > 731) {
    return res.status(400).json({ error: '조회 기간은 최대 2년입니다.' });
  }
  const cond = ["e.approval_status = 'APPROVED'", "NULLIF(TRIM(e.country), '') IS NOT NULL",
    "UPPER(TRIM(e.country)) <> 'KR'", 'e.task_date >= ?', 'e.task_date <= ?'];
  const vals = [q.from, q.to];
  for (const [param, column] of [['group','e.\`group\`'],['site','e.site'],['country','UPPER(TRIM(e.country))'],['type','e.work_type']]) {
    if (q[param]) { cond.push(column + ' = ?'); vals.push(q[param]); }
  }
  // Select entire matched events, then restrict workers for a person's contribution.
  if (q.worker) { cond.push('w.engineer_name LIKE ?'); vals.push('%' + q.worker + '%'); }
  let conn;
  try {
    conn = await pool.getConnection(async c => c);
    const [rows] = await conn.query(
      "SELECT e.id AS event_id, e.work_code, e.task_name, DATE_FORMAT(e.task_date, '%Y-%m-%d') AS task_date," +
      " UPPER(TRIM(e.country)) AS country, e.\`group\` AS group_name, e.site, e.work_type, e.equipment_name," +
      " w.userdb_id, w.engineer_name, w.role, w.start_time, w.end_time, w.none_time, w.move_time" +
      ' FROM wl_event e JOIN wl_worker w ON w.event_id = e.id WHERE ' + cond.join(' AND '), vals
    );
    const page = Math.max(1, Math.floor(Number(q.page) || 1));
    res.json(summarize(rows, String(q.person || ''), page));
  } catch (err) {
    console.error('overseas workload:', err);
    res.status(500).json({ error: '해외출장 업무량을 조회하지 못했습니다. 다시 시도해주세요.' });
  } finally { if (conn) conn.release(); }
};
