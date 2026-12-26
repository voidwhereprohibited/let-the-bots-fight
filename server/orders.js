// $5 fights over a customer's own problem: the order, the payment message from Stripe, making the fight, and the owner's OK.
// An order goes unpaid > paid > making > ready (waiting for the owner) > delivered. It can also end up stuck, refund (owed) or refunded.
// The shop setting is off, practice (only the owner can order, nothing is charged) or on.
import { fight } from './fight.js';
const AIS = ['gpt', 'claude', 'gemini', 'grok', 'deepseek'], HOUR = 36e5, PRICE = 500, MOST_OPEN = 3, enc = new TextEncoder();
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString(), json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const setting = (db, name) => db.prepare('SELECT value FROM settings WHERE name = ?').bind(name).first('value');

// Can this person order right now? Customers can't while the AI credit is low or too many orders are waiting.
export async function shop(db, u) {
  const mode = await setting(db, 'shop') ?? 'off'; if (mode === 'practice') return u?.owner ? 'practice' : 'off'; if (mode !== 'on') return 'off';
  const c = JSON.parse(await setting(db, 'credit') ?? '{}'), open = await db.prepare("SELECT COUNT(*) n FROM orders WHERE status IN ('paid', 'making', 'ready', 'stuck')").first('n');
  return c.left >= .3 && c.at > iso(-3 * HOUR) && (!c.ends || c.ends > iso(48 * HOUR)) && open < MOST_OPEN ? 'on' : 'busy';
}

export async function orders(req, db, path, b, u) {
  const get = req.method === 'GET', one = (s, ...v) => db.prepare(s).bind(...v);
  if (get && path === 'shop') return json({ shop: await shop(db, u), user: !!u });
  if (get && path === 'me/order') {
    const o = await one(`SELECT id, at, a, b, situation, status, kind, paid_at, fight FROM orders WHERE id = ? AND ${u.owner ? '1' : 'user = ?'}`, ...[new URL(req.url).searchParams.get('id') ?? ''].concat(u.owner ? [] : u.id)).first(); if (!o) return json({ error: 'Not found' }, 404);
    const seen = o.status === 'delivered' || u.owner; return json({ ...o, status: u.owner ? o.status : told(o.status), fight: seen && o.fight ? JSON.parse(o.fight) : null, owner: !!u.owner, bots: !u.owner || !!await setting(db, 'credit') });
  }
  if (!get && path === 'me/order') {
    const mode = await shop(db, u), text = String(b.situation ?? '').trim(); if (!['on', 'practice'].includes(mode)) return json({ error: mode === 'busy' ? 'We\'re full right now. Please try again tomorrow' : 'Orders aren\'t open yet' }, 403);
    if (!AIS.includes(b.a) || !AIS.includes(b.b) || b.a === b.b) return json({ error: 'Pick two different AIs' }, 400);
    if (text.length < 40 || text.length > 1500) return json({ error: 'Describe the situation in 40 to 1,500 letters' }, 400);
    if (await one('SELECT COUNT(*) n FROM orders WHERE user = ? AND at > ?', u.id, iso(-24 * HOUR)).first('n') >= 10) return json({ error: 'That\'s a lot of orders for one day. Please try again tomorrow' }, 429);
    const id = crypto.randomUUID(); await db.batch([one("DELETE FROM orders WHERE status = 'unpaid' AND at < ?", iso(-72 * HOUR)), one('INSERT INTO orders (id, user, at, a, b, situation) VALUES (?,?,?,?,?,?)', id, u.id, iso(), b.a, b.b, text)]);
    return json({ id, pay: mode === 'on' ? `${await setting(db, 'pay_url')}?client_reference_id=${id}` : null });
  }
  // Practice only: stands in for the card payment, for the owner's own order.
  if (!get && path === 'me/pretend') { if (await shop(db, u) !== 'practice') return json({ error: 'Not found' }, 404); const r = await one("UPDATE orders SET status = 'paid', kind = 'practice', paid_at = ? WHERE id = ? AND user = ? AND status = 'unpaid'", iso(), String(b.id), u.id).run(); return r.meta.changes ? json({ ok: true }) : json({ error: 'That order is already paid' }, 409); }
  if (!get && path === 'owner/order') {
    const to = { approve: ["status = 'delivered', done_at = ?", "status = 'ready'", iso()], redo: ["status = 'paid', tries = 0, fight = NULL", "status IN ('ready', 'stuck')"], refuse: ["status = CASE kind WHEN 'practice' THEN 'refunded' ELSE 'refund' END", "status IN ('paid', 'ready', 'stuck', 'delivered')"] }[b.do]; if (!to) return json({ error: 'Bad request' }, 400);
    const r = await one(`UPDATE orders SET ${to[0]} WHERE id = ? AND ${to[1]}`, ...to.slice(2), String(b.id)).run(); return r.meta.changes ? json({ ok: true }) : json({ error: 'That order has already moved on. Reload the page' }, 409);
  }
  return null;
}
// What a customer is told: they don't need to see the steps in between.
export const told = s => ['paid', 'making', 'ready', 'stuck'].includes(s) ? 'making' : s;

