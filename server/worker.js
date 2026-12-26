// The small server behind letthebotsfight.xyz/api. It counts visits and fights, and keeps visitors' ideas and votes.
// It never stores an internet address, and a name only for people who make an account (accounts.js). The daily key behind the visitor code is replaced and deleted each day.
import { accounts, user } from './accounts.js';
import { credit, shop, stripe, work } from './orders.js';
const AIS = ['gpt', 'claude', 'gemini', 'grok', 'deepseek'], TYPES = ['visit', 'pick', 'fight', 'bracket'];
const json = (body, status = 200, cache = 'no-store') => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': cache } });
const side = s => typeof s === 'string' && s && s.split('+').length <= 2 && s.split('+').every(x => AIS.includes(x)) ? s : null;
const hex = b => [...new Uint8Array(b)].slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join('');

async function visitor(req, db, day) {
  let k = await db.prepare('SELECT key FROM keys WHERE day = ?').bind(day).first('key');
  if (!k) {
    await db.batch([db.prepare('INSERT OR IGNORE INTO keys VALUES (?, ?)').bind(day, crypto.randomUUID()), db.prepare('DELETE FROM keys WHERE day < ?').bind(day)]);
    k = await db.prepare('SELECT key FROM keys WHERE day = ?').bind(day).first('key');
  }
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k + req.headers.get('CF-Connecting-IP') + req.headers.get('User-Agent'))));
}
// Networks that rent out servers. A visit from one is usually a program, though a few people on a VPN look the same, so it's kept and counted apart.
// Apple's private relay runs through Cloudflare, Akamai and Fastly, so those stay out of this list.
const HOSTS = new Set([16509, 14618, 15169, 396982, 8075, 14061, 16276, 24940, 213230, 51167, 40021, 12876, 63949, 20473, 31898, 45102, 37963, 132203, 45090, 9009, 64286, 60781, 30633, 7203, 396362, 212238, 60068]);
const hosted = cf => +(HOSTS.has(cf?.asn) || /hosting|data ?cent|\bcloud\b|\bservers?\b|\bvps\b|coloc/i.test(cf?.asOrganization ?? ''));
const open = async db => await db.prepare("SELECT value FROM settings WHERE name = 'ideas'").first('value') !== 'off';   // the owner can close the idea box
const count = (db, sql, ...v) => db.prepare(sql).bind(...v).first('n');

