import { h } from './dom.js';
import { on } from './state.js';
/** Runs each plugin in its own locked frame and passes messages between it and the player. */
export class PluginHost {
  constructor(player, subs, { say }) {
    Object.assign(this, { player, subs, say }); this.frames = new Map(); this.el = h('div.plugin-list');
    const tell = (n, f) => player.addEventListener(n, (e) => this.cast(n, f(e))); tell('time', () => player.time); tell('state', () => this.state()); tell('open', () => this.state()); tell('ended', () => null);
    let cue = null; player.addEventListener('time', () => { const t = subs.main; if (!t) return; const at = player.time - (t.delay ?? 0); const i = t.cues.findLastIndex((c) => c.s <= at); if (i !== cue) { cue = i; this.cast('line', i < 0 ? null : { ...t.cues[i], index: i }); } }); subs.addEventListener('change', () => { cue = null; this.cast('lines', null); });
    on('settings', (k) => { if (k === 'theme' || k === 'accent') this.cast('theme', this.theme()); }); this.reload();
  }
  state() { const m = this.player.media; return { open: !!m, playing: this.player.playing, time: this.player.time, duration: this.player.duration, speed: this.player.speed, title: m?.title ?? null, subtitle: m?.subtitle ?? null, film: m?.fp ?? null, loop: this.player.loop }; }
  theme() { const c = getComputedStyle(document.documentElement); return Object.fromEntries(['shade', 'deep', 'lift', 'line', 'text', 'soft', 'band', 'on-band'].map((k) => [k, c.getPropertyValue(`--${k}`).trim()])); }
  cast(name, data) { for (const f of this.frames.values()) if (f.port && (f.can.includes('read') || name === 'theme') && (!name.startsWith('line') || f.can.includes('text'))) f.port.postMessage({ on: name, data }); }
  async reload() {
    const list = (await vr.call('plugins.list').catch(() => [])).filter((p) => p.enabled);
    for (const [id, f] of this.frames) if (!list.some((p) => p.id === id && p.version === f.version)) { f.port?.close(); f.box.remove(); this.frames.delete(id); }
    for (const p of list) if (!this.frames.has(p.id)) this.mount(p); this.el.classList.toggle('none', !this.frames.size);
  }
  mount(p) {
    const frame = h('iframe', { title: p.name, sandbox: 'allow-scripts', src: `plugin://${p.id}/` }); const box = h('section.plugin', h('h3', p.name), frame); const f = { ...p, box, frame }; this.frames.set(p.id, f); this.el.append(box);
    frame.addEventListener('load', () => { f.port?.close(); const { port1, port2 } = new MessageChannel(); f.port = port1; port1.onmessage = async ({ data }) => { let r; try { r = { value: await this.answer(f, data.call, data.args ?? []) }; } catch (e) { r = { error: e.message }; } port1.postMessage({ re: data.n, ...r }); }; frame.contentWindow.postMessage({ hello: p.id, theme: this.theme(), state: f.can.includes('read') ? this.state() : null }, '*', [port2]); });
  }
  answer(f, call, a) {
    const need = (c) => { if (!f.can.includes(c)) throw new Error(`${f.name} is not allowed to do this.`); }; const p = this.player; const n = (x) => { if (!Number.isFinite(x)) throw new Error('A number is needed.'); return x; };
    switch (call) {
      case 'height': f.frame.style.height = `${Math.max(40, Math.min(900, n(a[0])))}px`; return; case 'load': return vr.call('plugins.data', f.id); case 'save': return vr.call('plugins.save', f.id, a[0] ?? {}); case 'export': return vr.call('plugins.export', String(a[0]), String(a[1]).slice(0, 5e6));
      case 'state': need('read'); return this.state(); case 'say': need('control'); return this.say(String(a[0]).slice(0, 200)); case 'play': need('control'); return p.play(); case 'pause': need('control'); return p.pause(); case 'seek': need('control'); return p.seek(n(a[0])); case 'speed': need('control'); return p.rate(n(a[0]));
      case 'loop': need('control'); p.loop = a[0] ? { a: n(a[0].a), b: n(a[0].b) } : null; p.tell('state'); return; case 'lines': need('text'); return this.subs.main ? this.subs.main.cues.map((c) => ({ s: c.s + (this.subs.main.delay ?? 0), e: c.e + (this.subs.main.delay ?? 0), t: c.t })) : [];
      default: throw new Error('Unknown request.');
    }
  }
}
