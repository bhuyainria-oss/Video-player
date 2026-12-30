import { Feed } from './feed.js';
import { Sound } from './sound.js';

const NEUTRAL = { brightness: 100, contrast: 100, saturation: 100, hue: 0, gamma: 100, sharpness: 0, zoom: 100, x: 0, y: 0, rotate: 0, flip: false, aspect: 'auto', bars: null };
const order = ['direct', 'remux', 'transcode'];

/**
 * Plays one item at a time. Time here is always film time, whichever way the film is being played.
 * Events: open, time, state, seek, ended, waiting, mode, picture, failed
 */
export class Player extends EventTarget {
  constructor(stage) {
    super(); this.stage = stage; this.video = document.createElement('video'); this.video.crossOrigin = 'anonymous'; this.video.playsInline = true; this.video.disableRemotePlayback = true;
    this.hold = document.createElement('canvas'); this.hold.className = 'hold'; this.frame = document.createElement('div'); this.frame.className = 'frame'; this.frame.append(this.video, this.hold); stage.append(this.frame);
    this.sound = new Sound(this.video); this.picture = { ...NEUTRAL }; this.loop = null; this.speed = 1; this.media = null; this.audio = 0; this.audioDelay = 0; this.burn = null;
    const v = this.video; const tell = (n, d) => this.dispatchEvent(new CustomEvent(n, { detail: d })); this.tell = tell;
    for (const e of ['play', 'pause']) v.addEventListener(e, () => tell('state')); v.addEventListener('timeupdate', () => this.tick()); v.addEventListener('waiting', () => { tell('waiting', true); this.nudge(); });
    for (const e of ['playing', 'canplay', 'seeked']) v.addEventListener(e, () => { if (!v.seeking) { this.release(); tell('waiting', false); } }); v.addEventListener('loadedmetadata', () => { this.layout(); });
    v.addEventListener('ended', () => this.finished()); v.addEventListener('error', () => { if (this.media && v.error && v.getAttribute('src')) this.trouble(new Error(v.error.message || 'This file could not be decoded.')); });
    new ResizeObserver(() => this.layout()).observe(stage);
  }
  get time() { return this.pending ?? this.video.currentTime; }
  get duration() { return this.media?.info.duration || (Number.isFinite(this.video.duration) ? this.video.duration : 0); }
  get playing() { return !!this.media && !this.video.paused; }

  async open(media, { at = 0, audio = 0, play = true } = {}) {
    this.shut(); this.media = media; this.audio = audio; this.audioDelay = 0; this.sound.set({ delay: 0 }); this.burn = null; this.loop = null; this.force = null; this.picture = { ...NEUTRAL, ...keepLook(this.picture) }; this.wanted = play;
    this.tell('open'); await this.load(at);
  }
  shut() { this.feed?.close(); this.feed = null; clearTimeout(this.later); this.pending = null; this.media = null; this.ticket = (this.ticket ?? 0) + 1; this.video.removeAttribute('src'); this.video.load(); this.hold.hidden = true; }

