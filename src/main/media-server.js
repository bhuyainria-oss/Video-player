import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { start } from './ffmpeg.js';
import { ext } from './parse-name.js';

const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav' };

/**
 * Hands media to the player window, or to a TV while casting.
 * Addresses contain a random token, so other programs and websites cannot guess them.
 */
export class MediaServer {
  constructor({ host = '127.0.0.1', origin = null } = {}) {
    this.host = host; this.origin = origin;
    this.token = randomBytes(18).toString('base64url');
    this.files = new Map(); this.streams = new Map(); this.texts = new Map();
    this.server = http.createServer((req, res) => this.handle(req, res));
  }
  async listen() {
    if (this.port) return this;
    await new Promise((ok, bad) => { this.server.once('error', bad); this.server.listen(0, this.host, ok); });
    this.port = this.server.address().port;
    return this;
  }
  close() { this.server.close(); this.server.closeAllConnections?.(); this.port = null; }
  url(kind, id, host = this.host) { return `http://${host}:${this.port}/${this.token}/${kind}/${encodeURIComponent(id)}`; }

  handle(req, res) {
    const [, token, kind, rawId] = (req.url ?? '').split('?')[0].split('/');
    if (this.origin) { res.setHeader('Access-Control-Allow-Origin', this.origin); res.setHeader('Vary', 'Origin'); } else res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range'); res.setHeader('Cache-Control', 'no-store');
    if (token !== this.token) return void res.writeHead(404).end();
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end();
    const id = decodeURIComponent(rawId ?? '');
    if (kind === 'file' && this.files.has(id)) return this.sendFile(req, res, this.files.get(id));
    if (kind === 'stream' && this.streams.has(id)) return this.sendStream(req, res, id);
    if (kind === 'text' && this.texts.has(id)) return void res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8' }).end(this.texts.get(id));
    res.writeHead(404).end();
  }
  sendFile(req, res, file) {
    let size;
    try { size = statSync(file).size; } catch { return void res.writeHead(404).end(); }
    const head = { 'Content-Type': TYPES[ext(file)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes',
      'transferMode.dlna.org': 'Streaming', 'contentFeatures.dlna.org': 'DLNA.ORG_OP=01;DLNA.ORG_CI=0' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    let from = 0; let to = size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) { from = +m[1]; if (m[2]) to = Math.min(+m[2], size - 1); } else from = Math.max(0, size - +m[2]);
      if (from > to) return void res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      head['Content-Range'] = `bytes ${from}-${to}/${size}`;
    }
    res.writeHead(m ? 206 : 200, { ...head, 'Content-Length': Math.max(0, to - from + 1) });
    if (req.method === 'HEAD' || size === 0) return void res.end();
    const body = createReadStream(file, { start: from, end: to, highWaterMark: 1 << 18 });
    body.on('error', () => res.destroy()); res.on('close', () => body.destroy());
    body.pipe(res);
  }
  sendStream(req, res, id) {
    const job = this.streams.get(id);
    const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'none', 'transferMode.dlna.org': 'Streaming' };
    if (req.method === 'HEAD') return void res.writeHead(200, head).end();
    job.child?.kill('SIGKILL');
    const child = start(job.args);
    job.child = child; let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.stdout.once('data', (first) => { res.writeHead(200, head); res.write(first); child.stdout.pipe(res); });
    child.once('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
    child.once('close', (code) => {
      job.error = err;
      if (!res.headersSent) res.writeHead(code === 0 ? 204 : 500, { 'Content-Type': 'text/plain; charset=utf-8' }).end(code === 0 ? undefined : err);
      else if (code !== 0 && code !== null) res.destroy(); // let the player notice the break instead of treating it as the end
    });
    res.once('close', () => child.kill('SIGKILL'));
  }
  addFile(id, file) { this.files.set(id, path.resolve(file)); return id; }
  addStream(args) {
    const id = randomBytes(9).toString('base64url');
    this.streams.set(id, { args });
    if (this.streams.size > 12) { const old = this.streams.keys().next().value; this.streams.get(old).child?.kill('SIGKILL'); this.streams.delete(old); }
    return id;
  }
  dropStream(id) { this.streams.get(id)?.child?.kill('SIGKILL'); this.streams.delete(id); }
}
