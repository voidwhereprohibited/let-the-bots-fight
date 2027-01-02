/* Share buttons. The same file works on every site, with no outside code and no tracking.
   <share-bar></share-bar>       a row of buttons
   <share-bar menu></share-bar>  one Share button that opens the list
   Optional: text="What people see in the post", url="/address-to-share", label="Words on the button",
   home="/private-page-prefix /another" (those pages share the front page instead) */
(() => {
  if (customElements.get('share-bar')) return;
  const svg = (d, line) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" ${line ? 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"'}/></svg>`;
  const SHARE = svg('M12 15V3M7.5 7.5 12 3l4.5 4.5M6 11H5v10h14V11h-1', 1), LINK = svg('M10 14a4.5 4.5 0 0 0 6.400 0l3.200-3.200a4.500 4.500 0 0 0-6.400-6.400L12 5.600M14 10a4.500 4.500 0 0 0-6.400 0l-3.200 3.200a4.500 4.500 0 0 0 6.400 6.400L12 18.400', 1), MAIL = svg('M3 5h18v14H3zM3 6l9 7 9-7', 1);
  const e = encodeURIComponent, TO = [
    ['Facebook', svg('M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z'), (u, t) => `https://www.facebook.com/sharer/sharer.php?u=${e(u)}`],
    ['X', svg('M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z'), (u, t) => `https://x.com/intent/tweet?text=${e(t)}&url=${e(u)}`],
    ['Reddit', svg('M12 0C5.373 0 0 5.373 0 12c0 3.314 1.343 6.314 3.515 8.485l-2.286 2.286C.775 23.225 1.097 24 1.738 24H12c6.627 0 12-5.373 12-12S18.627 0 12 0Zm4.388 3.199c1.104 0 1.999.895 1.999 1.999 0 1.105-.895 2-1.999 2-.946 0-1.739-.657-1.947-1.539v.002c-1.147.162-2.032 1.15-2.032 2.341v.007c1.776.067 3.4.567 4.686 1.363.473-.363 1.064-.58 1.707-.58 1.547 0 2.802 1.254 2.802 2.802 0 1.117-.655 2.081-1.601 2.531-.088 3.256-3.637 5.876-7.997 5.876-4.361 0-7.905-2.617-7.998-5.87-.954-.447-1.614-1.415-1.614-2.538 0-1.548 1.255-2.802 2.803-2.802.645 0 1.239.218 1.712.585 1.275-.79 2.881-1.291 4.64-1.365v-.01c0-1.663 1.263-3.034 2.88-3.207.188-.911.993-1.595 1.959-1.595Zm-8.085 8.376c-.784 0-1.459.78-1.506 1.797-.047 1.016.64 1.429 1.426 1.429.786 0 1.371-.369 1.418-1.385.047-1.017-.553-1.841-1.338-1.841Zm7.406 0c-.786 0-1.385.824-1.338 1.841.047 1.017.634 1.385 1.418 1.385.785 0 1.473-.413 1.426-1.429-.046-1.017-.721-1.797-1.506-1.797Zm-3.703 4.013c-.974 0-1.907.048-2.77.135-.147.015-.241.168-.183.305.483 1.154 1.622 1.964 2.953 1.964 1.33 0 2.47-.81 2.953-1.964.057-.137-.037-.29-.184-.305-.863-.087-1.795-.135-2.769-.135Z'), (u, t) => `https://www.reddit.com/submit?url=${e(u)}&title=${e(t)}`],
    ['WhatsApp', svg('M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z'), (u, t) => `https://wa.me/?text=${e(t + ' ' + u)}`],
    ['Email', MAIL, (u, t) => `mailto:?subject=${e(t)}&body=${e(u)}`]];
  const CSS = `:host{display:inline-block;font:inherit;font-size:15px;font-weight:600;color:inherit}:host([hidden]){display:none}
.r{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px}
button,a{font:inherit;color:inherit;background:none;border:0;cursor:pointer;text-decoration:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 12px;border-radius:var(--share-radius,22px);white-space:nowrap}
button:hover,a:hover{background:color-mix(in srgb,currentColor 16%,transparent)}button:focus-visible,a:focus-visible{outline:3px solid currentColor;outline-offset:-3px}
svg{width:20px;height:20px;flex:none}.r a span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.m{position:fixed;inset:auto;margin:0;padding:6px;border:2px solid #0b0b10;border-radius:min(var(--share-radius,14px),14px);background:#fff;color:#0b0b10;width:210px;box-shadow:0 10px 30px #0008}.m:popover-open{display:grid}.m :is(a,button){justify-content:flex-start;width:100%;border-radius:min(var(--share-radius,9px),9px)}
.g{display:flex;gap:6px}@media(max-width:900px){:host([menu]:not([label])) .o span{display:none}}`;
  const sheet = new CSSStyleSheet(); sheet.replaceSync(CSS);
  class ShareBar extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const menu = this.hasAttribute('menu'), R = this.attachShadow({ mode: 'open' });
      const copy = `<button type="button" class="c">${LINK}<span class="ct" role="status">Copy link</span></button>`, links = TO.map(([n, i]) => `<a target="_blank" rel="noopener noreferrer">${i}<span>${n}</span></a>`).join('');
      R.adoptedStyleSheets = [sheet]; this.addEventListener('keydown', x => x.stopPropagation());
      R.innerHTML = menu ? `<button type="button" class="o" part="open" aria-haspopup="true">${SHARE}<span>Share</span></button><div class="m" popover>${copy}${links}</div>` : `<div class="r" role="group" aria-label="Share this page"><button type="button" class="n" hidden>${SHARE}<span>Share</span></button>${copy}<span class="g">${links}</span></div>`;
      const $ = s => R.querySelector(s), m = $('.m'), phone = !!navigator.share && matchMedia('(pointer:coarse)').matches, n = $('.n'), c = $('.c'), ct = $('.ct');
      const send = () => { const [url, title] = this.what(); navigator.share({ title, url }).catch(() => {}); };
      if (n && phone) { n.hidden = false; n.onclick = send; } else if (n) n.remove();
      c.onclick = async () => {
        const [u] = this.what(); let ok = true;
        try { await navigator.clipboard.writeText(u); } catch { const t = document.createElement('textarea'); t.value = u; (m || R).append(t); t.select(); try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove(); }
        ct.textContent = ok ? 'Link copied' : 'Copy failed'; clearTimeout(this.t); this.t = setTimeout(() => { ct.textContent = 'Copy link'; m?.hidePopover(); }, 1600);
      };
      const fill = () => { const [u, t] = this.what(); R.querySelectorAll('a').forEach((a, i) => a.href = TO[i][2](u, t)); };
      fill(); for (const k of ['pointerdown', 'focusin', 'click']) R.addEventListener(k, fill, true);
      if (menu) {
        const o = $('.o'), l = this.getAttribute('label') || 'Share'; o.lastChild.textContent = l; o.setAttribute('aria-label', l); m.addEventListener('click', x => x.target.closest('a') && m.hidePopover());
        o.onclick = () => { if (phone) return send(); m.togglePopover(); if (!m.matches(':popover-open')) return; const b = o.getBoundingClientRect(), h = m.offsetHeight; m.style.left = Math.max(8, Math.min(b.left, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = (b.bottom + h + 8 < innerHeight ? b.bottom + 6 : Math.max(8, b.top - h - 6)) + 'px'; };
      }
    }
    /* the page being looked at right now, without tracking or settings in the address; private pages share the front page */
    what() {
      const text = this.getAttribute('text'), to = this.getAttribute('url'), u = new URL(to || location.href, location.href), home = (this.getAttribute('home') || '').split(' ').filter(Boolean);
      if (to) return [u.href, text || document.title];
      for (const k of [...u.searchParams.keys()]) if (/^(utm_.*|fbclid|gclid|count|at|play)$/.test(k)) u.searchParams.delete(k);
      if ((u.pathname === '/' && !u.search) || home.some(h => u.pathname === h || u.pathname.startsWith(h + '/'))) return [u.origin + '/', text || document.querySelector('meta[property="og:title"]')?.content || document.title];
      u.hash = ''; return [u.href, document.title];
    }
  }
  customElements.define('share-bar', ShareBar);
})();
