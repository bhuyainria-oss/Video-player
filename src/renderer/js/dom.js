/** h('div.name', {onclick, title}, children) builds an element. Text is always set as text, never as HTML. */
export function h(spec, props, ...kids) {
  const [tag, ...classes] = spec.split('.'); const el = document.createElement(tag || 'div'); if (classes.length) el.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x);
    else if (k === 'class') el.classList.add(...v.split(' ').filter(Boolean));
    else if (k in el && !k.startsWith('aria') && k !== 'list' && k !== 'role') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids); return el;
}
export const add = (el, kids) => { for (const k of [kids].flat(9)) if (k != null && k !== false) el.append(k); return el; };
export const fill = (el, ...kids) => { el.replaceChildren(); return add(el, kids); };

const I = {
  play: 'M7 4.5v15l12.5-7.5z', pause: 'M7 4.5h3.6v15H7zM13.4 4.5H17v15h-3.6z', next: 'M5 5v14l10-7zM17 5h2.4v14H17z', previous: 'M19 5v14L9 12zM4.6 5H7v14H4.6z',
  back: '!M11 7 5 12l6 5M19 7l-6 5 6 5', forward: '!M13 7l6 5-6 5M5 7l6 5-6 5', full: '!M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', unfull: '!M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  volume: '!M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', mute: '!M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  text: '!M3.5 5.5h17v13h-17zM7 11.5h4M13.5 11.5H17M7 15h7', cast: '!M4 9V5.5h16.5v13H14M4 12.5a6 6 0 0 1 6 6M4 16a2.5 2.5 0 0 1 2.5 2.5', mini: '!M3.5 5h17v14h-17zM12 12h6v4.5h-6z',
  queue: '!M4 6h12M4 11h12M4 16h7M15 14.5v5l4.5-2.5z', adjust: '!M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4', more: 'M6 12a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 0 1 6 12zM13.6 12a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0zM21.2 12a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0z',
  close: '!M6 6l12 12M18 6 6 18', search: '!M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20.5 20.5', gear: '!M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8zM12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9',
  plus: '!M12 5v14M5 12h14', check: '!M5 12.5l4.5 4.5L19 7.5', left: '!M14.5 5.5 8 12l6.5 6.5', bin: '!M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7', mark: '!M7 4.5h10v15l-5-4-5 4z', camera: '!M4 8h4l1.5-2.5h5L16 8h4v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', folder: '!M3.5 6.5h6l2 2.5h9v10h-17z', link: '!M10 14l4-4M8.5 11 6 13.5a3.5 3.5 0 0 0 5 5L13.5 16M15.5 13 18 10.5a3.5 3.5 0 0 0-5-5L10.5 8', film: '!M4 5h16v14H4zM8 5v14M16 5v14M4 9.7h4M4 14.3h4M16 9.7h4M16 14.3h4', music: '!M9 17.5V6l10-2v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('icon');
  const p = document.createElementNS(svg.namespaceURI, 'path'); const d = I[name] ?? I.more; if (d[0] === '!') svg.classList.add('line'); p.setAttribute('d', d.replace('!', '')); svg.append(p); return svg;
}
export const button = (label, onclick, { icon: i, kind = '', title } = {}) => h('button.btn', { type: 'button', class: kind, onclick, title }, i && icon(i), h('span', label));
export const iconButton = (name, label, onclick, props = {}) => h('button.ib', { type: 'button', title: label, 'aria-label': label, onclick, ...props }, icon(name));

