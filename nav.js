// The log in link on every page. Someone who has logged in here gets "Your account", and the owner gets "Back end" too.
// The server says who they are, and it checks again before it shows any numbers.
(() => {
  const root = document.currentScript?.dataset.root ?? '', box = document.createElement('nav'), link = (t, to) => { const a = document.createElement('a'); a.textContent = t; a.href = root + to; box.append(a); }; let was = false;
  if (!location.hostname.endsWith('letthebotsfight.xyz')) return;
  try { was = !!localStorage.getItem('in'); } catch { /* storage is blocked */ }
  box.id = 'nav'; box.setAttribute('aria-label', 'Account'); const show = u => { box.replaceChildren(); if (u?.owner) link('Back end', 'owner/'); else link(u ? 'Your account' : 'Log in', 'account/'); };
  show(null); if (was) { box.style.visibility = 'hidden'; fetch('/api/auth').then(r => r.json()).then(a => { if (!a.user) { try { localStorage.removeItem('in'); } catch { /* storage is blocked */ } } show(a.user); }).catch(() => {}).finally(() => { box.style.visibility = ''; }); }
  const css = document.createElement('style'); css.textContent = '#nav{position:absolute;right:14px;top:12px;z-index:4;display:flex;gap:8px}#nav a{background:#fff;color:#1d1b30;border:3px solid #1d1b30;border-radius:10px;padding:8px 14px;font-weight:700;font-size:15px;text-decoration:none}.fight #nav,.plainpage #nav,.done #nav{display:none}@media(max-width:759px){#nav{top:6px;right:8px}#nav a{padding:5px 10px;font-size:14px;border-width:2px}}';
  document.head.append(css); document.body.append(box);
})();
