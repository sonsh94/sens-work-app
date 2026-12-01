'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, timeMinutes } = require('../src/services/overseasWorkload');
const row = (patch={}) => ({event_id:1, userdb_id:9, engineer_name:'손민균', task_date:'2026-12-01',
  country:'TW', work_type:'SET UP', role:'main', start_time:'09:00:00', end_time:'18:00:00',
  none_time:60, move_time:30, ...patch});
test('net, NONE and MOVE are separate and add up to total person-hours', () => {
  const s=summarize([row()]).summary;
  assert.equal(s.minutes,480); assert.equal(s.noneMinutes,60); assert.equal(s.moveMinutes,30); assert.equal(s.totalMinutes,570);
});
test('shared event counts once, person hours sum across workers', () => {
  const result=summarize([row(),row({userdb_id:10,engineer_name:'손석현',role:'support'})]);
  assert.equal(result.summary.jobs,1); assert.equal(result.summary.people,2);
  assert.equal(result.summary.totalMinutes,1140); assert.equal(result.daily[0].jobs,1);
  assert.equal(result.workers.reduce((s,p)=>s+p.jobs,0),2);
});
test('recorded person-day denominator deduplicates multiple jobs on a day', () => {
  const result=summarize([row(),row({event_id:2}),row({event_id:3,task_date:'2026-12-02'})]);
  assert.equal(result.summary.personDays,2); assert.equal(result.workers[0].days,2);
  assert.equal(result.workers[0].minutesPerDay,855);
});
test('missing or reversed time keeps jobs but flags and excludes net time', () => {
  for (const patch of [{start_time:null},{end_time:'08:00:00'},{none_time:600},{start_time:'25:00:00'}]) {
    const result=summarize([row(patch)]);
    assert.equal(result.summary.jobs,1); assert.equal(result.summary.minutes,0); assert.equal(result.summary.missing,1);
  }
});
test('zero duration is valid; time across midnight needs dates', () => {
  assert.equal(timeMinutes(row({start_time:'09:00:00',end_time:'09:00:00',none_time:0})),0);
  assert.equal(timeMinutes(row({start_time:'23:00:00',end_time:'01:00:00'})),null);
});
test('stable IDs distinguish identical names, unmapped names stay visible', () => {
  const result=summarize([row(),row({userdb_id:10}),row({userdb_id:null})]);
  assert.equal(result.workers.length,3);
  assert.ok(result.workers.some(p=>p.key==='name:손민균'));
});
test('details restricted to chosen person and paginated without truncating totals', () => {
  const rows=Array.from({length:105},(_,i)=>row({event_id:i+1}));
  rows.push(row({userdb_id:10,event_id:200}));
  const result=summarize(rows,'id:9',2);
  assert.equal(result.details.rows.length,5); assert.equal(result.details.total,105);
  assert.equal(result.summary.jobs,106); assert.equal(result.summary.people,2);
});
test('empty data has finite zero values and no ghost people', () => {
  const result=summarize([]);
  assert.equal(result.summary.minutesPerDay,0);assert.deepEqual(result.workers,[]);
  assert.equal(result.summary.totalMinutes,0);
});

test('invalid NONE and non-finite MOVE do not inflate totals', () => {
  const result=summarize([row({none_time:600,move_time:'Infinity'})]);
  assert.equal(result.summary.noneMinutes,0);assert.equal(result.summary.moveMinutes,0);
  assert.equal(result.summary.totalMinutes,0);assert.equal(result.summary.missing,1);
});
