'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const register = require('../src/routes/myworksHwaseongDispatchRoute');

test('Hwaseong workers can change only their own interest and only the owner sees applicants', async t => {
  const originalOwner = process.env.SWORKS_HWASEONG_OWNER_USER_ID;
  t.after(() => {
    if (originalOwner === undefined) delete process.env.SWORKS_HWASEONG_OWNER_USER_ID;
    else process.env.SWORKS_HWASEONG_OWNER_USER_ID = originalOwner;
  });
  process.env.SWORKS_HWASEONG_OWNER_USER_ID = 'owner-fixture';
  const routes = {};
  const writes = [];
  const date = '2026-12-04';
  const app = {
    get: (_, ...handlers) => { routes.GET = handlers; },
    put: (_, ...handlers) => { routes.PUT = handlers; },
  };
  const pool = {
    async query(sql, params) {
      if (sql.startsWith('SELECT userID')) {
        const users = {
          1: { userID: 'owner-fixture', site: '평택' },
          2: { userID: 'worker-fixture', site: 'HS' },
          3: { userID: 'other-fixture', site: '평택' },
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
        sites: [{ site: 'HS', total: 2 }],
        details: [
          { id: 'a1', planned_date: date, site: 'HS', issue: 'Repair' },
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
  for (const token of [undefined, 'invalid', '3', '4']) {
    assert.equal((await send('GET', token)).code, 403);
    assert.equal((await send('PUT', token, { date, interested: true })).code, 403);
  }
  assert.equal(fetch.mock.callCount(), 0);
  const ownerView = (await send('GET', '1')).payload;
  assert.equal(ownerView.canApply, false);
  assert.deepEqual(ownerView.tasks[0].applicants, [{ name: 'Worker', team: 'Team' }]);
  assert.equal((await send('PUT', '1', { date, interested: true })).code, 403);
  const workerView = (await send('GET', '2')).payload;
  assert.equal(workerView.canApply, true);
  assert.deepEqual(workerView.tasks.map(row => [row.id, row.interested]), [['a1', true]]);
  assert.equal('applicants' in workerView.tasks[0], false);
  assert.equal((await send('PUT', '2', { date, interested: true }, 'a3')).code, 404);
  assert.equal((await send('PUT', '2', { date: '2026-12-03', interested: true })).code, 409);
  assert.equal((await send('PUT', '2', { date, workerId: '1' })).code, 400);
  assert.equal((await send('PUT', '2', { date, interested: true, workerId: '1' })).payload.interested, true);
  assert.equal((await send('PUT', '2', { date, interested: false })).payload.interested, false);
  assert.deepEqual(writes.map(write => write.params), [[date, 'a1', '2'], [date, 'a1', '2']]);
});
