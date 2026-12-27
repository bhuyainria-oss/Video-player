import { h, fill, icon, button, iconButton, clock, spell, menu, fail } from './dom.js';
import { app, settings, on, progressOf, emit, setSetting } from './state.js';
import { paint } from './colourline.js';
import { run } from './commands.js';

const artUrl = (k) => (k ? `/art/${encodeURIComponent(k)}` : null);
const fold = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** A thin strip in the film's own colours, filled up to where the person stopped. */
export function colourStrip(fp, part) { const c = h('canvas.strip'); const draw = () => paint(c, settings.colourLine ? app.palettes[fp] : null, { part, dim: 0.3 }); requestAnimationFrame(draw); new ResizeObserver(draw).observe(c); return c; }

export class LibraryView {
  constructor(open) {
    this.open = open; this.tab = 'home'; this.query = ''; this.body = h('div.lib-body'); this.tabs = h('nav.tabs', { 'aria-label': 'Library' });
    this.find = h('input', { type: 'search', placeholder: 'Search your library', 'aria-label': 'Search your library', oninput: (e) => { this.query = e.target.value; this.draw(); } });
    this.bar = h('header.top', this.tabs, h('label.find', icon('search'), this.find), h('div.top-actions', iconButton('plus', 'Open something', (e) => menu(e.currentTarget, [{ label: 'Open file…', run: () => run('open') }, { label: 'Open link…', run: () => run('openLink') }, { label: 'Open playlist…', run: () => run('openPlaylist') }, '-', { label: 'Add folder to library…', run: () => run('addFolder') }, { label: 'Record the screen…', run: () => run('record') }])), iconButton('gear', 'Settings', () => run('settings'))));
    this.el = h('main.library', this.bar, this.body); let queued = false; const redraw = () => { if (queued || this.el.hidden) return; queued = true; setTimeout(() => { queued = false; if (!this.el.hidden) this.draw(); }, 120); };
    on('library', redraw); on('progress', redraw); on('settings', (k) => { if (['density', 'colourLine', 'online'].includes(k)) redraw(); });
  }
  go(tab) { this.tab = tab; this.show = null; this.body.scrollTop = 0; this.draw(); }
  get items() { return app.library.items; }
  series() { const m = new Map(); for (const i of this.items.filter((x) => x.kind === 'episode')) { if (!m.has(i.show)) m.set(i.show, []); m.get(i.show).push(i); } for (const l of m.values()) l.sort((a, b) => a.season - b.season || a.episode - b.episode); return m; }
  /** Things half watched, newest first, plus the next episode of a series that was just finished. */
  continuing() {
    const byFp = new Map(this.items.filter((i) => i.fp).map((i) => [i.fp, i])); const out = []; const shows = new Set(); const series = this.series();
    for (const rec of app.history) {
      const it = byFp.get(rec.fp) ?? (rec.path ? { ...rec, id: rec.fp } : null); if (!it) continue; const p = progressOf(rec.fp); if (app.progress[rec.fp]?.cleared) continue;
      if (it.kind === 'episode') { if (shows.has(it.show)) continue; shows.add(it.show); if (p?.done) { const l = series.get(it.show) ?? []; const n = l[l.findIndex((x) => x.id === it.id) + 1]; if (n && !progressOf(n.fp)?.done) out.push({ it: n, p: progressOf(n.fp), next: true }); continue; } }
      if (p && !p.done && p.t > 15) out.push({ it, p });
    } return out.slice(0, 13);
  }
  name(i) { return i.kind === 'episode' ? app.library.shows[i.show]?.episodes?.[`${i.season}x${i.episode}`]?.title ?? i.title : i.title; }
  detail(i) { return i.kind === 'episode' ? `${i.show}, S${i.season} E${i.episode}` : i.kind === 'music' ? i.artist ?? '' : i.year ? String(i.year) : ''; }
  menuFor(e, i) { e.preventDefault(); const p = progressOf(i.fp); menu({ x: e.clientX, y: e.clientY }, [{ label: 'Play from the start', run: () => this.open(i.path, { at: 0 }) }, { label: 'Play next', run: () => run('queueNext', i) }, { label: 'Add to queue', run: () => run('queueAdd', i) }, '-', i.fp && { label: p?.done ? 'Mark as not watched' : 'Mark as watched', run: () => { run('markWatched', i, !p?.done); } }, p && !p.done && { label: 'Remove from Continue watching', run: async () => { app.progress = await vr.call('progress.clear', i.fp); emit('progress'); } }, { label: vr.platform === 'darwin' ? 'Show in Finder' : 'Show in folder', run: () => vr.call('media.reveal', i.path) }]); }

