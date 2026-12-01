'use strict';

// All aggregates share the same filtered rows; event counts never count workers twice.
const safeMinutes = value => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
function noneMinutesFor(row) {
  const none = safeMinutes(row.none_time);
  const span = timeMinutes({ ...row, none_time: 0 });
  return span !== null && none > span ? 0 : none;
}
function summarize(rows, personKey = '', page = 1) {
  const people = new Map(), days = new Map(), countries = new Map(), types = new Map();
  const events = new Set(), personDays = new Set();
  let minutes = 0, noneMinutes = 0, moveMinutes = 0, missing = 0;
  const details = [];
  const addBucket = (map, key, row, net) => {
    if (!map.has(key)) map.set(key, { label: key, events: new Set(), minutes: 0 });
    const b = map.get(key); b.events.add(String(row.event_id)); b.minutes += net;
    b.noneMinutes = (b.noneMinutes || 0) + noneMinutesFor(row);
    b.moveMinutes = (b.moveMinutes || 0) + safeMinutes(row.move_time);
  };
  for (const row of rows) {
    const key = row.userdb_id != null ? 'id:' + row.userdb_id : 'name:' + row.engineer_name;
    if (!people.has(key)) people.set(key, { key, name: row.engineer_name, events: new Set(), days: new Set(), countries: new Set(), minutes: 0, noneMinutes: 0, moveMinutes: 0, missing: 0, main: new Set(), support: new Set() });
    const p = people.get(key);
    const duration = timeMinutes(row);
    const net = duration === null ? 0 : duration;
    const move = safeMinutes(row.move_time);
    const none = noneMinutesFor(row);
    const id = String(row.event_id);
    events.add(id); personDays.add(key + ':' + row.task_date);
    p.events.add(id); p.days.add(row.task_date); p.countries.add(row.country);
    if (row.role === 'main') p.main.add(id);
    if (row.role === 'support') p.support.add(id);
    p.minutes += net; p.noneMinutes += none; p.moveMinutes += move;
    p.missing += duration === null ? 1 : 0;
    minutes += net; noneMinutes += none; moveMinutes += move; missing += duration === null ? 1 : 0;
    addBucket(days, row.task_date, row, net);
    addBucket(countries, row.country, row, net);
    addBucket(types, row.work_type || '미분류', row, net);
    if (personKey === key) details.push({ ...row, minutes: duration, noneMinutes: none, moveMinutes: move, totalMinutes: duration === null ? null : duration + none + move });
  }
  const buckets = map => [...map.values()].map(b => ({ label: b.label, jobs: b.events.size, minutes: b.minutes, noneMinutes: b.noneMinutes, moveMinutes: b.moveMinutes, totalMinutes: b.minutes + b.noneMinutes + b.moveMinutes }));
  const workers = [...people.values()].map(p => ({
    key: p.key, name: p.name, jobs: p.events.size, days: p.days.size,
    countries: [...p.countries].sort(), minutes: p.minutes, noneMinutes: p.noneMinutes, moveMinutes: p.moveMinutes, totalMinutes: p.minutes + p.noneMinutes + p.moveMinutes,
    main: p.main.size, support: p.support.size, missing: p.missing,
    minutesPerDay: p.days.size ? (p.minutes + p.noneMinutes + p.moveMinutes) / p.days.size : 0
  })).sort((a,b) => b.totalMinutes - a.totalMinutes || b.jobs - a.jobs || a.name.localeCompare(b.name));
  details.sort((a,b) => b.task_date.localeCompare(a.task_date) || b.event_id - a.event_id);
  return {
    summary: { jobs: events.size, people: workers.length, minutes, noneMinutes, moveMinutes, totalMinutes: minutes + noneMinutes + moveMinutes, personDays: personDays.size,
      minutesPerDay: personDays.size ? (minutes + noneMinutes + moveMinutes) / personDays.size : 0, missing, records: rows.length },
    workers, daily: buckets(days).sort((a,b) => a.label.localeCompare(b.label)),
    countries: buckets(countries), types: buckets(types),
    details: { rows: details.slice((page - 1) * 100, page * 100), total: details.length, page, pageSize: 100 }
  };
}
function timeMinutes(row) {
  const parse = value => {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value || ''));
    if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] || 0) > 59) return null;
    return +m[1] * 60 + +m[2] + +(m[3] || 0) / 60;
  };
  const start = parse(row.start_time), end = parse(row.end_time);
  const none = Number(row.none_time || 0);
  if (start === null || end === null || end < start || !Number.isFinite(none) || none < 0 || none > end - start) return null;
  return Math.floor(end - start - none);
}
module.exports = { summarize, timeMinutes };
