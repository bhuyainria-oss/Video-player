import tls from 'node:tls';
import { EventEmitter } from 'node:events';

// Google Cast messages are one small protobuf with six fields, so it is written out by hand here.
const varint = (n) => { const b = []; while (n > 127) { b.push((n & 127) | 128); n >>>= 7; } b.push(n); return Buffer.from(b); };
const str = (field, s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([(field << 3) | 2]), varint(b.length), b]); };
export function encode({ source, dest, ns, payload }) {
  const body = Buffer.concat([Buffer.from([0x08, 0]), str(2, source), str(3, dest), str(4, ns), Buffer.from([0x28, 0]), str(6, payload)]);
  const head = Buffer.alloc(4); head.writeUInt32BE(body.length); return Buffer.concat([head, body]);
}
export function decode(buf) {
  const out = {}; let i = 0;
  const read = () => { let n = 0, shift = 0, b; do { b = buf[i++]; n += (b & 127) * 2 ** shift; shift += 7; } while (b & 128); return n; };
  while (i < buf.length) {
    const tag = read(); const field = tag >> 3;
    if ((tag & 7) === 0) read();
    else if ((tag & 7) === 2) { const len = read(); const v = buf.subarray(i, i + len); i += len; const k = { 2: 'source', 3: 'dest', 4: 'ns', 6: 'payload' }[field]; if (k) out[k] = v.toString('utf8'); }
    else break;
  }
  return out;
}
const NS = { conn: 'urn:x-cast:com.google.cast.tp.connection', beat: 'urn:x-cast:com.google.cast.tp.heartbeat', recv: 'urn:x-cast:com.google.cast.receiver', media: 'urn:x-cast:com.google.cast.media' };

export class ChromecastSession extends EventEmitter {
  constructor(device) { super(); this.device = device; this.seq = 1; this.waiting = new Map(); this.buf = Buffer.alloc(0); this.on('error', () => {}); }
  async connect() {
    // Chromecasts present a self-made certificate; there is no authority that could vouch for a device at home.
    this.sock = tls.connect({ host: this.device.host, port: this.device.port ?? 8009, rejectUnauthorized: false });
    this.sock.on('data', (d) => this.feed(d));
    this.sock.on('close', () => { clearInterval(this.beat); for (const w of this.waiting.values()) w.bad(new Error('The TV closed the connection.')); this.waiting.clear(); this.emit('gone'); });
    await new Promise((ok, bad) => { this.sock.once('secureConnect', ok); this.sock.once('error', bad); this.sock.setTimeout(8000, () => bad(new Error('The TV did not answer.'))); });
    this.sock.setTimeout(0); this.sock.on('error', () => {});
    this.send('receiver-0', NS.conn, { type: 'CONNECT' });
    this.beat = setInterval(() => this.send('receiver-0', NS.beat, { type: 'PING' }), 5000);
    const r = await this.ask('receiver-0', NS.recv, { type: 'LAUNCH', appId: 'CC1AD845' });
    const app = r.status?.applications?.find((a) => a.appId === 'CC1AD845');
    if (!app) throw new Error('The TV could not open its media player.');
    this.app = app.transportId; this.send(this.app, NS.conn, { type: 'CONNECT' });
  }
  feed(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 4) {
      const n = this.buf.readUInt32BE(0); if (n > 1 << 20) return this.sock.destroy();
      if (this.buf.length < 4 + n) return;
      const m = decode(this.buf.subarray(4, 4 + n)); this.buf = this.buf.subarray(4 + n);
      let p; try { p = JSON.parse(m.payload); } catch { continue; }
      if (p.type === 'PING') this.send(m.source, NS.beat, { type: 'PONG' });
      if (p.type === 'MEDIA_STATUS' && p.status?.[0]) this.media = { ...this.media, ...p.status[0], at: Date.now() };
      const w = this.waiting.get(p.requestId);
      // LAUNCH answers with a status update before the app is ready; keep waiting for the real one.
      if (w && !(w.type === 'LAUNCH' && !p.status?.applications?.some((a) => a.transportId) && p.type === 'RECEIVER_STATUS')) {
        this.waiting.delete(p.requestId);
        if (/ERROR|FAILED|INVALID|CANCELLED/.test(p.type)) w.bad(new Error(`The TV could not play this (${p.type.toLowerCase().replaceAll('_', ' ')}).`)); else w.ok(p);
      } else if (p.type === 'RECEIVER_STATUS') {
        for (const [id, x] of this.waiting) if (x.type === 'LAUNCH' && p.status?.applications?.some((a) => a.appId === 'CC1AD845')) { this.waiting.delete(id); x.ok(p); }
      }
    }
  }
  send(dest, ns, payload) { if (this.sock && !this.sock.destroyed) this.sock.write(encode({ source: 'sender-0', dest, ns, payload: JSON.stringify(payload) })); }
  ask(dest, ns, payload) {
    const requestId = this.seq++;
    return new Promise((ok, bad) => {
      const timer = setTimeout(() => { this.waiting.delete(requestId); bad(new Error('The TV did not answer.')); }, 15000);
      this.waiting.set(requestId, { type: payload.type, ok: (v) => { clearTimeout(timer); ok(v); }, bad: (e) => { clearTimeout(timer); bad(e); } });
      this.send(dest, ns, { ...payload, requestId });
    });
  }
  async load({ url, title, mime, subtitles, live, startAt = 0 }) {
    if (!this.app) await this.connect();
    const tracks = subtitles ? [{ trackId: 1, type: 'TEXT', subtype: 'SUBTITLES', trackContentId: subtitles, trackContentType: 'text/vtt', name: 'Subtitles', language: 'en' }] : [];
    await this.ask(this.app, NS.media, { type: 'LOAD', autoplay: true, currentTime: startAt, activeTrackIds: tracks.length ? [1] : [],
      media: { contentId: url, contentType: mime, streamType: live ? 'LIVE' : 'BUFFERED', metadata: { metadataType: 0, title }, tracks } });
  }
  control(type, more = {}) { return this.ask(this.app, NS.media, { type, mediaSessionId: this.media?.mediaSessionId, ...more }); }
  play() { return this.control('PLAY'); }
  pause() { return this.control('PAUSE'); }
  stop() { return this.control('STOP'); }
  seek(t) { return this.control('SEEK', { currentTime: t }); }
  volume(v) { return this.ask('receiver-0', NS.recv, { type: 'SET_VOLUME', volume: { level: v } }); }
  async status() {
    await this.ask(this.app, NS.media, { type: 'GET_STATUS' });
    return { time: this.media?.currentTime ?? 0, state: { PLAYING: 'playing', PAUSED: 'paused', BUFFERING: 'loading' }[this.media?.playerState] ?? 'stopped' };
  }
  async close() { await this.stop().catch(() => {}); this.sock?.end(); }
}
