// Everything that happens to sound after decoding: volume above 100%, equaliser, night mode, delay, balance, output.
export const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const PRESETS = { Flat: Array(10).fill(0), Voices: [-4, -3, -2, 0, 2, 4, 4, 2, 0, -1], Cinema: [4, 4, 2, 0, -1, 0, 1, 2, 3, 3], Bass: [7, 6, 4, 2, 0, 0, 0, 0, 0, 0], Treble: [0, 0, 0, 0, 0, 1, 2, 4, 6, 6], Headphones: [3, 4, 2, -1, -2, -1, 1, 3, 4, 3] };
export class Sound {
  constructor(video) { this.video = video; this.gains = [...PRESETS.Flat]; this.level = 1; this.muted = false; this.night = false; this.delay = 0; this.balance = 0; this.mono = false; }
  /** Created on first play, because browsers only allow sound after the person has done something. */
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'playback' })); const src = c.createMediaElementSource(this.video);
    this.d = c.createDelay(6); this.eq = BANDS.map((f, i) => { const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.1; return b; });
    this.mix = c.createGain(); this.mix.channelInterpretation = 'speakers'; this.pan = c.createStereoPanner(); this.press = c.createDynamicsCompressor(); this.make = c.createGain(); this.out = c.createGain(); this.meter = c.createAnalyser(); this.meter.fftSize = 128; this.meter.smoothingTimeConstant = 0.82;
    [src, this.d, ...this.eq, this.mix, this.pan, this.press, this.make, this.out, this.meter, c.destination].reduce((a, b) => (a.connect(b), b)); this.apply(); if (this.sink) c.setSinkId?.(this.sink).catch(() => {});
  }
  apply() {
    if (!this.ctx) return; const t = this.ctx.currentTime; const to = (p, v) => p.setTargetAtTime(v, t, 0.015);
    this.eq.forEach((b, i) => to(b.gain, this.gains[i])); to(this.out.gain, this.muted ? 0 : this.level ** 1.6); this.d.delayTime.value = Math.max(0, this.delay); to(this.pan.pan, this.balance);
    this.mix.channelCount = this.mono ? 1 : 2; this.mix.channelCountMode = this.mono ? 'explicit' : 'max';
    // Night mode pulls loud moments down and lifts quiet speech.
    Object.entries(this.night ? { threshold: -38, knee: 18, ratio: 8, attack: 0.004, release: 0.28 } : { threshold: 0, knee: 0, ratio: 1, attack: 0.003, release: 0.25 }).forEach(([k, v]) => to(this.press[k], v)); to(this.make.gain, this.night ? 1.7 : 1);
  }
  set(o) { Object.assign(this, o); this.apply(); }
  async output(id) { this.sink = id; await this.ctx?.setSinkId?.(id); }
}