  async load(at) {
    const ticket = (this.ticket = (this.ticket ?? 0) + 1); const m = this.media; this.pending = at; this.freeze(); this.tell('waiting', true);
    let s; try { s = await vr.call('media.stream', m.id, { t: at, audio: this.audio, burn: this.burn, force: this.force, audioDelay: this.audioDelay }); } catch (e) { if (ticket === this.ticket) this.tell('failed', e); return; }
    if (ticket !== this.ticket) return; this.feed?.close(); this.feed = null; this.mode = s; this.tell('mode', s); const v = this.video;
    if (s.mode === 'direct') {
      v.src = s.url; const go = () => { if (ticket !== this.ticket) return; if (at > 0) v.currentTime = at; this.pending = null; }; v.readyState >= 1 ? go() : v.addEventListener('loadedmetadata', go, { once: true });
    } else {
      const more = m.path ? null : async (t, renew) => (await vr.call('media.stream', m.id, { t, audio: this.audio, burn: this.burn, force: s.mode, audioDelay: this.audioDelay, renew })).url;
      this.feed = new Feed(v, s.url, { at, more: m.live ? null : more, duration: this.duration, live: m.live, onend: () => { if (ticket === this.ticket) this.finished(true); }, onfail: (e) => { if (ticket === this.ticket) this.trouble(e); } });
      v.addEventListener('seeked', () => { if (ticket === this.ticket) this.pending = null; }, { once: true });
    }
    v.playbackRate = v.defaultPlaybackRate = this.speed; v.preservesPitch = this.pitch !== false;
    if (this.wanted) { this.sound.wake(); v.play().catch((e) => { if (e.name === 'NotAllowedError') this.tell('state'); }); }
  }
  /** If one way of playing fails, quietly try the next more compatible one. */
  trouble(err) {
    if (!this.media) return; const now = this.mode?.mode ?? 'direct'; const next = order[order.indexOf(now) + 1]; const at = this.time;
    // On the web a broken connection is far more likely than a film this computer cannot play.
    if (!this.media.path && !err?.unsupported && at > 1 && !(this.brokeAt > at - 20 && ++this.breaks > 2)) { if (!(this.brokeAt > at - 20)) this.breaks = 0; this.brokeAt = at; this.force = now; this.load(at); return; }
    if (next && !(now === 'remux' && !this.media.info.video)) { this.force = next; this.load(at); return; }
    if (now === 'transcode' && !this.retried && this.duration && at < this.duration - 5) { this.retried = true; this.load(at); return; }
    this.tell('waiting', false); this.tell('failed', err);
  }
  finished(empty = false) {
    if (!this.media) return; if (!empty && this.duration && !this.media.live && this.video.currentTime < this.duration - 8 && this.mode?.mode !== 'direct' && !this.retried) { this.retried = true; this.load(this.video.currentTime); return; }
    this.pending = null; this.tell('waiting', false); this.tell('ended');
  }
  tick() {
    if (!this.media || this.pending !== null) return; const t = this.video.currentTime;
    if (this.loop?.b && t >= this.loop.b - 0.03) return this.seek(this.loop.a); this.tell('time', t);
  }
  /** Step over small holes that some damaged files have. */
  nudge() { const v = this.video; const b = v.buffered; if (!this.feed || this.pending !== null) return; for (let i = 0; i < b.length; i++) { const gap = b.start(i) - v.currentTime; if (gap > 0.01 && gap < 1.5) { v.currentTime = b.start(i) + 0.01; return; } } }

