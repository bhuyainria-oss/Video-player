import { utilityProcess } from 'electron';
import { createWriteStream } from 'node:fs';
import { mkdir, access, rm, rename, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, inputArgs, isUrl } from './ffmpeg.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/';
export const MODELS = {
  tiny: { label: 'Fast', detail: 'Good for clear speech in common languages.', mb: 111, pack: 'sherpa-onnx-whisper-tiny', keep: ['tiny-encoder.int8.onnx', 'tiny-decoder.int8.onnx', 'tiny-tokens.txt'], sha256: 'c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1' },
  base: { label: 'Balanced', detail: 'Fewer mistakes than Fast.', mb: 197, pack: 'sherpa-onnx-whisper-base', keep: ['base-encoder.int8.onnx', 'base-decoder.int8.onnx', 'base-tokens.txt'], sha256: '911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de' },
  turbo: { label: 'Most accurate', detail: 'By far the best for difficult sound and less common languages. Uses about 2 GB of memory.', mb: 538, pack: 'sherpa-onnx-whisper-turbo', keep: ['turbo-encoder.int8.onnx', 'turbo-decoder.int8.onnx', 'turbo-tokens.txt'], sha256: 'b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22' },
  east: { label: 'Japanese, Korean and Chinese', detail: 'Made for these languages: far fewer mistakes, and faster.', mb: 163, pack: 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17', keep: ['model.int8.onnx', 'tokens.txt', 'LICENSE', 'README.md'], sha256: '7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e' },
  translate: { label: 'Translator', detail: 'Goes between 33 languages in any direction.', mb: 403, tag: 'mt-models', pack: 'sherpa-onnx-voxnexus-mt-0.6b-int4', keep: ['encoder.onnx', 'decoder.onnx', 'shared_weights.data', 'tokenizer.json', 'tokenizer_config.json', 'LICENSE', 'NOTICE', 'GEMMA_TERMS'], sha256: '61e4beb2d6ab530a2eccbf47c247e3a1f8a199c58eaf7e9b8367cf6ffbec513c' },
};
const VAD_SHA = '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6';
const exists = (p) => access(p).then(() => true, () => false);

/** Captions made on this computer from the sound. No audio ever leaves it. */
export class Captions {
  constructor(dir, notify) { this.dir = dir; this.notify = notify; this.now = 0; }
  folder(m) { return path.join(this.dir, MODELS[m].pack); }
  async has(m) { return (await Promise.all([...(MODELS[m].tag ? [] : [path.join(this.dir, 'silero_vad.onnx')]), ...MODELS[m].keep.map((f) => path.join(this.folder(m), f))].map(exists))).every(Boolean); }
  async models() { return Promise.all(Object.entries(MODELS).map(async ([id, m]) => ({ id, label: m.label, detail: m.detail, mb: m.mb, ready: await this.has(id) }))); }
  async remove(id) { await rm(this.folder(id), { recursive: true, force: true }); }
  async fetchFile(name, dest, sum, onProgress, tag = 'asr-models') {
    const r = await fetch(`${BASE}${tag}/${name}`); if (!r.ok) throw new Error(`The language model could not be downloaded (${r.status}).`);
    const total = +r.headers.get('content-length') || 0; let got = 0; const hash = createHash('sha256'); const tmp = `${dest}.part`; const out = createWriteStream(tmp);
    for await (const c of r.body) { hash.update(c); got += c.length; if (!out.write(c)) await new Promise((k) => out.once('drain', k)); onProgress?.(total ? got / total : 0); }
    await new Promise((k) => out.end(k));
    if (hash.digest('hex') !== sum) { await rm(tmp, { force: true }); throw new Error('The download was damaged. Try again.'); }
    await rename(tmp, dest);
  }
  async download(id) {
    const m = MODELS[id]; if (!m) throw new Error('Unknown model.');
    await mkdir(this.dir, { recursive: true });
    const vad = path.join(this.dir, 'silero_vad.onnx'); if (!m.tag && !(await exists(vad))) await this.fetchFile('silero_vad.onnx', vad, VAD_SHA);
    const tar = path.join(this.dir, `${id}.tar.bz2`); let last = 0;
    await this.fetchFile(`${m.pack}.tar.bz2`, tar, m.sha256, (p) => { if (p - last > 0.01 || p === 1) { last = p; this.notify('captions.download', { id, progress: p }); } }, m.tag);
    // Windows 10 and macOS both include a tar that can open this.
    const bin = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await new Promise((ok, bad) => { const c = spawn(bin, ['-xjf', tar, '-C', this.dir], { windowsHide: true }); c.once('error', bad); c.once('close', (code) => (code === 0 ? ok() : bad(new Error('The language model could not be unpacked.')))); });
    await rm(tar, { force: true });
    for (const f of await readdir(this.folder(id))) if (!m.keep.includes(f)) await rm(path.join(this.folder(id), f), { recursive: true, force: true }); // only the compact versions are used
    this.notify('captions.download', { id, progress: 1, done: true });
  }
  /**
   * Listen from `from` and carry out the steps of a caption plan, staying ahead of the picture.
   * Websites drop connections, refuse them for a while or let addresses expire. None of that may end the
   * subtitles, so listening picks up at the same second again. `renew` asks for a fresh address.
   */
  start({ source, info, audio = 0, from = 0, steps, renew = null, ahead = 120, round = 0 }) {
    this.stop(); const tell = (n, d) => this.notify(n, { ...d, round }); const run = (this.run = { alive: true }); const a = info.audio[audio]; if (!a) throw new Error('This file has no sound to listen to.');
    this.now = from; this.hold = false; const RATE = 32000; const web = isUrl(typeof source === 'string' ? source : source.path); const total = info.duration || Infinity;
    const worker = utilityProcess.fork(path.join(here, 'captions-worker.cjs'), [], { serviceName: 'Vespereel captions', stdio: 'ignore' });
    let sent = 0; let credit = 0; let rest = Buffer.alloc(0); let over = false; let pcm = null; let tries = 0; let fresh = 0; let last = Date.now(); let ended = false;
    const place = () => from + sent / RATE; const wanted = () => credit > 0 && !this.hold && place() <= this.now + ahead;
    const finish = () => { if (!ended) { ended = true; worker.postMessage({ end: true }); } };
    const open = () => {
      const at = place(); rest = Buffer.alloc(0); fresh = 0; last = Date.now(); let note = '';
      const p = (pcm = start(['-v', 'error', '-nostdin', ...(at > 0 && (total < Infinity || !web) ? ['-ss', at.toFixed(3)] : []), ...inputArgs(source), '-map', `0:${a.index}`, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1']));
      p.stderr.on('data', (d) => { note = (note + d).slice(-600); }); p.stdout.on('readable', () => p === pcm && pump()); p.stdout.pause?.();
      p.once('error', (e) => { note = e.message; }); let closed = false; let drained = false; let code = null;
      const both = () => { if (closed && drained && p === pcm && run.alive) after(code, note); };
      p.stdout.once('end', () => { drained = true; both(); }); p.once('close', (c) => { closed = true; code = c; if (p.stdout.readableEnded || p.stdout.destroyed) drained = true; both(); });
    };
    /** The sound stopped coming. Is this the end of the film, or did the connection break? */
    const after = async (code, note) => {
      const short = total < Infinity ? place() < total - 4 : web; if (!web || !short || (code === 0 && tries > 0 && !fresh)) return finish();
      if (fresh > RATE * 5) tries = 0; tries++; if (tries > 9) { tell('captions.state', { state: 'failed', error: 'The website stopped sending the sound. Wait a moment, then start again.' }); return run.stop(); }
      if (tries > 1) tell('captions.state', { state: 'waiting' }); await new Promise((k) => setTimeout(k, Math.min(12000, 400 * 2 ** tries))); if (!run.alive) return;
      if (renew && (tries === 3 || tries === 6 || /40[134]|410|forbidden/i.test(note))) { const s = await renew().catch(() => null); if (!run.alive) return; if (s) source = s; } open();
    };
    const pump = () => {
      if (!run.alive || !wanted()) return; const more = pcm.stdout.read(); if (!more) return; last = Date.now();
      const chunk = rest.length ? Buffer.concat([rest, more]) : more; const even = chunk.length & ~1; rest = Buffer.from(chunk.subarray(even)); sent += even; fresh += even; credit--;
      worker.postMessage({ pcm: new Uint8Array(chunk.subarray(0, even)) });
    };
    // Some servers neither send nor close. After half a minute of silence the connection is made again.
    const watch = setInterval(() => { if (!wanted() || ended) last = Date.now(); else if (web && Date.now() - last > 30000) { last = Date.now(); pcm.kill('SIGKILL'); } pump(); }, 1000);
    run.pump = pump; run.stop = () => { run.alive = false; clearInterval(watch); pcm.kill('SIGKILL'); worker.kill(); }; open();
    worker.on('message', (m) => {
      if (!run.alive) return;
      if (m.credit) { credit += m.credit; pump(); }
      if (m.cue) tell('captions.cue', { ...m.cue, s: from + m.cue.s, e: from + m.cue.e });
      if (m.upTo !== undefined) tell('captions.state', { state: 'listening', upTo: from + m.upTo });
      if (m.language) tell('captions.state', { state: 'listening', language: m.language });
      if (m.ready) tell('captions.state', { state: 'listening', upTo: from });
      if (m.done) { tell('captions.state', { state: 'done' }); run.stop(); }
      if (m.error) { tell('captions.state', { state: 'failed', error: m.error }); run.stop(); }
    });
    worker.on('exit', () => { if (run.alive) { run.stop(); tell('captions.state', { state: 'failed', error: 'The listening engine stopped. There may not be enough free memory.' }); } });
    tell('captions.state', { state: 'starting' });
    worker.postMessage({ init: { vad: path.join(this.dir, 'silero_vad.onnx'), steps: steps.filter((x) => x.model).map((x) => ({ ...x, dir: this.folder(x.model) })) } });
  }
  /** Pause listening while the translator catches up. */
  wait(on) { this.hold = !!on; if (!on) this.run?.pump?.(); }
  at(t) { this.now = t; this.run?.pump?.(); }
  stop() { if (this.run?.alive) this.run.stop(); this.run = null; }
}
