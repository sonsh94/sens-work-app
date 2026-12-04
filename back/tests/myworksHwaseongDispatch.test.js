'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const register = require('../src/routes/myworksHwaseongDispatchRoute');

test('Hwaseong workers can change only their own interest and only authorized accounts see applicants', async t => {
  const originalOwner = process.env.SWORKS_HWASEONG_OWNER_USER_ID;
  const originalViewers = process.env.SWORKS_HWASEONG_APPLICANT_VIEWER_IDS;
  t.after(() => {
    if (originalViewers === undefined) delete process.env.SWORKS_HWASEONG_APPLICANT_VIEWER_IDS;
    else process.env.SWORKS_HWASEONG_APPLICANT_VIEWER_IDS = originalViewers;
    if (originalOwner === undefined) delete process.env.SWORKS_HWASEONG_OWNER_USER_ID;
    else process.env.SWORKS_HWASEONG_OWNER_USER_ID = originalOwner;
  });
  process.env.SWORKS_HWASEONG_OWNER_USER_ID = 'owner-fixture';
  process.env.SWORKS_HWASEONG_APPLICANT_VIEWER_IDS = '3, 6';
  const routes = {};
  const writes = [];
  const date = '2026-12-04';
  const app = {
    get: (path, ...handlers) => { routes[path.endsWith("/access") ? "ACCESS" : "GET"] = handlers; },
    put: (_, ...handlers) => { routes.PUT = handlers; },
  };
  const pool = {
    async query(sql, params) {
      if (sql.startsWith('SELECT userID')) {
        const users = {
          1: { userID: 'owner-fixture', site: 'HS', group: 'PEE1' },
          2: { userID: 'worker-fixture', site: 'HS', group: 'PEE1' },
          3: { userID: 'other-site', site: 'PT', group: 'PEE1' },
          6: { userID: 'viewer-fixture', site: 'HS', group: 'PEE1' },
          5: { userID: 'other-group', site: 'HS', group: 'PEE2' },
        };
        return [users[params[0]] ? [users[params[0]]] : []];
      }
      if (sql.startsWith('SELECT CAST(myworks_id')) return [params[1] === '2' ? [{ taskId: 'a1' }] : []];
      if (sql.includes('Users.nickname')) return [[{ taskId: 'a1', name: 'Worker', team: 'Team' }]];
      writes.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  };
  register(app, {
    pool,
    today: () => date,
    verify(req, res, next) {
      if (req.token === 'invalid') return res.status(403).json({});
      req.verifiedToken = { userIdx: req.token };
      return next();
    },
  });
  const fetch = t.mock.method(global, 'fetch', async url => {
    assert.match(url, /month=2026-12&include_today=1$/);
    return {
      ok: true,
      json: async () => ({
        sites: [{ site: 'HS', total: 6 }],
        details: [
          { id: 'a1', planned_date: date, site: 'HS', site_code: 'HS', division: ' ds ', requested_at: '2026-12-04 13:15:00', equipment_name: 'INTEGER', issue: 'Repair' },
          { id: 'a7', planned_date: date, site: 'HS', division: 'DS', requested_at: '2026-12-04T06:20:00Z' },
          { id: 'a8', planned_date: date, site: 'HS', division: 'DS', requested_at: '2026-12-04' },
          { id: 'a4', planned_date: date, site: 'HS', site_code: 'HS', division: 'DC' },
          { id: 'a5', planned_date: date, site: 'HS', site_code: 'PT', division: 'DS' },
          { id: 'a6', planned_date: date, site: '평택', site_code: 'HS', division: '' },
          { id: 'a2', planned_date: '2026-12-03', site: '화성' },
          { id: 'a3', planned_date: date, site: '평택' },
        ],
      }),
    };
  });
  async function send(method, token, body = {}, taskId = 'a1') {
    const req = { get: () => token, token, body, params: { taskId } };
    const res = {
      code: 200,
      set() {},
      end() {},
      status(code) { this.code = code; return this; },
      json(payload) { this.payload = payload; },
    };
    const run = async index => {
      let next;
      await routes[method][index](req, res, () => { next = run(index + 1); return next; });
      await next;
    };
    await run(0);
    return res;
  }
  for (const token of [undefined, 'invalid', '3', '4', '5']) {
    assert.equal((await send('ACCESS', token)).code, 403);
    assert.equal((await send('GET', token)).code, 403);
    assert.equal((await send('PUT', token, { date, interested: true })).code, 403);
  }
  assert.equal((await send('ACCESS', '2')).code, 204);
  assert.equal(fetch.mock.callCount(), 0);
  const ownerView = (await send('GET', '1')).payload;
  assert.equal(ownerView.canApply, true);
  assert.deepEqual(ownerView.tasks.find(row => row.id === 'a1').applicants, [{ name: 'Worker', team: 'Team' }]);
  const workerView = (await send('GET', '2')).payload;
  assert.equal(workerView.canApply, true);
  assert.deepEqual(workerView.tasks.map(row => [row.id, row.interested]), [['a7', false], ['a1', true], ['a8', false]]);
  assert.equal('applicants' in workerView.tasks[0], false);
  const delegatedView = (await send('GET', '6')).payload;
  assert.equal(delegatedView.isOwner, true);
  assert.deepEqual(delegatedView.tasks.find(row => row.id === 'a1').applicants, [{ name: 'Worker', team: 'Team' }]);
  assert.deepEqual(workerView.tasks.map(row => row.requestedAt), [
    Date.parse('2026-12-04T15:20:00+09:00'),
    Date.parse('2026-12-04T13:15:00+09:00'),
    null,
  ]);
  for (const excluded of ['a2', 'a3', 'a4', 'a5', 'a6']) {
    assert.equal((await send('PUT', '2', { date, interested: true }, excluded)).code, 404);
  }
  assert.equal((await send('PUT', '2', { date: '2026-12-03', interested: true })).code, 409);
  assert.equal((await send('PUT', '2', { date, workerId: '1' })).code, 400);
  assert.equal((await send('PUT', '2', { date, interested: true, workerId: '1' })).payload.interested, true);
  assert.equal((await send('PUT', '2', { date, interested: false })).payload.interested, false);
  assert.deepEqual(writes.map(write => write.params), [[date, 'a1', '2'], [date, 'a1', '2']]);
});
