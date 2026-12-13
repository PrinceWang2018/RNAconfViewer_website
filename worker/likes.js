// /api/likes — the thumbs-up button of the home page. (Part of the site's Worker, worker/index.js; setup in
// README_for_developer.md, "Likes".)
//
//   GET  /api/likes          {ok: true, count}            the number of likes
//   POST /api/likes {"n": k}  {ok: true, count, added}    adds k likes (1 to MAX_BATCH) and gives the new number
//
// Anyone may click as often as they like; the page sends the clicks of about a second together, which is what
// n is for. Nothing about the visitor is kept: no address, no cookie, no time of a click. The D1 database of
// the feedback form (binding FEEDBACK_DB) holds two counters: the total (table likes, one row) and the likes
// of each UTC day (table likes_daily), which /admin/stats lists. Both tables are created with the first like.
//
// A POST must be JSON and, when the browser names the page it comes from, that page must be on this site: the
// button of another website cannot add likes through its visitors' browsers. A program that calls the address
// directly can; the number is a show of hands, not a measurement.

export const MAX_BATCH = 100;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS likes (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  count INTEGER NOT NULL DEFAULT 0,
  updated TEXT
)`,
  `CREATE TABLE IF NOT EXISTS likes_daily (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
)`,
];

function reply(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) },
  });
}

const noTable = (e) => /no such table/i.test(String((e && e.message) || e));

// The number of likes; 0 before the first one (the tables do not exist yet).
export async function total(db) {
  try {
    const row = await db.prepare('SELECT count FROM likes WHERE id = 1').first();
    return row ? Number(row.count) : 0;
  } catch (e) {
    if (noTable(e)) return 0;
    throw e;
  }
}

// Adds n likes to the total and to the day; returns the new total.
export async function add(db, n, now = new Date()) {
  const statements = () => [
    db.prepare('INSERT INTO likes (id, count, updated) VALUES (1, ?1, ?2) ' +
      'ON CONFLICT(id) DO UPDATE SET count = count + excluded.count, updated = excluded.updated RETURNING count')
      .bind(n, now.toISOString()),
    db.prepare('INSERT INTO likes_daily (day, count) VALUES (?1, ?2) ' +
      'ON CONFLICT(day) DO UPDATE SET count = count + excluded.count').bind(now.toISOString().slice(0, 10), n),
  ];
  let done;
  try {
    done = await db.batch(statements());
  } catch (e) {
    if (!noTable(e)) throw e;
    await db.batch(SCHEMA.map((q) => db.prepare(q)));
    done = await db.batch(statements());
  }
  return Number(done[0].results[0].count);
}

// For the owner's statistics page: {total, updated, days: [{day, count}, ...]} (newest day first), or null.
export async function summary(db, days = 31) {
  try {
    const row = await db.prepare('SELECT count, updated FROM likes WHERE id = 1').first();
    const { results } = await db.prepare('SELECT day, count FROM likes_daily ORDER BY day DESC LIMIT ?1').bind(days).all();
    return { total: row ? Number(row.count) : 0, updated: row ? row.updated : null, days: results || [] };
  } catch (e) {
    if (noTable(e)) return { total: 0, updated: null, days: [] };
    throw e;
  }
}

export async function onRequest({ request, env }) {
  const db = env.FEEDBACK_DB;
  if (!db) return reply(503, { ok: false, error: 'The counter is not set up.' });
  try {
    if (request.method === 'GET' || request.method === 'HEAD') return reply(200, { ok: true, count: await total(db) });
    if (request.method !== 'POST') return reply(405, { ok: false, error: 'Use GET or POST.' }, { allow: 'GET, HEAD, POST' });

    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return reply(403, { ok: false, error: 'Likes are given on the website.' });
    if (!(request.headers.get('content-type') || '').includes('application/json')) return reply(415, { ok: false, error: 'Send JSON.' });
    let n;
    try {
      const data = await request.json();
      n = data && data.n === undefined ? 1 : Math.floor(Number(data && data.n));
    } catch {
      return reply(400, { ok: false, error: 'The request could not be read.' });
    }
    if (!Number.isFinite(n) || n < 1) return reply(400, { ok: false, error: 'n is the number of likes: 1 or more.' });
    n = Math.min(n, MAX_BATCH);
    return reply(200, { ok: true, count: await add(db, n), added: n });
  } catch (e) {
    return reply(500, { ok: false, error: 'The counter is not available at the moment.' });
  }
}
