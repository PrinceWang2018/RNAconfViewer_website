// The owner's pages of the website (part of the site's Worker, worker/index.js; README_for_developer.md):
//   /admin/feedback   the comments sent from the Feedback tab
//   /admin/stats      download counts by platform, release and file, their history, and the visitor numbers
//                     (admin/stats.json, written daily by scripts/update_stats.py; the Statistics tab shows
//                     only the shares by platform); the likes of the home page, per day (D1, likes.js)
//   /admin            forwards to /admin/stats; any other /admin/ address is "not found"
//
// Protected by HTTP basic authentication: user "admin", password = the secret FEEDBACK_ADMIN_PASSWORD of the
// Worker. Without that secret the page is closed. Actions (POST, same page): mark a comment read or
// new, delete it. ?format=csv downloads everything as a spreadsheet file.

import { SCHEMA } from './feedback.js';
import { summary as likesSummary } from './likes.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function authorised(request, env) {
  const pw = env.FEEDBACK_ADMIN_PASSWORD;
  if (!pw) return false;
  const h = request.headers.get('authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  let decoded = '';
  try { decoded = atob(h.slice(6)); } catch { return false; }
  const i = decoded.indexOf(':');
  return i >= 0 && decoded.slice(0, i) === 'admin' && timingSafeEqual(decoded.slice(i + 1), pw);
}

const headers = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'" };

