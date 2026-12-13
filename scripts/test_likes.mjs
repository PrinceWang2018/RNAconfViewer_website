// Test of the likes counter of the website's Worker (worker/likes.js, worker/index.js) without Cloudflare:
//
//     node scripts/test_likes.mjs
//
// The D1 database is stood in for by SQLite in memory (node:sqlite, Node 22.5 or newer), which runs the same
// SQL: the upsert, RETURNING and the "no such table" error of the first like are the real ones.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import * as likes from '../worker/likes.js';

class Statement {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Statement(this.db, this.sql, args); }
  exec() {
    let st;
    try { st = this.db.prepare(this.sql); } catch (e) { throw new Error('D1_ERROR: ' + e.message + ': SQLITE_ERROR'); }
    if (/^\s*select|returning/i.test(this.sql)) return { results: st.all(...this.args) };
    st.run(...this.args);
    return { results: [] };
  }
  async first() { return this.exec().results[0] ?? null; }
  async all() { return this.exec(); }
  async run() { return this.exec(); }
}

class FakeD1 {
  constructor() { this.db = new DatabaseSync(':memory:'); this.batches = 0; }
  prepare(sql) { return new Statement(this.db, sql); }
  async batch(statements) {               // all or nothing, as D1 does it
    this.batches += 1;
    this.db.exec('BEGIN');
    try {
      const out = statements.map((s) => s.exec());
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  tables() { return this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name); }
}

const SITE = 'https://www.rnaconfviewer.com';
const env = { FEEDBACK_DB: new FakeD1(), ASSETS: { fetch: async () => new Response('static file', { status: 200 }) } };
const call = (path, init) => worker.fetch(new Request(SITE + path, init), env, {});
const post = (body, headers = { 'content-type': 'application/json' }) =>
  call('/api/likes', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const json = async (r) => ({ status: r.status, ...(await r.json()) });

let passed = 0;
async function test(name, fn) { await fn(); passed += 1; console.log('ok  ' + name); }

await test('before the first like the number is 0 and nothing is created', async () => {
  const r = await call('/api/likes');
  assert.deepEqual(await json(r), { status: 200, ok: true, count: 0 });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(env.FEEDBACK_DB.tables(), []);
});

await test('the first like creates the tables; likes add up', async () => {
  assert.deepEqual(await json(await post({ n: 1 })), { status: 200, ok: true, count: 1, added: 1 });
  assert.deepEqual(env.FEEDBACK_DB.tables(), ['likes', 'likes_daily']);
  assert.deepEqual(await json(await post({ n: 5 })), { status: 200, ok: true, count: 6, added: 5 });
  assert.deepEqual(await json(await post({})), { status: 200, ok: true, count: 7, added: 1 });        // no n: one like
  assert.deepEqual(await json(await call('/api/likes')), { status: 200, ok: true, count: 7 });
  assert.equal((await call('/api/likes', { method: 'HEAD' })).status, 200);
});

await test('one request adds at most MAX_BATCH; a fraction is rounded down', async () => {
  assert.equal(likes.MAX_BATCH, 100);
  assert.deepEqual(await json(await post({ n: 100000 })), { status: 200, ok: true, count: 107, added: 100 });
  assert.deepEqual(await json(await post({ n: 2.9 })), { status: 200, ok: true, count: 109, added: 2 });
  assert.deepEqual(await json(await post({ n: '3' })), { status: 200, ok: true, count: 112, added: 3 });
});

await test('what is not a like is refused and changes nothing', async () => {
  for (const n of [0, -3, 'many', null, 0.5, NaN]) assert.equal((await post({ n })).status, 400, 'n = ' + n);
  assert.equal((await post('{not json')).status, 400);
  assert.equal((await post('n=5', { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await post('{"n":5}', { 'content-type': 'text/plain' })).status, 415);
  const put = await call('/api/likes', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"n":5}' });
  assert.equal(put.status, 405);
  assert.equal(put.headers.get('allow'), 'GET, HEAD, POST');
  assert.equal((await call('/api/likes', { method: 'DELETE' })).status, 405);
  assert.deepEqual(await json(await call('/api/likes')), { status: 200, ok: true, count: 112 });
});

await test('a page of another website cannot add likes; this website can', async () => {
  const other = await post({ n: 1 }, { 'content-type': 'application/json', origin: 'https://example.org' });
  assert.equal(other.status, 403);
  const own = await post({ n: 1 }, { 'content-type': 'application/json', origin: SITE });
  assert.deepEqual(await json(own), { status: 200, ok: true, count: 113, added: 1 });
});

await test('many likes at the same time are all counted', async () => {
  const all = await Promise.all(Array.from({ length: 60 }, () => post({ n: 2 })));
  assert.ok(all.every((r) => r.status === 200));
  assert.deepEqual(await json(await call('/api/likes')), { status: 200, ok: true, count: 233 });
});

await test('the days are counted apart, newest first, and add up to the total', async () => {
  const db = new FakeD1();
  assert.deepEqual(await likes.summary(db), { total: 0, updated: null, days: [] });
  assert.equal(await likes.add(db, 3, new Date('2026-12-10T23:59:59Z')), 3);
  assert.equal(await likes.add(db, 4, new Date('2026-12-11T00:00:01Z')), 7);
  assert.equal(await likes.add(db, 1, new Date('2026-12-11T15:00:00Z')), 8);
  const s = await likes.summary(db);
  assert.equal(s.total, 8);
  assert.equal(s.updated, '2026-12-11T15:00:00.000Z');
  assert.deepEqual(s.days.map((d) => [d.day, Number(d.count)]), [['2026-12-11', 5], ['2026-12-10', 3]]);
  assert.deepEqual((await likes.summary(db, 1)).days.length, 1);
  assert.equal(await likes.total(db), 8);
});

await test('a failed write leaves both counters as they were', async () => {
  const db = new FakeD1();
  await likes.add(db, 2, new Date('2026-12-11T10:00:00Z'));
  db.db.exec('DROP TABLE likes_daily');                 // the second statement of the batch now fails ...
  db.db.exec('CREATE TABLE likes_daily (day TEXT PRIMARY KEY, count INTEGER NOT NULL CHECK (count < 0))');
  await assert.rejects(likes.add(db, 5, new Date('2026-12-11T11:00:00Z')));
  assert.equal(await likes.total(db), 2);               // ... and the first one is undone
});

await test('without the database the answer says so; a broken one does not break the site', async () => {
  const none = await worker.fetch(new Request(SITE + '/api/likes'), { ASSETS: env.ASSETS }, {});
  assert.equal(none.status, 503);
  const broken = { prepare() { throw new Error('D1_ERROR: the database is offline'); }, batch() { throw new Error('offline'); } };
  const r = await worker.fetch(new Request(SITE + '/api/likes'), { FEEDBACK_DB: broken, ASSETS: env.ASSETS }, {});
  assert.deepEqual(await json(r), { status: 500, ok: false, error: 'The counter is not available at the moment.' });
});

await test('the other addresses of the Worker are as before', async () => {
  assert.equal((await call('/api/feedback')).status, 405);
  assert.equal(await (await call('/download')).text(), 'static file');
  assert.equal((await call('/admin/stats')).status, 401);
  assert.equal((await call('/api/likes/extra')).status, 200);        // not an address of the counter: a static file (404 page on the site)
  assert.equal(await (await call('/api/likes/extra')).text(), 'static file');
});

console.log(`\n${passed} tests passed`);
