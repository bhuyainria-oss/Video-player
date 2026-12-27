import { h, fill, lang2, language } from './dom.js';
import { settings, on } from './state.js';
import JASSUB from '/lib/jassub/jassub.es.js';

const find = (cues, t) => { let lo = 0, hi = cues.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cues[m].s <= t) lo = m + 1; else hi = m; } const out = []; for (let i = lo - 1; i >= 0 && i > lo - 12; i--) if (cues[i].e > t) out.unshift(cues[i]); return out; };
/** Draw the few tags that are allowed (i, b, u) without ever using HTML. */
export function styled(text) {
  const root = document.createDocumentFragment(); const stack = [root];
  for (const part of text.split(/(<\/?[ibu]>)/)) { const m = /^<(\/?)([ibu])>$/.exec(part); if (!m) stack.at(-1).append(part); else if (m[1]) { if (stack.length > 1) stack.pop(); } else { const e = document.createElement(m[2]); stack.at(-1).append(e); stack.push(e); } } return root;
}
export const plainText = (t) => t.replace(/<\/?[ibu]>/g, '');
export const trackName = (t) => t.name ?? [language(t.lang), t.title && t.title !== language(t.lang) ? t.title : null, t.forced ? 'forced' : null].filter(Boolean).join(', ') ?? 'Subtitles';

/** Shows up to three tracks together, each with its own place and timing. */
export class Subtitles extends EventTarget {
  constructor(player) {
    super(); this.player = player; this.tracks = []; this.active = []; this.visible = true; this.speak = null;
    this.el = h('div.subs', { 'aria-hidden': 'true' }); player.stage.append(this.el); this.look(); on('settings', () => { this.look(); this.engrave(); });
    setInterval(() => { if (player.media) this.draw(); }, 80); player.addEventListener('time', () => this.draw(true));
  }
  look() {
    const s = settings; this.el.dataset.back = s.subBack; this.el.style.setProperty('--sub-size', s.subSize / 100); this.el.style.setProperty('--sub-colour', s.subColour); this.el.style.setProperty('--sub-font', s.subFont === 'system-ui' ? 'system-ui' : `"${s.subFont}"`);
  }
  async open(media) {
    this.clear(); const ticket = (this.ticket = {}); let list = []; try { list = await vr.call('subs.list', media.id); } catch { /* none */ } if (this.ticket !== ticket) return;
    this.tracks = list.map((t) => ({ ...t, name: undefined })); this.changed(); await this.choose(media);
  }
  /** Pick a track the way a person would: their language, only when they need it. */
  async choose(media) {
    const want = settings.subLang.split(/[,\s]+/).map((x) => x.slice(0, 2).toLowerCase()).filter(Boolean); const heard = lang2(media.info.audio[this.player.audio]?.lang);
    const by = (l, f) => this.tracks.find((t) => lang2(t.lang) === l && !!t.forced === f); let t = null;
    if (heard && want.includes(heard)) t = by(heard, true); else if (settings.subAuto && (heard || want.length)) t = want.map((l) => by(l, false)).find(Boolean) ?? (heard ? null : this.tracks.find((x) => x.default));
    if (t) await this.show(t.key, { quiet: true });
  }
  clear() { this.ticket = null; this.tracks = []; this.active = []; this.last = null; fill(this.el); this.dropStyled(); speechSynthesis?.cancel(); this.changed(); }
  changed() { this.dispatchEvent(new Event('change')); }
  isOn(key) { return this.active.some((a) => a.key === key); }
  async show(key, { quiet } = {}) {
    const t = this.tracks.find((x) => x.key === key); if (!t || this.isOn(key)) return; const media = this.player.media;
    if (t.image) { for (const a of this.active.filter((x) => x.image)) this.hide(a.key); const n = t.key.startsWith('in:') ? t.n : null; if (n === null) throw new Error('Picture subtitles in separate files are not supported yet.'); this.active.push(t); this.player.setBurn(n); return this.changed(); }
    if (this.active.length >= 3) this.active.shift();
    if (!t.cues) { t.loading = true; this.changed(); try { const { cues, ass } = await vr.call('subs.load', media.id, key); t.cues = cues; t.ass = ass; } catch (e) { t.loading = false; this.changed(); if (!quiet) throw e; return; } t.loading = false; }
    if (this.player.media !== media) return; t.delay ??= 0; t.place ??= this.active.some((a) => (a.place ?? 'bottom') === 'bottom' && !a.image) ? 'top' : 'bottom'; if (!this.isOn(key)) this.active.push(t); this.engrave(); this.changed();
  }
  hide(key) { const t = this.active.find((x) => x.key === key); this.active = this.active.filter((x) => x.key !== key); if (t?.image) this.player.setBurn(null); this.engrave(); this.changed(); }
  async toggle() { if (this.active.length) { this.visible = !this.visible; this.last = null; this.engrave(); this.changed(); return this.visible; } const t = this.tracks.find((x) => !x.image) ?? this.tracks[0]; if (t) { this.visible = true; await this.show(t.key); return true; } return null; }
  put(track) { this.tracks = [...this.tracks.filter((t) => t.key !== track.key), track]; this.changed(); return track; }
  set(key, o) { const t = this.tracks.find((x) => x.key === key); if (t) Object.assign(t, o); this.last = null; this.engrave(); this.changed(); }
  /** The track the transcript and line-by-line tools work with. */
  get main() { return this.active.find((t) => t.cues) ?? null; }