// Every hour the results table is refreshed from the results file on the website, so there is only one place to update.
const CSV = 'https://raw.githubusercontent.com/voidwhereprohibited/let-the-bots-fight/main/data/results.csv';
export const rows = csv => csv.trim().split('\n').slice(1).map(l => l.slice(1, -1).split('","').map(v => v.replaceAll('""', '"')));
async function load(db) {
  const r = await fetch(CSV); if (!r.ok) return; const l = rows(await r.text()); if (!l.length || l.some(x => x.length !== 17)) throw new Error('The results file has changed shape');
  const add = db.prepare('INSERT INTO runs (day, ai, model, job, emergency, try, worked, reason, saved, out_of, m_result, m_quality, m_speed, m_total, seconds, cost_usd, tokens) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  await db.batch([db.prepare('DELETE FROM runs'), ...l.map(x => add.bind(...x.map((v, i) => i === 6 ? +(v === 'yes') : v === '' ? null : i > 7 ? +v : v)))]);
}

export default {
  // Once an hour: the results table and the AI credit check. Every five minutes: the next paid fight.
  scheduled: (event, env) => event.cron === '7 * * * *' ? Promise.all([load(env.DB), credit(env)]) : work(env),
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname.replace(/^\/api\//, ''), db = env.DB, now = new Date().toISOString(), day = now.slice(0, 10);
    try {
      if (req.method === 'GET' && path === 'ideas') return json({ open: await open(db), login: !!await db.prepare("SELECT value FROM settings WHERE name = 'google'").first('value'), shop: await shop(db) === 'on', ideas: (await db.prepare("SELECT id, text, votes FROM ideas WHERE status = 'live' ORDER BY votes DESC, id LIMIT 30").all()).results }, 200, 'public, max-age=20');
      if (req.method === 'GET' && path === 'results') return json((await db.prepare('SELECT * FROM runs ORDER BY id LIMIT 5000').all()).results, 200, 'public, max-age=300');
      if (req.method === 'GET') return await accounts(req, db, path, {}, side) ?? json({ error: 'Not found' }, 404);
      if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
      if (path === 'stripe') return await stripe(req, env);   // comes from Stripe, not our page, so its signature is checked instead
      // Some phone browsers hide the Origin; then the browser's own Sec-Fetch-Site says if our page sent this. Other sites can't fake it.
      const from = req.headers.get('Origin') ?? 'null'; if (from !== url.origin && !(from === 'null' && req.headers.get('Sec-Fetch-Site') === 'same-origin')) return json({ error: 'Not allowed' }, 403);
      const raw = await req.text(); if (raw.length > (path === 'owner/deliver' ? 60000 : 5000)) return json({ error: 'Too long' }, 413);
      const b = JSON.parse(raw); if (!b || typeof b !== 'object') throw new SyntaxError();
      const ours = await accounts(req, db, path, b, side); if (ours) return ours;
      const who = await visitor(req, db, day);

      if (path === 'event') {
        if (!TYPES.includes(b.type) || /bot|crawl|spider|headless/i.test(req.headers.get('User-Agent') ?? 'bot')) return json({ ok: true });
        if (await count(db, 'SELECT COUNT(*) n FROM events WHERE day = ? AND visitor = ?', day, who) >= 200) return json({ ok: true });
        let source = null; try { source = new URL(b.from).hostname.replace(/^www\./, '').slice(0, 80); } catch { /* typed the address, or the site didn't say */ }
        if (source === url.hostname) source = null;
        const device = /Mobi|Android|iPhone/i.test(req.headers.get('User-Agent')) ? 'phone' : /iPad|Tablet/i.test(req.headers.get('User-Agent')) ? 'tablet' : 'computer';
        await db.prepare('INSERT INTO events (at, day, visitor, type, a, b, winner, country, device, source, host) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(now, day, who, b.type, side(b.a), side(b.b), side(b.winner), req.cf?.country ?? null, device, source, hosted(req.cf)).run();
        return json({ ok: true });
      }
      if (path === 'ideas') {
        const text = String(b.text ?? '').replace(/\s+/g, ' ').trim();
        if (!await open(db)) return json({ error: 'Closed for now' }, 403);
        if (text.length < 12 || text.length > 400) return json({ error: 'Between 12 and 400 letters' }, 400);
        if (await count(db, 'SELECT COUNT(*) n FROM ideas WHERE day = ? AND visitor = ?', day, who) >= 3 || await count(db, 'SELECT COUNT(*) n FROM ideas WHERE day = ?', day) >= 300) return json({ error: 'Enough for today' }, 429);
        await db.prepare('INSERT INTO ideas (at, day, visitor, text) VALUES (?,?,?,?)').bind(now, day, who, text).run();
        const u = await user(req, db); if (u) await db.prepare('INSERT INTO senders SELECT MAX(id), ? FROM ideas WHERE visitor = ? AND text = ?').bind(u.id, who, text).run();
        return json({ ok: true });
      }
      // The suggestions box. These go to the owner only and are never shown on the site.
      if (path === 'suggest') {
        const text = String(b.text ?? '').trim(); if (text.length < 3 || text.length > 1500) return json({ error: 'Between 3 and 1,500 letters' }, 400);
        if (await count(db, 'SELECT COUNT(*) n FROM notes WHERE day = ? AND visitor = ?', day, who) >= 5 || await count(db, 'SELECT COUNT(*) n FROM notes WHERE day = ?', day) >= 300) return json({ error: 'Enough for today' }, 429);
        const u = await user(req, db); await db.prepare('INSERT INTO notes (at, day, visitor, user, page, text) VALUES (?,?,?,?,?,?)').bind(now, day, who, u?.id ?? null, String(b.page ?? '').slice(0, 60), text).run();
        return json({ ok: true });
      }
      if (path === 'vote') {
        const r = await db.prepare("INSERT OR IGNORE INTO votes SELECT id, ? FROM ideas WHERE id = ? AND status = 'live'").bind(who, Number(b.id) || 0).run();
        if (!r.meta.changes) return json({ error: 'Already voted' }, 409);
        await db.prepare('UPDATE ideas SET votes = votes + 1 WHERE id = ?').bind(Number(b.id)).run();
        return json({ ok: true });
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) { return json({ error: e instanceof SyntaxError ? 'Bad request' : 'Something went wrong' }, e instanceof SyntaxError ? 400 : 500); }
  },
};
