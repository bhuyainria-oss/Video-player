import { h, clock } from './dom.js';
import { app, settings, on } from './state.js';
import { paint } from './colourline.js';

/** The timeline: scene colours, chapters, bookmarks, repeat range and previews. */
export class Timeline {
  constructor(player) {
    this.p = player; this.palette = null; this.marks = [];
    this.canvas = h('canvas'); this.ticks = h('div.ticks'); this.range = h('div.loop', { hidden: true }); this.head = h('div.head'); this.shot = h('img', { alt: '', hidden: true }); this.when = h('b'); this.where = h('span'); this.tip = h('div.tip', { hidden: true }, this.shot, h('div', this.when, this.where));
    this.bar = h('div.bar', this.canvas, this.ticks, this.range, this.head); this.el = h('div.timeline', { role: 'slider', tabIndex: 0, 'aria-label': 'Position in film', 'aria-valuemin': 0 }, this.bar, this.tip);
    this.el.addEventListener('pointerdown', (e) => { if (e.button || !player.duration) return; this.el.setPointerCapture(e.pointerId); this.drag = true; this.to(e); });
    this.el.addEventListener('pointermove', (e) => { this.peek(e); if (this.drag) this.to(e, true); }); for (const x of ['pointerup', 'pointercancel']) this.el.addEventListener(x, (e) => { if (this.drag) { this.drag = false; this.to(e); } });
    this.el.addEventListener('pointerleave', () => { this.tip.hidden = true; clearTimeout(this.soon); });
    new ResizeObserver(() => this.draw()).observe(this.bar); on('settings', (k) => { if (k === 'colourLine' || k === 'theme' || k === 'accent') this.draw(); });
    for (const n of ['time', 'open']) player.addEventListener(n, () => this.draw());
  }
  at(e) { const r = this.bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * this.p.duration; }
  to(e, moving) { const t = this.at(e); if (moving && this.p.feed && !this.p.feed.has(t)) { this.ghost = t; this.draw(); return; } this.ghost = null; this.p.seek(t); }
  peek(e) {
    if (!this.p.duration) return; const t = this.at(e); const r = this.bar.getBoundingClientRect(); this.tip.hidden = false; this.when.textContent = clock(t); this.where.textContent = this.p.media.chapters.findLast((c) => c.start <= t)?.title ?? '';
    const half = Math.max(60, this.tip.offsetWidth / 2); this.tip.style.left = `${Math.max(half, Math.min(r.width - half, e.clientX - r.left))}px`; clearTimeout(this.soon); if (!this.p.media.info.video) return; const id = this.p.media.id;
    this.soon = setTimeout(async () => { const src = await vr.call('media.thumb', id, t).catch(() => null); if (src && this.p.media?.id === id) { this.shot.src = src; this.shot.hidden = false; } }, 60);
  }
  open(media) { this.palette = null; this.shot.hidden = true; this.shot.removeAttribute('src'); this.tip.hidden = true; this.setTicks(); this.draw(); if (media.path && media.info.video) vr.call('media.palette', media.id).then((p) => { if (this.p.media === media) { this.palette = app.palettes[media.fp] = p; this.last = null; this.draw(); } }).catch(() => {}); }
  setTicks(marks = this.marks) { this.marks = marks; const d = this.p.duration; this.ticks.replaceChildren(); if (!d) return; for (const c of this.p.media.chapters.slice(1)) this.ticks.append(h('i', { style: { left: `${(c.start / d) * 100}%` } })); for (const m of marks) this.ticks.append(h('i.mark', { title: m.name, style: { left: `${(m.t / d) * 100}%` } })); }
  draw() {
    const d = this.p.duration; const t = this.ghost ?? this.p.time; const part = d ? Math.min(1, t / d) : 0; this.head.style.left = `${part * 100}%`; const l = this.p.loop; this.range.hidden = !l || !d; if (l && d) { this.range.style.left = `${(l.a / d) * 100}%`; this.range.style.width = `${(((l.b ?? t) - l.a) / d) * 100}%`; }
    this.el.setAttribute('aria-valuemax', Math.round(d)); this.el.setAttribute('aria-valuenow', Math.round(t)); this.el.setAttribute('aria-valuetext', `${clock(t)} of ${clock(d)}`); this.el.classList.toggle('live', !!this.p.media?.live);
    const key = `${this.bar.clientWidth}x${this.bar.clientHeight}|${Math.round(part * this.bar.clientWidth * 2)}|${!!this.palette}|${settings.colourLine}|${settings.theme}`; if (key === this.last) return; this.last = key; paint(this.canvas, settings.colourLine ? this.palette : null, { part });
  }
}