  play() { if (!this.media) return; this.wanted = true; this.sound.wake(); if (this.video.ended || (this.duration && this.time >= this.duration - 0.2)) return this.seek(0); this.video.play().catch(() => {}); }
  pause() { this.wanted = false; this.video.pause(); }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) {
    if (!this.media || this.media.live) return; const to = Math.max(0, Math.min(t, Math.max(0, this.duration - 0.1))); this.tell('seek', to);
    if (!this.feed || this.feed.has(to)) { clearTimeout(this.later); if (this.pending !== null && this.feed) { this.ticket++; } this.pending = null; this.video.currentTime = to; if (this.wanted && this.video.paused) this.video.play().catch(() => {}); this.tell('time', to); return; }
    this.pending = to; this.freeze(); this.tell('time', to); this.tell('waiting', true); clearTimeout(this.later); this.later = setTimeout(() => this.load(to), 140);
  }
  skip(d) { this.seek(this.time + d); }
  step(n) { this.pause(); const f = 1 / (this.media?.info.video?.fps || 25); this.seek(this.time + n * f + (n > 0 ? 0.001 : -0.001)); }
  rate(r) { this.speed = Math.round(Math.max(0.25, Math.min(4, r)) * 100) / 100; this.video.playbackRate = this.video.defaultPlaybackRate = this.speed; this.tell('state'); }
  setAudio(n) { if (n === this.audio) return; this.audio = n; this.force = null; this.load(this.time); this.tell('state'); }
  /** Later sound is delayed live. Earlier sound has to be re-cut by the engine. */
  setAudioDelay(s) { const before = this.audioDelay; this.audioDelay = s; this.sound.set({ delay: s }); if (before < 0 || s < 0) { clearTimeout(this.later); this.later = setTimeout(() => this.load(this.time), 350); } }
  setBurn(n) { if (n === this.burn) return; this.burn = n; this.force = null; this.load(this.time); }

  // The last picture stays on screen while the next one is being fetched.
  freeze() { const v = this.video; if (!this.hold.hidden || !v.videoWidth || v.readyState < 2) return; try { this.hold.width = v.videoWidth; this.hold.height = v.videoHeight; this.hold.getContext('2d').drawImage(v, 0, 0); this.hold.hidden = false; } catch { /* nothing to hold */ } }
  release() { if (this.pending === null) this.hold.hidden = true; }

  look(o) { Object.assign(this.picture, o); this.layout(); this.tell('picture'); }
  resetLook() { this.picture = { ...NEUTRAL }; this.layout(); this.tell('picture'); }
  layout() {
    const v = this.media?.info.video; const p = this.picture; const W = this.stage.clientWidth, H = this.stage.clientHeight; if (!v || !W || !H) return;
    const vw = this.video.videoWidth || v.width, vh = this.video.videoHeight || v.height; const shape = { '16:9': 16 / 9, '4:3': 4 / 3, '21:9': 21 / 9, '1:1': 1, fill: W / H }[p.aspect] ?? vw / vh; const turned = p.rotate % 180 !== 0;
    const b = p.bars ?? { x: 0, y: 0, w: 1, h: 1 }; const seen = (shape * b.w) / b.h; const rw = turned ? H : W, rh = turned ? W : H;
    let w = rw, h = rw / seen; if (h > rh) { h = rh; w = rh * seen; } const fullW = w / b.w, fullH = h / b.h; const f = this.frame.style;
    f.width = `${fullW}px`; f.height = `${fullH}px`; f.left = `${(W - fullW) / 2}px`; f.top = `${(H - fullH) / 2}px`; f.clipPath = p.bars ? `inset(${b.y * 100}% ${(1 - b.x - b.w) * 100}% ${(1 - b.y - b.h) * 100}% ${b.x * 100}%)` : '';
    const z = p.zoom / 100; f.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.rotate}deg) scale(${z * (p.flip ? -1 : 1)}, ${z}) translate(${(0.5 - b.x - b.w / 2) * fullW}px, ${(0.5 - b.y - b.h / 2) * fullH}px)`;
    this.shown = { w: turned ? h : w, h: turned ? w : h }; this.stage.style.setProperty('--pic-h', `${Math.min(H, this.shown.h * z)}px`); this.stage.style.setProperty('--pic-w', `${Math.min(W, this.shown.w * z)}px`); this.stage.style.setProperty('--pic-gap', `${Math.max(0, (H - this.shown.h * z) / 2)}px`);
    const fx = []; if (p.gamma !== 100 || p.sharpness) { tune(p); fx.push('url(#tune)'); } if (p.brightness !== 100) fx.push(`brightness(${p.brightness}%)`); if (p.contrast !== 100) fx.push(`contrast(${p.contrast}%)`); if (p.saturation !== 100) fx.push(`saturate(${p.saturation}%)`); if (p.hue) fx.push(`hue-rotate(${p.hue}deg)`);
    this.video.style.filter = this.hold.style.filter = fx.join(' ');
  }
}
// Colour choices carry over to the next film; framing does not.
const keepLook = ({ brightness, contrast, saturation, hue, gamma, sharpness }) => ({ brightness, contrast, saturation, hue, gamma, sharpness });
export const neutral = NEUTRAL;
function tune({ gamma, sharpness }) {
  let svg = document.getElementById('fx'); if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'fx'; svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.position = 'absolute'; document.body.append(svg); }
  const k = sharpness / 100; const NS = svg.namespaceURI; const f = document.createElementNS(NS, 'filter'); f.id = 'tune'; f.setAttribute('color-interpolation-filters', 'sRGB'); f.setAttribute('x', 0); f.setAttribute('y', 0); f.setAttribute('width', '100%'); f.setAttribute('height', '100%');
  if (k) { const c = document.createElementNS(NS, 'feConvolveMatrix'); c.setAttribute('order', 3); c.setAttribute('preserveAlpha', 'true'); c.setAttribute('edgeMode', 'duplicate'); c.setAttribute('kernelMatrix', `0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0`); f.append(c); }
  const t = document.createElementNS(NS, 'feComponentTransfer'); for (const ch of ['R', 'G', 'B']) { const fn = document.createElementNS(NS, `feFunc${ch}`); fn.setAttribute('type', 'gamma'); fn.setAttribute('exponent', 100 / gamma); t.append(fn); } f.append(t); svg.replaceChildren(f);
}
