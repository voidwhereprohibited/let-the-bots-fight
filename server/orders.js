// $5 fights over a customer's own problem. The $5 is only held on the customer's card, and taken when the owner OKs the finished fight.
// unpaid > held (owner says yes or no) > queued > making > ready (owner checks it) > delivered. Also stuck, canceled and refunded.
// "taking" and "dropping" last a moment while Stripe takes or releases the money; the timer finishes them if something cuts them off.
// The shop setting is off, practice (only the owner can order, Stripe is never called) or on.
import { fight } from './fight.js';
const AIS = ['gpt', 'claude', 'gemini', 'grok', 'deepseek'], HOUR = 36e5, PRICE = 500, SITE = 'https://letthebotsfight.xyz';
const RESERVE = .15, TRIES = 2, REMAKES = 1;   // AI credit kept back for each order (a fight costs about $0.08), and how often one order may be made
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString(), json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const setting = (db, name) => db.prepare('SELECT value FROM settings WHERE name = ?').bind(name).first('value');

// One call to Stripe. The same "once" value never does the same thing twice, even if the call is repeated.
async function stripe(env, method, path, fields = {}, once = '', go = fetch) {
  const form = new URLSearchParams(fields), r = await go('https://api.stripe.com/v1/' + path + (method === 'GET' && form.size ? '?' + form : ''), { method, signal: AbortSignal.timeout(20000), headers: { Authorization: 'Bearer ' + env.STRIPE_KEY, 'Content-Type': 'application/x-www-form-urlencoded', ...once && { 'Idempotency-Key': once } }, ...method === 'POST' && { body: form.toString() } });
  const d = await r.json(); if (!r.ok) throw new Error(`Stripe ${r.status} ${d.error?.code ?? ''}`); return d;
}

// Can this person order right now? Customers can't unless there's enough AI credit for every waiting order plus theirs.
export async function shop(env, u) {
  const db = env.DB, mode = await setting(db, 'shop') ?? 'off'; if (mode === 'practice') return u?.owner ? 'practice' : 'off'; if (mode !== 'on' || !env.STRIPE_KEY || !env.AI_KEY) return 'off';
  const c = JSON.parse(await setting(db, 'credit') ?? '{}'), n = await db.prepare("SELECT COUNT(*) n FROM orders WHERE status IN ('held', 'queued', 'making', 'stuck') OR (status = 'unpaid' AND at > ?)").bind(iso(-HOUR * .6)).first('n');
  return c.left >= RESERVE * (n + 1) && c.at > iso(-3 * HOUR) && (!c.ends || c.ends > iso(48 * HOUR)) ? 'on' : 'busy';
}

