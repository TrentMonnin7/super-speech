// Puzzle flags, stored in Upstash Redis (connected to the Vercel project).
// The Redis URL and token stay on the server; the game only talks to this endpoint.
//
//   GET  /api/flags?ping=1           -> {ok:true}  (the game checks the endpoint exists)
//   POST /api/flags  {id, puzzle, reason, text, answer, category, difficulty, at}
//   DELETE /api/flags?id=<id>        -> remove a flag (only whoever holds the random id can)
//   GET  /api/flags                  -> every flag, newest first; needs
//                                       Authorization: Bearer <FLAGS_ADMIN_KEY>
//
// Redis layout: hash "flags" (id -> JSON), sorted set "flags:by-time" (id by time),
// hash "flags:count:<puzzle>" (reason -> count). Env: KV_REST_API_URL / KV_REST_API_TOKEN
// (Vercel's Upstash integration) or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const REASONS = new Set(['bad', 'easy']);
const ID = /^[0-9]{1,6}-[a-z0-9]{8,24}$/;
const MAX_FLAGS = 20000, PER_MINUTE = 30;

async function redis(cmds) {
  const r = await fetch(URL_.replace(/\/$/, '') + '/pipeline', {
    method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  const out = await r.json();
  const bad = out.find(x => x && x.error);
  if (bad) throw new Error('redis ' + bad.error);
  return out.map(x => x.result);
}
const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'flag storage is not configured' });
  try {
    if (req.method === 'GET' && req.query.ping) return res.status(200).json({ ok: true });

    if (req.method === 'GET') {
      const key = process.env.FLAGS_ADMIN_KEY;
      if (!key || req.headers.authorization !== 'Bearer ' + key) return res.status(401).json({ error: 'admin key required' });
      const [ids] = await redis([['ZRANGE', 'flags:by-time', '0', '-1', 'REV']]);
      if (!ids || !ids.length) return res.status(200).json({ flags: [] });
      const [vals] = await redis([['HMGET', 'flags', ...ids]]);
      return res.status(200).json({ flags: vals.filter(Boolean).map(v => JSON.parse(v)) });
    }

    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const puzzle = Number(b.puzzle);
      if (!ID.test(b.id || '') || !Number.isInteger(puzzle) || puzzle < 1 || !REASONS.has(b.reason))
        return res.status(400).json({ error: 'bad flag' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      const [n, , total, exists] = await redis([['INCR', 'flags:rl:' + ip], ['EXPIRE', 'flags:rl:' + ip, '60', 'NX'],
        ['HLEN', 'flags'], ['HEXISTS', 'flags', b.id]]);
      if (n > PER_MINUTE) return res.status(429).json({ error: 'too many flags, try again in a minute' });
      if (exists) return res.status(200).json({ ok: true, id: b.id });            // a retry of one already stored
      if (total >= MAX_FLAGS) return res.status(507).json({ error: 'flag storage is full' });
      const at = str(b.at, 40) || new Date().toISOString();
      const flag = { id: b.id, puzzle, reason: b.reason, text: str(b.text, 120), answer: str(b.answer, 120),
        category: str(b.category, 40), difficulty: str(b.difficulty, 4), at };
      const ts = Date.parse(at) || Date.now();
      await redis([['HSET', 'flags', b.id, JSON.stringify(flag)], ['ZADD', 'flags:by-time', String(ts), b.id],
        ['HINCRBY', 'flags:count:' + puzzle, b.reason, '1']]);
      return res.status(201).json({ ok: true, id: b.id });
    }

    if (req.method === 'DELETE') {
      const id = String(req.query.id || '');
      if (!ID.test(id)) return res.status(400).json({ error: 'bad id' });
      const [v] = await redis([['HGET', 'flags', id]]);
      if (v) { const f = JSON.parse(v);
        await redis([['HDEL', 'flags', id], ['ZREM', 'flags:by-time', id], ['HINCRBY', 'flags:count:' + f.puzzle, f.reason, '-1']]); }
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'flag storage unavailable' });
  }
};
