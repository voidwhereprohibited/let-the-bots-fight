// Logins, the customer's own page and the owner's back end. Everything under owner/ checks the owner flag here, on the server.
import { orders, told } from './orders.js';
const enc = new TextEncoder(), DAY = 864e5, iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
export const hash = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t)))].map(x => x.toString(16).padStart(2, '0')).join('');
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const cookie = (v, age) => ({ 'Set-Cookie': `__Host-s=${v}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}` });
const token = req => /(?:^|;\s*)__Host-s=([\w-]{40,})/.exec(req.headers.get('Cookie') ?? '')?.[1];
const setting = (db, name) => db.prepare('SELECT value FROM settings WHERE name = ?').bind(name).first('value');
const PUT = 'INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value';

export async function user(req, db) {
  const t = token(req); if (!t) return null;
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ? AND s.expires > ?').bind(await hash(t), iso()).first();
}
async function start(db, id) {
  const t = crypto.randomUUID() + crypto.randomUUID();
  await db.batch([db.prepare('DELETE FROM sessions WHERE expires < ?').bind(iso()), db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await hash(t), id, iso(30 * DAY)), db.prepare('UPDATE users SET seen = ? WHERE id = ?').bind(iso(), id)]);
  return cookie(t, 30 * 86400);
}

// Checks a Google sign-in the way Google asks: signature, who it's from, who it's for, and that it's still fresh.
const un64 = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
async function google(jwt, client) {
  const [h, p, s] = String(jwt).split('.'); if (!s || !client) return null;
  let head, c; try { head = JSON.parse(new TextDecoder().decode(un64(h))); c = JSON.parse(new TextDecoder().decode(un64(p))); } catch { return null; }
  if (head.alg !== 'RS256' || c.aud !== client || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || !(c.exp * 1000 > Date.now()) || !c.sub) return null;
  const get = async u => (await fetch(u, { cf: { cacheTtl: 3600, cacheEverything: true } })).json();
  const k = (await get((await get('https://accounts.google.com/.well-known/openid-configuration')).jwks_uri)).keys.find(k => k.kid === head.kid); if (!k) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: k.kty, n: k.n, e: k.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, un64(s), enc.encode(h + '.' + p)) ? c : null;
}

// The local day of each row, as SQL, right on both sides of a clock change.
export function localDay(zone, n) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const gap = t => { const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, +x.value])); return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 6e4) * 6e4) / 6e4); };
  const end = Date.now(), parts = []; let t = Math.floor((end - (n + 2) * DAY) / 36e5) * 36e5, g = gap(t);
  while (t < end) { const next = Math.min(t + 7 * DAY, Math.ceil(end / 36e5) * 36e5), x = gap(next); if (x !== g) { let lo = t, hi = next; while (hi - lo > 36e5) { const mid = lo + Math.round((hi - lo) / 72e5) * 36e5; if (gap(mid) === g) lo = mid; else hi = mid; } parts.push(`WHEN at < '${new Date(hi).toISOString()}' THEN date(at, '${g} minutes')`); g = x; } t = next; }
  const last = `date(at, '${g} minutes')`; return { sql: parts.length ? `CASE ${parts.join(' ')} ELSE ${last} END` : last, gap: g };
}

