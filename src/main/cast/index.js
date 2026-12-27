import os from 'node:os';
import dgram from 'node:dgram';
import { randomUUID } from 'node:crypto';
import { Bonjour } from 'bonjour-service';
import { MediaServer } from '../media-server.js';
import { discover, DlnaSession } from './dlna.js';
import { ChromecastSession } from './chromecast.js';
import { decide, streamArgs } from '../plan.js';
import { engineCaps, inputArgs } from '../ffmpeg.js';
import { toVtt } from '../subtitle-parse.js';

/** The address this computer has on the network the TV is on. */
const addressTowards = (host) => new Promise((ok) => {
  const s = dgram.createSocket('udp4');
  const fallback = () => { try { s.close(); } catch { /* closed */ } ok(Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address ?? '127.0.0.1'); };
  s.once('error', fallback); s.connect(9, host, () => { const { address } = s.address(); s.close(); ok(address); });
});

export class Caster {
  constructor(notify) { this.notify = notify; this.devices = new Map(); }
  async scan() {
    const add = (d) => { this.devices.set(d.id, d); this.notify('cast.devices', this.list()); };
    const bonjour = new Bonjour();
    const browser = bonjour.find({ type: 'googlecast' }, (s) => {
      const host = s.addresses?.find((a) => a.includes('.')); if (host) add({ id: s.txt?.id ?? s.fqdn, name: s.txt?.fn ?? s.name, model: s.txt?.md ?? '', kind: 'chromecast', host, port: s.port });
    });
    await discover(add).catch(() => {});
    browser.stop(); bonjour.destroy(); return this.list();
  }
  list() { return [...this.devices.values()].map(({ id, name, model, kind }) => ({ id, name, model, kind })); }

  async start(deviceId, media, { time = 0, audio = 0, cues = null, cuesFile = null } = {}) {
    const device = this.devices.get(deviceId); if (!device) throw new Error('That TV is no longer on the network.');
    await this.stop();
    this.server = await new MediaServer({ host: '0.0.0.0' }).listen();
    this.host = await addressTowards(device.host ?? new URL(device.av).hostname);
    this.session = device.kind === 'chromecast' ? new ChromecastSession(device) : new DlnaSession(device);
    this.session.on?.('gone', () => this.ended());
    this.media = media; this.device = device; this.audio = audio; this.cues = cues; this.cuesFile = cuesFile;
    try { await this.load(time); } catch (err) { await this.stop(); throw err; }
    clearInterval(this.poll); let misses = 0;
    this.poll = setInterval(async () => {
      try { const s = await this.session.status(); misses = 0; this.notify('cast.status', { ...s, time: s.time + this.offset }); } catch { if (++misses > 5) this.ended(); }
    }, 1000);
    return { device: { id: device.id, name: device.name, kind: device.kind }, converting: this.mode !== 'direct' };
  }
  async load(t) {
    const { source, info, title } = this.media; const caps = await engineCaps();
    const chromecast = this.device.kind === 'chromecast';
    // TVs differ a lot, so everything except plain H.264 with AAC or MP3 is converted into exactly that.
    const v = info.video, a = info.audio[this.audio];
    const plainFile = typeof source === 'string' && /mp4|mov/.test(info.format) && this.audio === 0 && !this.cuesFile;
    const opts = { audio: this.audio, remote: true, zeroBased: true, stereo: true, burnFile: !chromecast && this.cuesFile ? this.cuesFile : undefined, maxHeight: 1080 };
    let plan = decide(info, opts, { hevc: false, av1: false });
    if (v && (v.codec !== 'h264' || opts.burnFile)) plan = { mode: 'transcode' };
    if (plainFile && (!v || (v.codec === 'h264' && plan.mode === 'remux')) && (!a || ['aac', 'mp3'].includes(a.codec))) plan = { mode: 'direct' };
    this.mode = plan.mode; const id = randomUUID(); let url; let offset = 0;
    if (plan.mode === 'direct') { this.server.addFile(id, source); url = this.server.url('file', id, this.host); }
    else { url = this.server.url('stream', this.server.addStream(streamArgs({ source, info, plan, start: t, opts, caps, inputFor: inputArgs })), this.host); offset = t; }
    let subtitles = null;
    if (chromecast && this.cues) { this.server.texts.set('subs', toVtt(this.cues, -offset)); subtitles = this.server.url('text', 'subs', this.host); }
    this.offset = offset;
    await this.session.load({ url, title, mime: v ? 'video/mp4' : 'audio/mp4', seekable: plan.mode === 'direct', subtitles, startAt: plan.mode === 'direct' ? t : 0 });
    if (plan.mode === 'direct' && t > 5 && !chromecast) setTimeout(() => this.session?.seek(t).catch(() => {}), 1500);
  }
  async control(what, value) {
    if (!this.session) return;
    if (what === 'seek') return this.mode === 'direct' ? this.session.seek(value) : this.load(value);
    if (['play', 'pause', 'volume'].includes(what)) return this.session[what](value);
  }
  ended() { if (this.session) { this.stop(); this.notify('cast.ended', null); } }
  async stop() {
    clearInterval(this.poll); const s = this.session; this.session = null;
    await s?.close().catch(() => {}); this.server?.close(); this.server = null;
  }
}
