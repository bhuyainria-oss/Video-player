import { utilityProcess } from 'electron';
import { createWriteStream } from 'node:fs';
import { mkdir, access, rm, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, inputArgs } from './ffmpeg.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/';
export const MODELS = {
  tiny: { label: 'Small and fast', detail: '111 MB download. Good for clear speech.', mb: 111, sha256: 'c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1' },
  base: { label: 'Balanced', detail: '197 MB download. Fewer mistakes, needs a newer computer.', mb: 197, sha256: '911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de' },
};
const VAD_SHA = '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6';
const exists = (p) => access(p).then(() => true, () => false);

/** Captions made on this computer from the sound. No audio ever leaves it. */
export class Captions {
  constructor(dir, notify) { this.dir = dir; this.notify = notify; this.now = 0; }
  folder(m) { return path.join(this.dir, `sherpa-onnx-whisper-${m}`); }
  async models() {
    return Promise.all(Object.entries(MODELS).map(async ([id, m]) => ({ id, label: m.label, detail: m.detail, ready: await exists(path.join(this.folder(id), `${id}-tokens.txt`)) && await exists(path.join(this.dir, 'silero_vad.onnx')) })));
  }
  async fetchFile(name, dest, sum, onProgress) {
    const r = await fetch(BASE + name); if (!r.ok) throw new Error(`The language model could not be downloaded (${r.status}).`);
    const total = +r.headers.get('content-length') || 0; let got = 0; const hash = createHash('sha256'); const tmp = `${dest}.part`; const out = createWriteStream(tmp);
    for await (const c of r.body) { hash.update(c); got += c.length; if (!out.write(c)) await new Promise((k) => out.once('drain', k)); onProgress?.(total ? got / total : 0); }
    await new Promise((k) => out.end(k));
    if (hash.digest('hex') !== sum) { await rm(tmp, { force: true }); throw new Error('The download was damaged. Try again.'); }
    await rename(tmp, dest);
  }
  async download(id) {
    const m = MODELS[id]; if (!m) throw new Error('Unknown model.');
    await mkdir(this.dir, { recursive: true });
    const vad = path.join(this.dir, 'silero_vad.onnx'); if (!(await exists(vad))) await this.fetchFile('silero_vad.onnx', vad, VAD_SHA);
    const tar = path.join(this.dir, `${id}.tar.bz2`); let last = 0;
    await this.fetchFile(`sherpa-onnx-whisper-${id}.tar.bz2`, tar, m.sha256, (p) => { if (p - last > 0.01 || p === 1) { last = p; this.notify('captions.download', { id, progress: p }); } });
    // Windows 10 and macOS both include a tar that can open this.
    const bin = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await new Promise((ok, bad) => { const c = spawn(bin, ['-xjf', tar, '-C', this.dir], { windowsHide: true }); c.once('error', bad); c.once('close', (code) => (code === 0 ? ok() : bad(new Error('The language model could not be unpacked.')))); });
    await rm(tar, { force: true });
    for (const f of [`${id}-encoder.onnx`, `${id}-decoder.onnx`]) await rm(path.join(this.folder(id), f), { force: true }); // only the compact versions are used
    this.notify('captions.download', { id, progress: 1, done: true });
  }
  /** Listen from `from`, staying up to two minutes ahead of the picture. */
  start({ source, info, audio = 0, from = 0, model = 'tiny', translate = false, language = '' }) {
    this.stop(); const run = (this.run = { alive: true }); const a = info.audio[audio]; if (!a) throw new Error('This file has no sound to listen to.');
    this.now = from;
    const worker = utilityProcess.fork(path.join(here, 'captions-worker.cjs'), [], { serviceName: 'Vespereel captions', stdio: 'ignore' });
    const pcm = start(['-v', 'error', '-nostdin', ...(from > 0 ? ['-ss', String(from)] : []), ...inputArgs(source), '-map', `0:${a.index}`, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1']);
    pcm.stdout.pause(); run.stop = () => { run.alive = false; pcm.kill('SIGKILL'); worker.kill(); };
    let sent = 0; let credit = 0; const RATE = 32000; let rest = Buffer.alloc(0); let over = false;
    const pump = () => {
      if (!run.alive || credit <= 0 || from + sent / RATE > this.now + 120) return;
      const chunk = rest.length ? rest : pcm.stdout.read(); rest = Buffer.alloc(0);
      if (!chunk) return over ? (credit = 0, worker.postMessage({ end: true })) : undefined;
      const even = chunk.length & ~1; rest = Buffer.from(chunk.subarray(even)); sent += even; credit--;
      worker.postMessage({ pcm: new Uint8Array(chunk.subarray(0, even)) });
    };
    pcm.stdout.on('readable', pump); pcm.stdout.on('end', () => { over = true; pump(); }); run.pump = pump;
    worker.on('message', (m) => {
      if (!run.alive) return;
      if (m.credit) { credit += m.credit; pump(); }
      if (m.cue) this.notify('captions.cue', { s: from + m.cue.s, e: from + m.cue.e, t: m.cue.t, lang: m.cue.lang });
      if (m.upTo !== undefined) this.notify('captions.state', { state: 'listening', upTo: from + m.upTo });
      if (m.ready) this.notify('captions.state', { state: 'listening', upTo: from });
      if (m.done) { this.notify('captions.state', { state: 'done' }); run.stop(); }
      if (m.error) { this.notify('captions.state', { state: 'failed', error: m.error }); run.stop(); }
    });
    worker.on('exit', () => { if (run.alive) { run.alive = false; pcm.kill('SIGKILL'); this.notify('captions.state', { state: 'failed', error: 'The caption engine stopped.' }); } });
    this.notify('captions.state', { state: 'starting' });
    worker.postMessage({ init: { dir: this.folder(model), name: model, vad: path.join(this.dir, 'silero_vad.onnx'), translate, language } });
  }
  at(t) { this.now = t; this.run?.pump?.(); }
  stop() { if (this.run?.alive) this.run.stop(); this.run = null; }
}
