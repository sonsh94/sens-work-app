'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const register = require('../src/routes/myworksHwaseongDispatchRoute');

test('dispatch restricts reads and writes to the active owner and today’s Hwaseong tasks', async t => {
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
        return [[{ userID: params[0] === '1' ? 'owner-fixture' : 'other-fixture' }]];
      }
      if (sql.includes('nickname AS name')) return [[{ id: '5', name: 'Worker', team: 'Team' }]];
      if (sql.startsWith('SELECT CAST(myworks_id')) return [[{ taskId: 'a1', workerId: '5' }]];
      writes.push({ sql, params });
      return [{ affectedRows: params[3] === '6' ? 0 : 1 }];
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
  for (const token of [undefined, 'invalid', '2']) {
    assert.equal((await send('GET', token)).code, 403);
    assert.equal((await send('PUT', token, { date, workerId: '5' })).code, 403);
  }
  assert.equal(fetch.mock.callCount(), 0);
  const result = await send('GET', '1');
  assert.equal(result.code, 200);
  assert.deepEqual(result.payload.tasks.map(row => [row.id, row.workerId]), [['a1', '5']]);
  assert.equal((await send('PUT', '1', { date, workerId: '5' }, 'a3')).code, 404);
  assert.equal((await send('PUT', '1', { date: '2026-12-03', workerId: '5' })).code, 409);
  assert.equal((await send('PUT', '1', { date, workerId: '6' })).code, 400);
  assert.equal((await send('PUT', '1', { date, workerId: '5' })).payload.workerId, '5');
  assert.equal((await send('PUT', '1', { date, workerId: null })).payload.workerId, null);
  assert.equal(writes.length, 3);
});