  wide(i, { p, next } = {}) {
    p ??= progressOf(i.fp); const src = artUrl(i.frame ?? i.art);
    return h('button.wide', { type: 'button', onclick: () => this.open(i.path), oncontextmenu: (e) => this.menuFor(e, i), title: i.path }, h('span.pic', src ? h('img', { src, alt: '', loading: 'lazy' }) : icon(i.kind === 'music' ? 'music' : 'film'), i.hdr && h('span.tag', 'HDR'), p?.done && h('span.seen', { title: 'Watched' }, icon('check'))), p && !p.done && p.t > 5 ? colourStrip(i.fp, p.part) : null,
      h('strong', this.name(i)), h('small', [this.detail(i), p && !p.done && p.t > 5 ? `${spell(p.d - p.t)} left` : next ? 'Next episode' : i.duration ? spell(i.duration) : i.broken ? 'Cannot be read' : ''].filter(Boolean).join(', ')));
  }
  poster({ title, sub, art, frame, done, onclick, oncontextmenu }) {
    return h('button.poster', { type: 'button', onclick, oncontextmenu, title }, h('span.sheet-art', { class: art ? '' : 'made' }, art ? h('img', { src: artUrl(art), alt: '', loading: 'lazy' }) : [frame && h('img', { src: artUrl(frame), alt: '', loading: 'lazy' }), h('b', title)], done && h('span.seen', { title: 'Watched' }, icon('check'))), h('strong', title), h('small', sub));
  }
  filmPoster(i) { return this.poster({ title: i.title, sub: [i.year, i.duration && spell(i.duration)].filter(Boolean).join(', '), art: i.poster, frame: i.frame, done: progressOf(i.fp)?.done, onclick: () => this.open(i.path), oncontextmenu: (e) => this.menuFor(e, i) }); }
  showPoster(name, eps) { const s = app.library.shows[name]; const left = eps.filter((e) => !progressOf(e.fp)?.done).length; return this.poster({ title: name, sub: left ? `${left} to watch` : `${eps.length} watched`, art: s?.poster ?? eps.find((e) => e.poster)?.poster, frame: eps[0].frame, done: !left, onclick: () => { this.show = name; this.body.scrollTop = 0; this.draw(); } }); }
  row(title, kids, kind = 'wides', more) { return kids.length ? h('section.shelf', h('h2', title, more && h('button.more', { type: 'button', onclick: more }, 'Show all')), h(`div.${kind}`, kids)) : null; }