export const clock = (t, long = false) => { if (!Number.isFinite(t)) return '0:00'; const neg = t < 0; const s = Math.floor(Math.abs(t)); const p = (n) => String(n).padStart(2, '0'); const H = Math.floor(s / 3600); return `${neg ? '−' : ''}${H || long ? `${H}:${p(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${p(s % 60)}`; };
export const spell = (s) => { const m = Math.round(s / 60); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const bytes = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'language' }) : null;
const THREE = { ger: 'de', deu: 'de', eng: 'en', fre: 'fr', fra: 'fr', spa: 'es', ita: 'it', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', por: 'pt', rus: 'ru', dut: 'nl', nld: 'nl', pol: 'pl', tur: 'tr', ara: 'ar', ben: 'bn', hin: 'hi', swe: 'sv', dan: 'da', nor: 'no', fin: 'fi', cze: 'cs', ces: 'cs', gre: 'el', ell: 'el', heb: 'he', hun: 'hu', rum: 'ro', ron: 'ro', ukr: 'uk', vie: 'vi', tha: 'th', ind: 'id', urd: 'ur' };
export const lang2 = (l) => (l && l !== 'und' ? THREE[l.toLowerCase()] ?? l.toLowerCase().slice(0, 2) : null);
export const language = (l) => { const c = lang2(l); if (!c) return null; try { return names?.of(c) ?? c; } catch { return c; } };

const layers = () => document.getElementById('layers');
let openMenu = null;
export function closeMenu() { openMenu?.remove(); openMenu = null; }
/** items: {label, run, checked, key, note} | '-' | {title} */
export function menu(anchor, items) {
  closeMenu(); const el = h('div.menu', { role: 'menu' });
  for (const i of items.filter(Boolean)) {
    if (i === '-') el.append(h('hr')); else if (i.title) el.append(h('div.menu-title', i.title));
    else el.append(h('button', { type: 'button', role: i.checked === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': i.checked === undefined ? null : String(!!i.checked), disabled: i.disabled, onclick: () => { if (!i.keep) closeMenu(); i.run(); } }, h('span.tick', i.checked ? icon('check') : ''), h('span.grow', i.label, i.note && h('small', i.note)), i.key && h('kbd', i.key)));
  }
  layers().append(el); openMenu = el; const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const w = el.offsetWidth, hh = el.offsetHeight; const up = r.top > innerHeight - r.bottom;
  el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, anchor instanceof Element ? r.left + r.width / 2 - w / 2 : r.left))}px`;
  el.style.top = `${Math.max(8, Math.min(innerHeight - hh - 8, up ? r.top - hh - 8 : r.bottom + 8))}px`;
  el.addEventListener('keydown', (e) => { const b = [...el.querySelectorAll('button:not(:disabled)')]; const n = b.indexOf(document.activeElement); if (e.key === 'ArrowDown') b[(n + 1) % b.length].focus(); else if (e.key === 'ArrowUp') b[(n - 1 + b.length) % b.length].focus(); else if (e.key === 'Escape') { closeMenu(); anchor.focus?.(); } else return; e.preventDefault(); e.stopPropagation(); });
  el.querySelector('button')?.focus({ focusVisible: false }); return el;
}
addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);
export const menuOpen = () => !!openMenu;

export function dialog(title, body, { wide = false, onclose } = {}) {
  const from = document.activeElement; const el = h('dialog.sheet', { class: wide ? 'broad' : '', 'aria-label': title }, h('header', h('h2', title), iconButton('close', 'Close', () => el.close())), h('div.sheet-body', body));
  el.addEventListener('close', () => { el.remove(); onclose?.(); from?.focus?.({ focusVisible: false }); }); el.addEventListener('pointerdown', (e) => { if (e.target === el) el.close(); });
  layers().append(el); el.showModal(); return el;
}
export function toast(message, { action, run, bad = false, ms = 5000 } = {}) {
  let box = layers().querySelector('.toasts'); if (!box) layers().append(box = h('div.toasts', { 'aria-live': 'polite' }));
  if (box.children.length > 2) box.firstChild.remove();
  const el = h('div.toast', { class: bad ? 'bad' : '' }, h('span', message), action && h('button', { type: 'button', onclick: () => { el.remove(); run(); } }, action), iconButton('close', 'Dismiss', () => el.remove()));
  box.append(el); if (ms) setTimeout(() => el.remove(), bad ? ms * 1.8 : ms); return el;
}
export const fail = (err) => toast(err?.message ?? String(err), { bad: true });

export const segmented = (options, value, onpick, label) => { const el = h('div.seg', { role: 'radiogroup', 'aria-label': label }); const draw = (v) => fill(el, options.map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === v), onclick: () => { draw(k); onpick(k); } }, l))); draw(value); el.set = draw; return el; };
export const select = (options, value, onpick, label) => h('select', { 'aria-label': label, onchange: (e) => onpick(options[e.target.selectedIndex][0]) }, options.map(([k, l]) => h('option', { value: String(k), selected: k === value }, l)));
export const toggle = (on, onpick, label) => { const el = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: () => { const v = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(v)); onpick(v); } }, h('i')); el.set = (v) => el.setAttribute('aria-checked', String(!!v)); return el; };
/** Slider with a value you can read. Double-click returns it to its normal value. */
export function slider(label, { min, max, step = 1, value, reset = value, show = (v) => v, oninput }) {
  const out = h('output'); const input = h('input', { type: 'range', min, max, step, value, 'aria-label': label }); const draw = () => { out.textContent = show(+input.value); input.style.setProperty('--at', `${((input.value - min) / (max - min)) * 100}%`); };
  input.addEventListener('input', () => { draw(); oninput(+input.value); }); input.addEventListener('dblclick', () => { input.value = reset; draw(); oninput(reset); });
  const el = h('label.slide', h('span', label), out, input); el.set = (v) => { input.value = v; draw(); }; draw(); return el;
}