// A leading = + - or @ would run as a formula in Excel, so it gets a quote mark in front.
const cell = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t) && isNaN(t)) t = "'" + t; return `"${t.replaceAll('"', '""')}"`; };
const csv = (rows, name) => new Response('\ufeff' + (rows.length ? [Object.keys(rows[0]), ...rows.map(Object.values)].map(r => r.map(cell).join(',')).join('\r\n') : '"Nothing here yet"'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="bots-fight-${name}.csv"`, 'Cache-Control': 'no-store' } });
const FILES = {
  visits: 'SELECT day, type, a AS side_a, b AS side_b, winner, country, device, source, host AS likely_bot FROM events ORDER BY id DESC LIMIT 20000',
  ideas: 'SELECT id, day, text, status, votes FROM ideas ORDER BY id DESC LIMIT 20000',
  suggestions: 'SELECT n.at, n.page, n.text, u.email AS from_account, n.done FROM notes n LEFT JOIN users u ON u.id = n.user ORDER BY n.id DESC LIMIT 20000',
  orders: "SELECT o.id, o.at AS ordered, o.paid_at, o.status, o.kind, CASE WHEN o.kind = 'stripe' AND o.status = 'delivered' THEN 5 ELSE 0 END AS paid_usd, ROUND(o.cost, 2) AS ai_cost_usd, o.a, o.b, u.email, o.payment AS stripe_payment FROM orders o LEFT JOIN users u ON u.id = o.user WHERE o.status != 'unpaid' ORDER BY o.at DESC LIMIT 20000",
  'test-results': 'SELECT * FROM runs ORDER BY id',
  customers: 'SELECT u.name, u.email, u.joined, u.seen AS last_login, u.notify AS wants_paid_fights, (SELECT COUNT(*) FROM fights f WHERE f.user = u.id) AS fights, (SELECT COUNT(*) FROM senders s WHERE s.user = u.id) AS ideas FROM users u WHERE owner = 0 ORDER BY u.id DESC LIMIT 20000',
};
const PEOPLE = 'SELECT u.id, u.name, u.email, u.joined, u.seen, u.notify, (SELECT COUNT(*) FROM fights f WHERE f.user = u.id) fights, (SELECT COUNT(*) FROM senders s WHERE s.user = u.id) ideas, (SELECT COUNT(*) FROM items i WHERE i.user = u.id) items FROM users u WHERE owner = 0 ORDER BY u.id DESC LIMIT 100';

async function stats(db, days) {
  const zone = await setting(db, 'zone') ?? 'America/Detroit', all = days === 365, { sql: D, gap } = localDay(zone, all ? days : days * 2);
  const day = n => new Date(Date.now() + gap * 6e4 - n * DAY).toISOString().slice(0, 10), from = day(days - 1), before = day(days * 2 - 1);
  const top = c => [`SELECT COALESCE(${c}, '') k, COUNT(DISTINCT ${D} || visitor) n FROM events WHERE host = 0 AND ${D} >= ? AND type = 'visit' GROUP BY 1 ORDER BY n DESC LIMIT 8`, from];
  const list = { daily: [`SELECT ${D} day, COUNT(DISTINCT visitor) visitors, SUM(type = 'pick') picks, SUM(type = 'fight') fights, SUM(type = 'bracket') brackets, COUNT(DISTINCT CASE WHEN type = 'fight' THEN visitor END) finishers FROM events WHERE host = 0 AND ${D} >= ? GROUP BY 1`, from],
    previous: [`SELECT COUNT(DISTINCT ${D} || visitor) visitors, SUM(type = 'pick') picks, SUM(type = 'fight') fights, SUM(type = 'bracket') brackets, COUNT(DISTINCT CASE WHEN type = 'fight' THEN ${D} || visitor END) finishers FROM events WHERE host = 0 AND ${D} >= ? AND ${D} < ?`, all ? '9999' : before, from],
    picks: [`SELECT a, b, COUNT(*) n FROM events WHERE host = 0 AND ${D} >= ? AND type = 'pick' GROUP BY a, b`, from], hours: [`SELECT CAST(strftime('%H', at, '${gap} minutes') AS INTEGER) k, COUNT(*) n FROM events WHERE host = 0 AND ${D} >= ? AND type IN ('visit', 'pick') GROUP BY 1`, from],
    sources: top('source'), countries: top('country'), devices: top('device'), people: [PEOPLE],
    bots: [`SELECT COUNT(DISTINCT ${D} || visitor) n FROM events WHERE host = 1 AND ${D} >= ?`, from],
    totals: ['SELECT COUNT(*) accounts, COALESCE(SUM(notify), 0) notify, COALESCE(SUM(joined >= ?), 0) fresh FROM users WHERE owner = 0', iso(-days * DAY)],
    ideas: ["SELECT id, day, text, status, votes FROM ideas WHERE status != 'hidden' ORDER BY status = 'new' DESC, votes DESC, id DESC LIMIT 50"],
    orders: ["SELECT o.id, o.at, o.a, o.b, o.situation, o.status, o.kind, o.paid_at, o.payment, ROUND(o.cost, 2) cost, o.remakes, u.name, u.email FROM orders o LEFT JOIN users u ON u.id = o.user WHERE o.status != 'unpaid' ORDER BY o.status IN ('delivered', 'canceled', 'refunded'), o.paid_at DESC LIMIT 40"],
    sales: ["SELECT COALESCE(SUM(status = 'delivered'), 0) sold, ROUND(COALESCE(SUM(cost), 0), 2) cost FROM orders WHERE kind = 'stripe'"],
    notes: ['SELECT n.id, n.at, n.page, n.text, u.name, u.email FROM notes n LEFT JOIN users u ON u.id = n.user WHERE n.done = 0 ORDER BY n.id DESC LIMIT 50'],
    tests: ['SELECT ai, COUNT(*) n, SUM(worked) worked, ROUND(AVG(m_total), 1) marks, ROUND(AVG(seconds), 1) seconds, ROUND(SUM(cost_usd), 2) cost FROM runs GROUP BY ai ORDER BY 1.0 * SUM(worked) / COUNT(*) DESC, seconds'] };
  const names = Object.keys(list), out = await db.batch(names.map(k => list[k].length > 1 ? db.prepare(list[k][0]).bind(...list[k].slice(1)) : db.prepare(list[k][0])));
  return { zone, today: day(0), from, open: await setting(db, 'ideas') !== 'off', google: await setting(db, 'google') ?? '', shop: await setting(db, 'shop') ?? 'off', credit: JSON.parse(await setting(db, 'credit') ?? 'null'), progress: JSON.parse(await setting(db, 'progress') ?? 'null'), ...Object.fromEntries(names.map((k, i) => [k, out[i].results])) };
}

// Answers one request, or returns null when the address isn't one of ours.
export async function accounts(req, env, path, b, side) {
  const db = env.DB;
  const get = req.method === 'GET', q = new URL(req.url).searchParams, one = (s, ...v) => db.prepare(s).bind(...v), rows = async (s, ...v) => (await one(s, ...v).all()).results;
  if (get && path === 'auth') { const u = await user(req, db); return json({ google: await setting(db, 'google') || null, user: u && { name: u.name, email: u.email, owner: !!u.owner, linked: !!u.sub, notify: !!u.notify } }); }
  if (!get && path === 'auth/google') {
    const c = await google(b.credential, await setting(db, 'google')); if (!c) return json({ error: 'Google sign-in failed' }, 401);
    const now = iso(), me = await user(req, db), email = c.email_verified ? String(c.email ?? '').slice(0, 200) : '';
    await one('INSERT INTO users (sub, email, name, joined, seen) VALUES (?,?,?,?,?) ON CONFLICT (sub) DO UPDATE SET email = excluded.email, name = excluded.name', c.sub, email, String(c.name ?? '').slice(0, 100), now, now).run();
    const u = await one('SELECT * FROM users WHERE sub = ?', c.sub).first();
    // The owner came in by the one-time link and is now tying their Google login to the back end.
    if (b.connect === true && me?.owner && !me.sub) { await db.batch([one('UPDATE users SET owner = 1 WHERE id = ?', u.id), one('DELETE FROM sessions WHERE user = ?', me.id), one('DELETE FROM users WHERE id = ?', me.id)]); u.owner = 1; }
    // The very first owner login: the address saved privately in the database becomes the owner, once.
    const first = await setting(db, 'owner_email');
    if (!u.owner && email && first && email.toLowerCase() === first.toLowerCase()) { await db.batch([one('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE owner = 1 AND sub IS NULL)'), one('DELETE FROM users WHERE owner = 1 AND sub IS NULL'), one('UPDATE users SET owner = 1 WHERE id = ?', u.id), one("DELETE FROM settings WHERE name = 'owner_email'")]); u.owner = 1; }
    return json({ owner: !!u.owner }, 200, await start(db, u.id));
  }
  if (!get && path === 'auth/link') {
    const r = await one('DELETE FROM links WHERE hash = ? AND expires > ?', await hash(String(b.key ?? '')), iso()).run(); if (!r.meta.changes) return json({ error: 'That link was already used or is too old' }, 401);
    let o = await db.prepare('SELECT id FROM users WHERE owner = 1 ORDER BY id LIMIT 1').first('id');
    if (!o) { await one("INSERT INTO users (name, owner, joined, seen) VALUES ('Owner', 1, ?, ?)", iso(), iso()).run(); o = await db.prepare('SELECT id FROM users WHERE owner = 1').first('id'); }
    return json({ owner: true }, 200, await start(db, o));
  }
  if (!get && path === 'auth/out') { const t = token(req); if (t) await one('DELETE FROM sessions WHERE hash = ?', await hash(t)).run(); return json({ ok: true }, 200, cookie('', 0)); }
  if (!/^((me|owner)(\/|$)|shop$)/.test(path)) return null;

  const u = await user(req, db); if (path === 'shop') return orders(req, env, path, b, u); if (!u) return json({ error: 'Please log in' }, 401);
  if (path.startsWith('owner') && !u.owner) return json({ error: 'Not found' }, 404);
  const order = await orders(req, env, path, b, u); if (order) return order;
  if (path.startsWith('me')) {
    const FIGHTS = 'SELECT at, kind, a, b, winner FROM fights WHERE user = ? ORDER BY id DESC LIMIT 500', IDEAS = 'SELECT i.day, i.text, i.status, i.votes FROM senders s JOIN ideas i ON i.id = s.idea WHERE s.user = ? ORDER BY i.id DESC LIMIT 200';
    if (get && path === 'me') return json({ joined: u.joined, notify: !!u.notify, fights: await rows(FIGHTS, u.id), ideas: await rows(IDEAS, u.id), orders: (await rows("SELECT id, at, a, b, situation, status FROM orders WHERE user = ? AND status != 'unpaid' ORDER BY at DESC LIMIT 200", u.id)).map(o => ({ ...o, status: told(o.status) })), items: await rows('SELECT id, at, title, body FROM items WHERE user = ? ORDER BY id DESC LIMIT 200', u.id) });
    if (get && path === 'me/fights') return csv((await rows(FIGHTS, u.id)).map(f => ({ when: f.at, kind: f.kind, red_corner: f.a, blue_corner: f.b, winner: f.winner })), 'my-fights');
    if (get) return json({ error: 'Not found' }, 404);
    if (path === 'me/fight') {
      if (!['fight', 'bracket'].includes(b.kind) || !side(b.winner)) return json({ error: 'Bad request' }, 400);
      await db.batch([one('INSERT INTO fights (user, at, kind, a, b, winner) VALUES (?,?,?,?,?,?)', u.id, iso(), b.kind, side(b.a), side(b.b), b.winner), one('DELETE FROM fights WHERE user = ? AND id NOT IN (SELECT id FROM fights WHERE user = ? ORDER BY id DESC LIMIT 500)', u.id, u.id)]); return json({ ok: true });
    }
    if (path === 'me/notify') { await one('UPDATE users SET notify = ? WHERE id = ?', b.on === true ? 1 : 0, u.id).run(); return json({ ok: true }); }
    if (path === 'me/delete') {
      if (u.owner) return json({ error: 'The owner account stays' }, 400);
      if (await one("SELECT COUNT(*) n FROM orders WHERE user = ? AND status IN ('held', 'queued', 'making', 'ready', 'stuck', 'taking', 'dropping')", u.id).first('n')) return json({ error: 'You have an order on the way. You can delete your account once it\'s finished' }, 409);
      // A payment record has to stay for taxes, but without the person or what they wrote.
      await db.batch([one("DELETE FROM orders WHERE user = ? AND status = 'unpaid'", u.id), one('UPDATE orders SET user = NULL, situation = NULL, fight = NULL WHERE user = ?', u.id)]);
      await db.batch(['fights', 'items', 'senders', 'sessions'].map(t => one(`DELETE FROM ${t} WHERE user = ?`, u.id)).concat(one('UPDATE notes SET user = NULL WHERE user = ?', u.id), one('DELETE FROM users WHERE id = ?', u.id))); return json({ ok: true }, 200, cookie('', 0));
    }
    return json({ error: 'Not found' }, 404);
  }

  if (get && path === 'owner/stats') return json(await stats(db, [1, 7, 30, 365].includes(+q.get('days')) ? +q.get('days') : 7));
  if (get && path === 'owner/file' && Object.hasOwn(FILES, q.get('name'))) return csv(await rows(FILES[q.get('name')]), q.get('name'));
  if (get) return json({ error: 'Not found' }, 404);
  if (path === 'owner/idea' && ['live', 'hidden'].includes(b.status)) { await one('UPDATE ideas SET status = ? WHERE id = ?', b.status, Number(b.id) || 0).run(); return json({ ok: true }); }
  if (path === 'owner/note') { await one('UPDATE notes SET done = 1 WHERE id = ?', Number(b.id) || 0).run(); return json({ ok: true }); }
  if (path === 'owner/settings') {
    const set = []; if (b.zone) { try { new Intl.DateTimeFormat('en', { timeZone: b.zone }); } catch { return json({ error: 'Unknown time zone' }, 400); } set.push(one(PUT, 'zone', b.zone)); }
    if (typeof b.open === 'boolean') set.push(one(PUT, 'ideas', b.open ? 'on' : 'off'));
    if (typeof b.google === 'string') { if (b.google && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(b.google)) return json({ error: 'That isn\'t a Google client ID. It ends in .apps.googleusercontent.com' }, 400); set.push(one(PUT, 'google', b.google)); }
    if (set.length) await db.batch(set); return json({ ok: true });
  }
  if (path === 'owner/deliver') {
    const title = String(b.title ?? '').trim().slice(0, 150), body = String(b.body ?? '').trim(), to = await one('SELECT id FROM users WHERE id = ? AND owner = 0', Number(b.user) || 0).first('id'); if (!title || !body || !to) return json({ error: 'Add a title and some text' }, 400);
    await one('INSERT INTO items (user, at, title, body) VALUES (?,?,?,?)', to, iso(), title, body).run(); return json({ ok: true });
  }
  return json({ error: 'Not found' }, 404);
}