export async function orders(req, env, path, b, u, go = fetch) {
  const db = env.DB, get = req.method === 'GET', one = (s, ...v) => db.prepare(s).bind(...v);
  if (get && path === 'shop') return json({ shop: await shop(env, u), user: !!u });
  if (get && path === 'me/order') {
    const id = new URL(req.url).searchParams.get('id') ?? '', find = () => u.owner ? one('SELECT * FROM orders WHERE id = ?', id).first() : one('SELECT * FROM orders WHERE id = ? AND user = ?', id, u.id).first();
    let o = await find(); if (!o) return json({ error: 'Not found' }, 404); if (o.status === 'unpaid' && o.session) { await held(env, o, go).catch(() => {}); o = await find(); }
    const seen = o.status === 'delivered' || u.owner; return json({ id, at: o.at, a: o.a, b: o.b, situation: o.situation, kind: o.kind, paid_at: o.paid_at, status: u.owner ? o.status : told(o.status), fight: seen && o.fight ? JSON.parse(o.fight) : null, owner: !!u.owner, bots: !u.owner || !!env.AI_KEY, again: o.remakes < REMAKES });
  }
  if (!get && path === 'me/order') {
    const text = String(b.situation ?? '').trim(); if (await setting(db, 'shop') === 'on') await credit(env, go).catch(() => {}); const mode = await shop(env, u);
    if (!['on', 'practice'].includes(mode)) return json({ error: mode === 'busy' ? 'We\'re full right now. Please try again tomorrow' : 'Orders aren\'t open yet' }, 403);
    if (!AIS.includes(b.a) || !AIS.includes(b.b) || b.a === b.b) return json({ error: 'Pick two different AIs' }, 400);
    if (text.length < 40 || text.length > 1500) return json({ error: 'Describe the situation in 40 to 1,500 letters' }, 400);
    if (await one('SELECT COUNT(*) n FROM orders WHERE user = ? AND at > ?', u.id, iso(-24 * HOUR)).first('n') >= 10) return json({ error: 'That\'s a lot of orders for one day. Please try again tomorrow' }, 429);
    if (mode === 'on' && await one("SELECT COUNT(*) n FROM orders WHERE user = ? AND status IN ('held', 'queued', 'making', 'ready', 'stuck', 'taking')", u.id).first('n')) return json({ error: 'You already have an order on the way. You can place another when it\'s done' }, 409);
    const id = crypto.randomUUID(); await db.batch([one("DELETE FROM orders WHERE status = 'unpaid' AND at < ?", iso(-72 * HOUR)), one('INSERT INTO orders (id, user, at, a, b, situation) VALUES (?,?,?,?,?,?)', id, u.id, iso(), b.a, b.b, text)]);
    if (mode === 'practice') return json({ id, pay: null });
    try {
      const s = await stripe(env, 'POST', 'checkout/sessions', { mode: 'payment', client_reference_id: id, success_url: `${SITE}/order/?id=${id}`, cancel_url: `${SITE}/order/`, expires_at: Math.floor(Date.now() / 1000) + 31 * 60, 'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': PRICE, 'line_items[0][price_data][product_data][name]': 'One AI fight over your situation',
        'allowed_payment_method_types[0]': 'card', 'payment_intent_data[capture_method]': 'manual', 'payment_intent_data[statement_descriptor_suffix]': 'BOTS FIGHT', 'custom_text[submit][message]': 'For now we only put a hold on the $5. You pay when your fight is ready. If it isn\'t ready within 24 hours, we release the hold.' }, 'pay-' + id, go);
      await one('UPDATE orders SET session = ? WHERE id = ?', s.id, id).run(); return json({ id, pay: s.url });
    } catch (e) { console.log('checkout failed', e.message); await one('DELETE FROM orders WHERE id = ?', id).run(); return json({ error: 'The payment page didn\'t open. Please try again in a minute' }, 502); }
  }
  // Practice only: stands in for the card, for the owner's own order.
  if (!get && path === 'me/pretend') { if (await shop(env, u) !== 'practice') return json({ error: 'Not found' }, 404); const r = await one("UPDATE orders SET status = 'held', kind = 'practice', paid_at = ? WHERE id = ? AND user = ? AND status = 'unpaid'", iso(), String(b.id), u.id).run(); return r.meta.changes ? json({ ok: true }) : json({ error: 'That order is already placed' }, 409); }
  if (!get && path === 'owner/order') {
    const id = String(b.id), read = () => one('SELECT * FROM orders WHERE id = ?', id).first(), moved = () => json({ error: 'That order has already moved on. Reload the page' }, 409);
    // Each step only happens from the right place, so a double click can't do it twice.
    const move = async (set, from) => (await one(`UPDATE orders SET ${set}, started = ? WHERE id = ? AND ${from}`, iso(), id).run()).meta.changes;
    if (b.do === 'accept') return await move("status = 'queued'", "status = 'held'") ? json({ ok: true }) : moved();
    if (b.do === 'redo') return await move("status = 'queued', tries = 0, fight = NULL, remakes = remakes + 1", `status IN ('ready', 'stuck') AND remakes < ${REMAKES}`) ? json({ ok: true }) : moved();
    if (b.do === 'refuse') return !await move("status = 'dropping'", "status IN ('held', 'queued', 'making', 'ready', 'stuck')") ? moved() : await drop(env, await read(), go) ? json({ ok: true }) : json({ error: 'Stripe didn\'t answer. The site will keep trying to release the hold by itself' }, 502);
    if (b.do === 'approve') { if (!await move("status = 'taking'", "status = 'ready'")) return moved(); const s = await take(env, await read(), go); return s === 'delivered' ? json({ ok: true }) : json({ error: s === 'canceled' ? 'The hold had already ended, so nothing was charged and the order is canceled' : 'Stripe didn\'t answer. Try again in a few minutes' }, 502); }
    if (b.do === 'refund') {
      const o = await read(); if (o?.status !== 'delivered') return moved();
      if (o.kind === 'stripe') try { await stripe(env, 'POST', 'refunds', { payment_intent: o.payment }, 'refund-' + id, go); } catch (e) { console.log('refund failed', e.message); return json({ error: 'Stripe didn\'t accept the refund. Try again, or refund it in Stripe' }, 502); }
      return await move("status = 'refunded'", "status = 'delivered'") ? json({ ok: true }) : moved();
    }
    return json({ error: 'Bad request' }, 400);
  }
  return null;
}
// What a customer is told: they don't need to see the steps in between.
export const told = s => ['held', 'queued', 'making', 'ready', 'stuck', 'taking'].includes(s) ? 'making' : s === 'dropping' ? 'canceled' : s;