function page(body, status = 200, title = 'RCV feedback') {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
body{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:14px;color:#222;margin:24px auto;max-width:1100px;padding:0 16px}
h1{font-size:22px;color:#1f4e8c} table{border-collapse:collapse;width:100%} th,td{border-bottom:1px solid #d9dde3;padding:8px;text-align:left;vertical-align:top}
th{background:#f4f6f9} td.msg{white-space:pre-wrap;word-break:break-word;max-width:520px} tr.new td{background:#fffbea}
.muted{color:#5c5c5c;font-size:12px} button{font-size:12px;margin:0 4px 4px 0;cursor:pointer} a{color:#1a5aa6}
h2{font-size:16px;margin:26px 0 8px} td.num,th.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
table.narrow{width:auto;min-width:420px} .tiles{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0 4px}
.tiles div{border:1px solid #d9dde3;padding:10px 16px;min-width:130px} .tiles b{display:block;font-size:22px;font-weight:600}
.tiles span{font-size:12px;color:#5c5c5c} td.sub{padding-left:26px;color:#5c5c5c} nav{margin:0 0 4px;font-size:13px}
</style></head><body>${body}</body></html>`, { status, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
}

function csvCell(v) { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

const NAV = '<nav><a href="/admin/stats">Statistics</a> · <a href="/admin/feedback">Feedback</a> · <a href="/">Website</a></nav>';
const num = (n) => Number(n || 0).toLocaleString('en-US');
const share = (n, total) => (total ? (100 * n / total).toFixed(1) + '%' : '');

// The likes of the home page (worker/likes.js): the total now, and the days of the last month. Read from the
// database at the moment the page is opened, so unlike the numbers above it is not a day old.
async function likesBlock(env) {
  if (!env.FEEDBACK_DB) return '';
  let s;
  try { s = await likesSummary(env.FEEDBACK_DB); } catch { return '<h2>Likes</h2><p class="muted">The counter could not be read.</p>'; }
  const today = new Date().toISOString().slice(0, 10);
  const since = (n) => { const from = new Date(Date.now() - (n - 1) * 864e5).toISOString().slice(0, 10); return s.days.filter((d) => d.day >= from).reduce((a, d) => a + Number(d.count), 0); };
  return `<h2>Likes (thumbs-up button of the home page)</h2><div class="tiles">
<div><b>${num(s.total)}</b><span>all likes</span></div>
<div><b>${num(since(1))}</b><span>today (UTC, ${esc(today)})</span></div>
<div><b>${num(since(7))}</b><span>last 7 days</span></div>
<div><b>${num(since(30))}</b><span>last 30 days</span></div></div>
<table class="narrow"><thead><tr><th>Day (UTC)</th><th class="num">Likes</th></tr></thead><tbody>${
    s.days.map((d) => `<tr><td>${esc(d.day)}</td><td class="num">${num(d.count)}</td></tr>`).join('')
    || '<tr><td colspan="2" class="muted">No likes yet.</td></tr>'}</tbody></table>
<p class="muted">Live from the database${s.updated ? ', last like ' + esc(String(s.updated).replace('T', ' ').slice(0, 16)) + ' UTC' : ''}. A visitor may click as often as they like.</p>`;
}

// /admin/stats: everything scripts/update_stats.py collects. admin/stats.json is a file of the site that only
// this script hands out (all /admin/ addresses run the Worker first); before its first daily run the numbers
// are read from the stats.json of the Statistics tab.
async function statsPage(request, env) {
  let s = null, source = 'admin/stats.json';
  for (const path of ['/admin/stats.json', '/stats.json']) {
    try {
      const r = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
      if (r.ok) { s = await r.json(); source = path.slice(1); break; }
    } catch { /* try the next file */ }
  }
  if (!s) return page(`${NAV}<h1>RCV statistics</h1><p>No statistics file yet: run the workflow <i>Update statistics</i>.</p>`, 503, 'RCV statistics');
  if (new URL(request.url).searchParams.get('format') === 'json') {
    return new Response(JSON.stringify(s, null, 1), { headers: { ...headers, 'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="rcv-statistics-${new Date().toISOString().slice(0, 10)}.json"` } });
  }
  const d = s.downloads || {}, v = s.visits || null, by = d.by_platform || null;
  let body = `${NAV}<h1>RCV statistics</h1><p class="muted">Updated ${esc(s.updated || '?')} (once a day) · from ${esc(source)} · <a href="?format=json">download as JSON</a></p>`;
  if (!by) {
    body += '<p>The download counts are not in the file yet (it holds the public shares only). They appear after the next run of the workflow <i>Update statistics</i>.</p>';
  } else {
    const total = d.total || 0, src = d.sources || {}, hist = s.download_history || [];
    // the gain over N days: against the newest entry of the history that is at least N days older than the last one
    const last = hist.length ? Date.parse(hist[hist.length - 1].date) : 0;
    const at = (days) => { const h = hist.filter((x) => Date.parse(x.date) <= last - days * 864e5).pop(); return h ? total - h.total : null; };
    const gain = (days) => (at(days) === null ? '–' : '+' + num(at(days)));
    body += `<h2>Downloads</h2><div class="tiles">
<div><b>${num(total)}</b><span>all downloads</span></div>
<div><b>${num(src.github)}</b><span>installers (GitHub releases)</span></div>
<div><b>${num(src.zenodo)}</b><span>source code (Zenodo)</span></div>
<div><b>${gain(1)}</b><span>since yesterday</span></div>
<div><b>${gain(7)}</b><span>last 7 days</span></div>
<div><b>${gain(30)}</b><span>last 30 days</span></div></div>`;
    const plat = Object.entries(by).sort((a, b) => b[1] - a[1]);
    body += `<h2>By platform</h2><table class="narrow"><thead><tr><th>Platform</th><th class="num">Downloads</th><th class="num">Share</th></tr></thead><tbody>${
      plat.map(([k, n]) => `<tr><td>${esc(k)}</td><td class="num">${num(n)}</td><td class="num">${share(n, total)}</td></tr>`).join('')}</tbody></table>`;
    const rels = (d.releases || []).filter((r) => r.assets && r.assets.length);
    body += `<h2>By release</h2><table class="narrow"><thead><tr><th>Release / file</th><th>Date</th><th class="num">Downloads</th></tr></thead><tbody>${
      rels.map((r) => `<tr><td><b>${esc(r.name)}</b> <span class="muted">${esc(r.repo || '')}</span></td><td>${esc(r.date)}</td><td class="num"><b>${num(r.total)}</b></td></tr>${
        r.assets.map((a) => `<tr><td class="sub">${esc(a.name)}</td><td class="muted">${esc(a.platform)}</td><td class="num">${num(a.count)}</td></tr>`).join('')}`).join('')
      || '<tr><td colspan="3" class="muted">No releases.</td></tr>'}</tbody></table>`;
    const days = hist.slice(-31), rows = [];
    for (let i = days.length - 1; i >= 1; i--) rows.push(`<tr><td>${esc(days[i].date)}</td><td class="num">${num(days[i].total)}</td><td class="num">+${num(days[i].total - days[i - 1].total)}</td></tr>`);
    body += `<h2>Downloads per day (last 30 days)</h2><table class="narrow"><thead><tr><th>Day (UTC)</th><th class="num">Total</th><th class="num">New</th></tr></thead><tbody>${
      rows.join('') || '<tr><td colspan="3" class="muted">The history starts with the second daily run.</td></tr>'}</tbody></table>`;
  }
  if (v) {
    const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    const name = (c) => { if (c.name) return c.name; if (c.code === 'XX') return 'Unknown'; if (c.code === 'T1') return 'Tor network'; try { return regionNames.of(c.code) || c.code; } catch { return c.code; } };
    body += `<h2>Website visitors</h2><div class="tiles">
<div><b>${num(v.total)}</b><span>visitors${v.since ? ' since ' + esc(v.since) : ''}</span></div>
<div><b>${num(v.page_views)}</b><span>page views</span></div>
<div><b>${num(v.requests)}</b><span>requests</span></div>
<div><b>${num(v.country_count)}</b><span>countries and regions</span></div></div>
<h2>Visitors per month</h2><table class="narrow"><thead><tr><th>Month</th><th class="num">Visitors</th></tr></thead><tbody>${
      (v.monthly || []).slice().reverse().map((m) => `<tr><td>${esc(m.month)}</td><td class="num">${num(m.count)}</td></tr>`).join('')}</tbody></table>
<h2>Visitors by country (all)</h2><table class="narrow"><thead><tr><th>Country / region</th><th class="num">Visitors</th><th class="num">Share</th><th class="num">Requests</th></tr></thead><tbody>${
      (v.countries || []).map((c) => `<tr><td>${esc(name(c))}</td><td class="num">${num(c.count)}</td><td class="num">${share(c.count, v.total)}</td><td class="num">${num(c.requests)}</td></tr>`).join('')}</tbody></table>`;
  }
  body += await likesBlock(env);
  body += '<p class="muted">Visitors: Cloudflare, unique visitors per day added up, crawlers included; per country estimated from the requests. Downloads: GitHub release files and Zenodo. The Statistics tab of the website shows the visitors and only the shares of the downloads by platform.</p>';
  return page(body, 200, 'RCV statistics');
}

export async function onRequest({ request, env }) {
  if (!authorised(request, env)) {
    return new Response(env.FEEDBACK_ADMIN_PASSWORD ? 'Sign in required.' : 'Not set up: add the secret FEEDBACK_ADMIN_PASSWORD.', {
      status: 401, headers: { ...headers, 'www-authenticate': 'Basic realm="RCV admin", charset="UTF-8"' },
    });
  }
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path === '/admin') return Response.redirect(new URL('/admin/stats', request.url).href, 302);
  if (path === '/admin/stats') return request.method === 'GET' ? statsPage(request, env) : new Response('Method not allowed', { status: 405, headers });
  if (path !== '/admin/feedback') return new Response('Not found', { status: 404, headers });
  const db = env.FEEDBACK_DB;
  if (!db) return page(NAV + '<h1>RCV feedback</h1><p>The D1 database is not bound: add the binding <code>FEEDBACK_DB</code> (README_for_developer.md, "Feedback").</p>', 503);
  await db.prepare(SCHEMA).run();
  const url = new URL(request.url);

  if (request.method === 'POST') {
    const form = await request.formData();
    const id = Number(form.get('id'));
    const action = form.get('action');
    if (Number.isInteger(id)) {
      if (action === 'delete') await db.prepare('DELETE FROM feedback WHERE id = ?').bind(id).run();
      else if (action === 'read' || action === 'new') await db.prepare('UPDATE feedback SET status = ? WHERE id = ?').bind(action, id).run();
    }
    return Response.redirect(url.origin + url.pathname + (url.search || ''), 303);
  }

  const { results } = await db.prepare('SELECT id, created, message, email, version, country, user_agent, status FROM feedback ORDER BY id DESC LIMIT 1000').all();

  if (url.searchParams.get('format') === 'csv') {
    const cols = ['id', 'created', 'status', 'email', 'country', 'version', 'message', 'user_agent'];
    const csv = '﻿' + [cols.join(','), ...results.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n');
    return new Response(csv, { headers: { ...headers, 'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="rcv-feedback-${new Date().toISOString().slice(0, 10)}.csv"` } });
  }

  const unread = results.filter((r) => r.status === 'new').length;
  const rows = results.map((r) => `<tr class="${r.status === 'new' ? 'new' : ''}">
<td>${r.id}<br><span class="muted">${esc(r.status)}</span></td>
<td>${esc(r.created.replace('T', ' ').slice(0, 16))} UTC<br><span class="muted">${esc(r.country || '')}</span></td>
<td>${r.email ? `<a href="mailto:${esc(r.email)}?subject=${encodeURIComponent('Your feedback on RCV')}">${esc(r.email)}</a>` : '<span class="muted">none</span>'}</td>
<td class="msg">${esc(r.message)}${r.version ? `<div class="muted">Version: ${esc(r.version)}</div>` : ''}<div class="muted">${esc(r.user_agent || '')}</div></td>
<td><form method="post"><input type="hidden" name="id" value="${r.id}">
<button name="action" value="${r.status === 'new' ? 'read' : 'new'}">Mark ${r.status === 'new' ? 'read' : 'new'}</button>
<button name="action" value="delete" onclick="return confirm('Delete this comment?')">Delete</button></form></td></tr>`).join('');

  return page(`${NAV}<h1>RCV feedback</h1>
<p>${results.length} comment${results.length === 1 ? '' : 's'}, ${unread} new. <a href="?format=csv">Download as CSV</a> · <a href="/feedback">Feedback page</a></p>
<table><thead><tr><th>#</th><th>Received</th><th>Email</th><th>Comment</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" class="muted">No feedback yet.</td></tr>'}</tbody></table>`);
}
