// api/flags.js against a fake Upstash REST server, then the game end to end through it.
// Run: node --test tests/flags-api.test.js   (no other server needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// --- a fake Upstash: just the commands the endpoint uses, via POST /pipeline ---
const store = { h: {}, z: {}, s: {} }, auth = [];
function run([cmd, key, ...a]) {
  const H = () => (store.h[key] = store.h[key] || {});
  switch (cmd) {
    case 'INCR': return (store.s[key] = (store.s[key] || 0) + 1);
    case 'EXPIRE': return 1;
    case 'HLEN': return Object.keys(H()).length;
    case 'HEXISTS': return key in store.h && a[0] in store.h[key] ? 1 : 0;
    case 'HSET': H()[a[0]] = a[1]; return 1;
    case 'HGET': return (store.h[key] || {})[a[0]] ?? null;
    case 'HMGET': return a.map(f => (store.h[key] || {})[f] ?? null);
    case 'HDEL': { const had = a[0] in H(); delete H()[a[0]]; return had ? 1 : 0; }
    case 'HINCRBY': H()[a[0]] = String(Number(H()[a[0]] || 0) + Number(a[1])); return Number(H()[a[0]]);
    case 'ZADD': (store.z[key] = store.z[key] || {})[a[1]] = Number(a[0]); return 1;
    case 'ZREM': delete (store.z[key] || {})[a[0]]; return 1;
    case 'ZRANGE': return Object.entries(store.z[key] || {}).sort((x, y) => y[1] - x[1]).map(x => x[0]);
    default: return { error: 'unknown ' + cmd };
  }
}
const upstash = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    auth.push(req.headers.authorization);
    const out = JSON.parse(body).map(c => { const r = run(c); return r && r.error ? r : { result: r }; });
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
  });
});

// --- a tiny Vercel-like host: static files + api/flags.js with req.query / req.body / res.status().json() ---
let handler;
const site = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/flags') {
    let body = ''; for await (const c of req) body += c;
    req.query = Object.fromEntries(u.searchParams);
    try { req.body = body ? JSON.parse(body) : undefined; } catch (e) { req.body = body; }
    res.status = c => { res.statusCode = c; return res; };
    res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    return handler(req, res);
  }
  const f = path.join(__dirname, '..', u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
  fs.readFile(f, (e, d) => { if (e) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); res.end(d); });
});

let base;
test.before(async () => {
  await new Promise(r => upstash.listen(0, r)); await new Promise(r => site.listen(0, r));
  process.env.KV_REST_API_URL = 'http://127.0.0.1:' + upstash.address().port;
  process.env.KV_REST_API_TOKEN = 'test-token';
  process.env.FLAGS_ADMIN_KEY = 'admin-key';
  handler = require('../api/flags.js');
  base = 'http://127.0.0.1:' + site.address().port + '/';
});
test.after(() => { upstash.close(); site.close(); });

const api = (m, q = '', body, headers = {}) => fetch(base + 'api/flags' + q, { method: m,
  headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
const flag = (o = {}) => ({ id: '101-abcdefgh1234', puzzle: 101, reason: 'bad', text: 'Rough Ridge', answer: 'Refrigerator',
  category: 'Household', difficulty: 'X', at: '2026-12-10T12:00:00.000Z', ...o });

test('ping, store, list (admin only), count, delete', async () => {
  assert.deepEqual(await (await api('GET', '?ping=1')).json(), { ok: true });
  assert.equal((await api('POST', '', flag())).status, 201);
  assert.equal((await api('POST', '', flag())).status, 200, 'a retry of the same id is not stored twice');
  assert.equal(store.h['flags:count:101'].bad, '1');
  assert.equal((await api('GET')).status, 401, 'listing needs the admin key');
  assert.equal((await api('GET', '', null, { Authorization: 'Bearer wrong' })).status, 401);
  const list = await (await api('GET', '', null, { Authorization: 'Bearer admin-key' })).json();
  assert.equal(list.flags.length, 1); assert.equal(list.flags[0].answer, 'Refrigerator');
  assert.equal((await api('DELETE', '?id=101-abcdefgh1234')).status, 200);
  assert.equal(Object.keys(store.h.flags).length, 0); assert.equal(store.h['flags:count:101'].bad, '0');
  assert.ok(auth.every(a => a === 'Bearer test-token'), 'the Redis token is sent to Upstash');
});

test('rejects bad input and caps text', async () => {
  for (const bad of [{ reason: 'meh' }, { id: 'nope' }, { puzzle: 0 }, { puzzle: 'x' }])
    assert.equal((await api('POST', '', flag(bad))).status, 400, JSON.stringify(bad));
  assert.equal((await api('DELETE', '?id=../../x')).status, 400);
  assert.equal((await api('PUT')).status, 405);
  await api('POST', '', flag({ id: '102-zzzzzzzz0000', puzzle: 102, text: 'x'.repeat(500) }));
  assert.equal(JSON.parse(store.h.flags['102-zzzzzzzz0000']).text.length, 120);
});

test('rate limit: at most 30 flags a minute from one address', async () => {
  store.s = {};
  let last;
  for (let i = 0; i < 31; i++) last = await api('POST', '', flag({ id: '103-rate' + String(i).padStart(8, '0'), puzzle: 103 }));
  assert.equal(last.status, 429);
});

test('the game sends flags to /api/flags when it is served from Vercel', { timeout: 120000 }, async () => {
  store.s = {};
  const { chromium } = require('playwright');
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    await p.addInitScript(() => sessionStorage.setItem('ss-intro', '1'));
    await p.clock.install(); await p.goto(base);
    const A = (a, v) => p.click(`[data-a="${a}"]${v != null ? `[data-v="${v}"]` : ''}`);
    await A('setup'); await A('toTeams'); await A('toSettings'); await A('setFreq', 0); await A('setRiffle', 0); await A('start');
    await A('startMission'); await p.clock.runFor(3000);
    for (let i = 0; i < 5; i++) { await A('got'); await A('pow'); }
    const id = await p.getAttribute('[data-a="flag"]', 'data-v');
    await p.click(`[data-a="flag"][data-v="${id}"]`); await A('flagSet', 'easy');
    const stored = () => Object.values(store.h.flags || {}).map(v => JSON.parse(v)).filter(f => f.puzzle === +id);
    for (let i = 0; i < 50 && !stored().length; i++) await new Promise(r => setTimeout(r, 100));
    assert.equal(stored().length, 1); assert.equal(stored()[0].reason, 'easy');
    await p.click(`[data-a="flag"][data-v="${id}"]`); await A('flagSet', '');      // removing it deletes it in Redis
    for (let i = 0; i < 50 && stored().length; i++) await new Promise(r => setTimeout(r, 100));
    assert.equal(stored().length, 0);
  } finally { await b.close(); }
});