// Asks Stripe whether the $5 is really on hold. Only Stripe's own answer counts, never the page the customer comes back to.
async function held(env, o, go) {
  const s = await stripe(env, 'GET', 'checkout/sessions/' + o.session, { 'expand[]': 'payment_intent' }, '', go), p = s.payment_intent;
  if (s.client_reference_id === o.id && p?.status === 'requires_capture' && p.amount_capturable === PRICE && p.currency === 'usd') await env.DB.prepare("UPDATE orders SET status = 'held', kind = 'stripe', paid_at = ?, payment = ? WHERE id = ? AND status = 'unpaid'").bind(iso(), p.id, o.id).run();
}
const end = (env, id, status) => env.DB.prepare("UPDATE orders SET status = ?, done_at = ? WHERE id = ? AND status IN ('taking', 'dropping')").bind(status, iso(), id).run();
const look = async (env, o, go) => { try { return (await stripe(env, 'GET', 'payment_intents/' + o.payment, {}, '', go)).status; } catch { return null; } };
// Takes the held money. If the call fails, Stripe is asked what really happened before anything is decided.
async function take(env, o, go) {
  let s = 'succeeded'; if (o.kind === 'stripe') try { s = (await stripe(env, 'POST', `payment_intents/${o.payment}/capture`, {}, 'take-' + o.id + '-' + o.started, go)).status; } catch (e) { console.log('capture failed', e.message); s = await look(env, o, go); }
  const to = s === 'succeeded' ? 'delivered' : s === 'canceled' ? 'canceled' : s === 'requires_capture' ? 'ready' : null; if (to) await end(env, o.id, to); return to;
}
// Releases the hold. Nothing was charged, so this costs nothing.
async function drop(env, o, go) {
  let s = 'canceled'; if (o.kind === 'stripe') try { s = (await stripe(env, 'POST', `payment_intents/${o.payment}/cancel`, {}, '', go)).status; } catch (e) { console.log('cancel failed', e.message); s = await look(env, o, go); }
  if (s !== 'canceled') return false; await end(env, o.id, 'canceled'); return true;
}

// Every five minutes: check for new holds, finish or release what's due, then make the oldest accepted fight.
export async function work(env, go = fetch) {
  const db = env.DB, one = (s, ...v) => db.prepare(s).bind(...v), rows = async (s, ...v) => (await one(s, ...v).all()).results;
  if (env.STRIPE_KEY) for (const o of await rows("SELECT * FROM orders WHERE status = 'unpaid' AND session IS NOT NULL AND at > ? LIMIT 10", iso(-2 * HOUR))) await held(env, o, go).catch(() => {});
  await one("UPDATE orders SET status = 'dropping' WHERE kind = 'stripe' AND status IN ('held', 'queued', 'making', 'ready', 'stuck') AND paid_at < ?", iso(-24 * HOUR)).run();   // the 24-hour promise
  for (const o of await rows("SELECT * FROM orders WHERE status = 'dropping' OR (status = 'taking' AND started < ?) LIMIT 10", iso(-HOUR / 20))) await (o.status === 'taking' ? take : drop)(env, o, go);
  if (!env.AI_KEY) return null;
  await one("UPDATE orders SET status = 'stuck' WHERE status = 'making' AND started < ? AND tries >= ?", iso(-HOUR / 3), TRIES).run();
  const o = await one("UPDATE orders SET status = 'making', started = ?, tries = tries + 1 WHERE id = (SELECT id FROM orders WHERE tries < ? AND (status = 'queued' OR (status = 'making' AND started < ?)) ORDER BY paid_at LIMIT 1) RETURNING *", iso(), TRIES, iso(-HOUR / 3)).first(); if (!o) return null;
  const spent = { cost: 0 }; try {
    const f = await fight(o, env.AI_KEY, spent, go); await one("UPDATE orders SET status = CASE status WHEN 'making' THEN 'ready' ELSE status END, fight = ?, cost = cost + ? WHERE id = ?", JSON.stringify(f), spent.cost, o.id).run();
  } catch (e) { console.log('fight failed', o.id, String(e.message).slice(0, 200)); await one("UPDATE orders SET status = CASE WHEN status != 'making' THEN status WHEN tries >= ? THEN 'stuck' ELSE 'queued' END, cost = cost + ? WHERE id = ?", TRIES, spent.cost, o.id).run(); }
  return o.id;
}
// How much AI credit is left, checked every hour and again before each payment, so the shop closes itself before anyone can pay for a fight we can't make.
export async function credit(env, go = fetch) {
  if (!env.AI_KEY) return; const r = await go('https://openrouter.ai/api/v1/key', { headers: { Authorization: 'Bearer ' + env.AI_KEY } }), d = r.ok ? (await r.json()).data : { limit_remaining: 0 };
  await env.DB.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').bind('credit', JSON.stringify({ left: d.limit_remaining ?? 0, ends: d.expires_at ?? null, at: iso() })).run();
}