// Stripe's message that someone paid. It only counts if Stripe signed it in the last five minutes.
export async function signed(raw, header, secret) {
  if (!secret) return false; const parts = String(header ?? '').split(',').map(p => p.split('=')), t = parts.find(p => p[0] === 't')?.[1]; if (!(Math.abs(Date.now() / 1000 - t) < 300)) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, v] of parts) if (k === 'v1' && /^[0-9a-f]{64}$/.test(v) && await crypto.subtle.verify('HMAC', key, Uint8Array.from(v.match(/../g), x => parseInt(x, 16)), enc.encode(`${t}.${raw}`))) return true;
  return false;
}
export async function stripe(req, env) {
  const db = env.DB, raw = await req.text(); if (raw.length > 200000 || !await signed(raw, req.headers.get('Stripe-Signature'), env.STRIPE_HOOK)) return json({ error: 'Not allowed' }, 400);
  const e = JSON.parse(raw), x = e.data?.object ?? {}, one = (s, ...v) => db.prepare(s).bind(...v); if (!e.livemode && await setting(db, 'shop') !== 'practice') return json({ ok: true });
  if (e.type === 'charge.refunded' && x.refunded && x.payment_intent) await one("UPDATE orders SET status = 'refunded' WHERE payment = ?", x.payment_intent).run();
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(e.type) && x.payment_status === 'paid' && x.payment_link && x.payment_link === await setting(db, 'pay_id')) {
    const kind = e.livemode ? 'stripe' : 'practice', right = x.amount_total === PRICE && x.currency === 'usd', ref = String(x.client_reference_id ?? '');
    const r = right ? await one("UPDATE orders SET status = 'paid', kind = ?, paid_at = ?, session = ?, payment = ? WHERE id = ? AND status = 'unpaid'", kind, iso(), x.id, x.payment_intent ?? null, ref).run() : null;
    // Paid with no order behind it, paid twice, or the wrong amount: keep a record so the owner can give the money back.
    if (!r?.meta.changes) await one("INSERT OR IGNORE INTO orders (id, at, status, kind, paid_at, session, payment, situation) VALUES (?, ?, 'refund', ?, ?, ?, ?, 'A payment came in that doesn''t match a waiting order.')", crypto.randomUUID(), iso(), kind, iso(), x.id, x.payment_intent ?? null).run();
  }
  return json({ ok: true });
}

// Every few minutes: make the oldest paid fight. A fight that fails three times waits for the owner.
export async function work(env, go = fetch) {
  const db = env.DB, one = (s, ...v) => db.prepare(s).bind(...v); if (!env.AI_KEY) return null;
  await one("UPDATE orders SET status = 'stuck' WHERE status = 'making' AND started < ? AND tries >= 3", iso(-HOUR / 3)).run();
  const o = await one("UPDATE orders SET status = 'making', started = ?, tries = tries + 1 WHERE id = (SELECT id FROM orders WHERE tries < 3 AND (status = 'paid' OR (status = 'making' AND started < ?)) ORDER BY paid_at LIMIT 1) RETURNING *", iso(), iso(-HOUR / 3)).first(); if (!o) return null;
  const spent = { cost: 0 }; try {
    const f = await fight(o, env.AI_KEY, spent, go); await one("UPDATE orders SET status = 'ready', fight = ?, cost = cost + ? WHERE id = ? AND status = 'making'", JSON.stringify(f), spent.cost, o.id).run();
  } catch (e) { console.log('fight failed', o.id, String(e.message).slice(0, 200)); await one("UPDATE orders SET status = CASE WHEN tries >= 3 THEN 'stuck' ELSE 'paid' END, cost = cost + ? WHERE id = ? AND status = 'making'", spent.cost, o.id).run(); }
  return o.id;
}
// Every hour: how much AI credit is left, so the shop can close itself before it runs out.
export async function credit(env, go = fetch) {
  if (!env.AI_KEY) return; const r = await go('https://openrouter.ai/api/v1/key', { headers: { Authorization: 'Bearer ' + env.AI_KEY } }); const d = r.ok ? (await r.json()).data : { limit_remaining: 0 };
  await env.DB.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').bind('credit', JSON.stringify({ left: d.limit_remaining ?? 0, ends: d.expires_at ?? null, at: iso() })).run();
}