  draw() {
    const has = this.items.length; const T = [['home', 'Home'], ['films', 'Films'], ['series', 'Series'], ['music', 'Music'], ['history', 'History']]; fill(this.tabs, T.map(([k, l]) => h('button', { type: 'button', 'aria-current': this.tab === k ? 'page' : null, onclick: () => { this.query = this.find.value = ''; this.go(k); } }, l)));
    const y = this.body.scrollTop; fill(this.body, this.query ? this.results() : this.show ? this.showPage() : this.tab === 'home' ? this.home() : this.tab === 'films' ? this.films() : this.tab === 'series' ? this.allSeries() : this.tab === 'music' ? this.music() : this.past()); this.body.scrollTop = y;
    void has;
  }
  empty() {
    return h('div.empty', h('h1', 'Your films, in one place'), h('p', 'Drop a video anywhere in this window to watch it, or add a folder and Vespereel will sort your films, series and music for you.'), h('div.row', button('Add folder', () => run('addFolder'), { icon: 'folder', kind: 'main' }), button('Open file', () => run('open'), { icon: 'film' }), button('Open link', () => run('openLink'), { icon: 'link' })));
  }
  home() {
    const cont = this.continuing(); if (!this.items.length && !cont.length) return app.library.scanning ? h('div.empty', h('h1', 'Looking through your folder'), h('p', 'Films appear here as they are found.')) : this.empty(); const [first, ...rest] = cont; const recent = [...this.items].filter((i) => i.kind !== 'music' && !progressOf(i.fp)).sort((a, b) => b.added - a.added).slice(0, 12); const films = this.items.filter((i) => i.kind === 'film'); const lead = first ?? (recent[0] && { it: recent[0], p: null });
    return [lead && this.lead(lead), app.library.scanning && h('p.note', 'Still looking through your folders.'), !settings.online && this.items.some((i) => i.kind === 'episode') && !localStorage.getItem('noOnline') && h('div.ask', h('p', 'Get posters and episode names for your series? This sends series names to TVmaze.'), h('div.row', button('Get artwork', async () => { await setSetting('online', true); run('enrich'); this.draw(); }), button('No thanks', () => { localStorage.setItem('noOnline', 1); this.draw(); }, { kind: 'quiet' }))),
      this.row('Continue watching', rest.map((c) => this.wide(c.it, c))), this.row('Recently added', recent.filter((i) => i !== lead?.it).map((i) => this.wide(i))), this.row('Series', [...this.series()].slice(0, 12).map(([n, e]) => this.showPoster(n, e)), 'posters', () => this.go('series')), this.row('Films', films.slice(0, 18).map((i) => this.filmPoster(i)), 'posters', () => this.go('films'))];
  }
  lead({ it, p, next }) {
    const src = artUrl(it.frame ?? it.art); const started = p && p.t > 5;
    return h('section.lead', src && h('img.lead-pic', { src, alt: '' }), h('div.lead-text', h('p', [this.detail(it), it.kind === 'film' && it.duration ? spell(it.duration) : ''].filter(Boolean).join(', ')), h('h1', this.name(it)), started && h('div.lead-line', colourStrip(it.fp, p.part), h('span', `${clock(p.t)} of ${clock(p.d)}`)), h('div.row', button(started ? 'Resume' : next ? 'Play next episode' : 'Play', () => this.open(it.path), { icon: 'play', kind: 'main' }), started && button('Start over', () => this.open(it.path, { at: 0 })))));
  }
  sorted(list) { const s = this.sort ?? 'added'; const c = new Intl.Collator(undefined, { numeric: true }); return [...list].sort({ added: (a, b) => b.added - a.added, title: (a, b) => c.compare(a.title, b.title), year: (a, b) => (b.year ?? 0) - (a.year ?? 0), length: (a, b) => (b.duration ?? 0) - (a.duration ?? 0) }[s]); }
  heading(title, sorts) { return h('div.page-head', h('h1', title), sorts && h('select', { 'aria-label': 'Sort by', onchange: (e) => { this.sort = e.target.value; this.draw(); } }, [['added', 'Newest first'], ['title', 'A to Z'], ['year', 'By year'], ['length', 'Longest first']].map(([v, l]) => h('option', { value: v, selected: (this.sort ?? 'added') === v }, l)))); }
  none(what) { return h('div.empty.small', h('p', `No ${what} yet. Add a folder that contains some.`), h('div.row', button('Add folder', () => run('addFolder'), { icon: 'folder', kind: 'main' }))); }
  films() { const l = this.items.filter((i) => i.kind === 'film'); return [this.heading('Films', l.length), l.length ? h('div.posters.all', this.sorted(l).map((i) => this.filmPoster(i))) : this.none('films')]; }
  allSeries() { const l = [...this.series()]; return [this.heading('Series'), l.length ? h('div.posters.all', l.sort(([a], [b]) => a.localeCompare(b)).map(([n, e]) => this.showPoster(n, e))) : this.none('series')]; }
  showPage() {
    const eps = this.series().get(this.show); if (!eps) { this.show = null; return this.home(); } const s = app.library.shows[this.show]; const seasons = [...new Set(eps.map((e) => e.season))]; const next = eps.find((e) => !progressOf(e.fp)?.done) ?? eps[0];
    return [h('div.show-head', h('button.back', { type: 'button', onclick: () => { this.show = null; this.draw(); } }, icon('left'), 'Back'), h('h1', this.show), s?.summary && h('p', s.summary), h('div.row', button(`Play season ${next.season}, episode ${next.episode}`, () => this.open(next.path), { icon: 'play', kind: 'main' })), s?.source && h('small', 'Details from ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); vr.call('app.external', s.url); } }, s.source))), seasons.map((n) => this.row(`Season ${n}`, eps.filter((e) => e.season === n).map((e) => this.wide(e))))];
  }
  track(i) { return h('li', h('button', { type: 'button', onclick: () => this.open(i.path), oncontextmenu: (e) => this.menuFor(e, i) }, h('span.thumb', i.frame || i.art ? h('img', { src: artUrl(i.frame ?? i.art), alt: '', loading: 'lazy' }) : icon(i.kind === 'music' ? 'music' : 'film')), h('span.grow', h('strong', this.name(i)), h('small', this.detail(i) || i.album || '')), h('span', i.duration ? clock(i.duration) : ''))); }
  music() { const l = this.items.filter((i) => i.kind === 'music'); return [this.heading('Music', l.length), l.length ? h('ol.tracks', this.sorted(l).map((i) => this.track(i))) : this.none('music')]; }
  past() { const byFp = new Map(this.items.map((i) => [i.fp, i])); return [h('div.page-head', h('h1', 'History'), app.history.length > 0 && button('Clear history', async () => { app.history = await vr.call('history.clear'); this.draw(); }, { kind: 'quiet' })), app.history.length ? h('ol.tracks', app.history.filter((x) => x.path).map((x) => { const i = { ...x, ...(byFp.get(x.fp) ?? {}) }; const li = this.track(i); li.querySelector('small').textContent = [this.detail(i), new Date(x.at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })].filter(Boolean).join(', '); return li; })) : h('div.empty.small', h('p', 'Films you watch are listed here.'))]; }
  results() { const q = fold(this.query).split(/\s+/).filter(Boolean); const hit = this.items.filter((i) => { const s = fold([this.name(i), i.title, i.show, i.artist, i.album, i.year].join(' ')); return q.every((w) => s.includes(w)); }); return [h('div.page-head', h('h1', hit.length ? `${hit.length} found` : 'Nothing found')), h('div.wides.all', hit.slice(0, 200).map((i) => this.wide(i)))]; }
}
export { fail };