  draw(now) {
    const t = this.player.time; const lines = !this.visible ? [] : this.active.filter((a) => a.cues && a !== this.engraved).map((a) => [a, find(a.cues, t - (a.delay ?? 0))]);
    const key = lines.map(([a, c]) => `${a.key}${a.place}${c.map((x) => x.s + x.t).join()}`).join('|'); if (key === this.last) return; this.last = key;
    const slot = (p) => lines.filter(([a, c]) => a.place === p && c.length).map(([a, c]) => h('div.cue', { dir: 'auto', 'data-order': this.active.indexOf(a) }, h('span', c.flatMap((x, i) => [i ? '\n' : '', styled(x.t)]))));
    fill(this.el, h('div.slot.slot-top', slot('top')), h('div.slot.slot-bottom', slot('bottom')));
    if (this.speak && this.player.playing) { const s = this.active.find((a) => a.key === this.speak); const cue = s && find(s.cues, t - (s.delay ?? 0)).at(-1); if (cue && cue !== this.spoken) { this.spoken = cue; const u = new SpeechSynthesisUtterance(plainText(cue.t).replace(/\n/g, ' ')); u.lang = lang2(s.lang) ?? ''; u.rate = Math.min(2, 1.15 * this.player.speed); speechSynthesis.cancel(); speechSynthesis.speak(u); } }
  }
  // Styled (ASS) subtitles are drawn by libass, the renderer their authors test with.
  dropStyled() { this.ass?.destroy(); this.ass = null; this.engraved = null; }
  async engrave() {
    const t = this.visible && settings.subOriginal ? this.active.find((a) => a.ass) : null;
    if (!t) { this.dropStyled(); this.last = null; return; } if (this.engraved === t && this.ass) { this.ass.timeOffset = -(t.delay ?? 0); return; }
    this.dropStyled(); this.engraved = t; this.last = null; const fonts = await vr.call('subs.fonts', this.player.media.id).catch(() => []); if (this.engraved !== t || this.ass) return;
    try { this.ass = new JASSUB({ video: this.player.video, subContent: t.ass, workerUrl: '/lib/jassub/jassub-worker.js', wasmUrl: '/lib/jassub/jassub-worker.wasm', modernWasmUrl: '/lib/jassub/jassub-worker-modern.wasm', legacyWasmUrl: '/lib/jassub/jassub-worker.wasm.js', fonts, availableFonts: { 'liberation sans': '/lib/jassub/default.woff2' }, fallbackFont: 'liberation sans', useLocalFonts: true, timeOffset: -(t.delay ?? 0) }); this.ass.addEventListener?.('error', () => { this.dropStyled(); }); }
    catch { this.dropStyled(); }
  }
}
