import { utilityProcess } from 'electron';
import { createWriteStream } from 'node:fs';
import { mkdir, access, rm, rename, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, inputArgs } from './ffmpeg.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/';
export const MODELS = {
  tiny: { label: 'Fast', detail: 'Good for clear speech in common languages.', mb: 111, pack: 'sherpa-onnx-whisper-tiny', keep: ['tiny-encoder.int8.onnx', 'tiny-decoder.int8.onnx', 'tiny-tokens.txt'], sha256: 'c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1' },
  base: { label: 'Balanced', detail: 'Fewer mistakes than Fast.', mb: 197, pack: 'sherpa-onnx-whisper-base', keep: ['base-encoder.int8.onnx', 'base-decoder.int8.onnx', 'base-tokens.txt'], sha256: '911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de' },
  turbo: { label: 'Most accurate', detail: 'By far the best for difficult sound and less common languages. Uses about 2 GB of memory.', mb: 538, pack: 'sherpa-onnx-whisper-turbo', keep: ['turbo-encoder.int8.onnx', 'turbo-decoder.int8.onnx', 'turbo-tokens.txt'], sha256: 'b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22' },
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
  /** Listen from `from` and carry out the steps of a caption plan, staying up to two minutes ahead of the picture. */
  start({ source, info, audio = 0, from = 0, steps }) {
    this.stop(); const run = (this.run = { alive: true }); const a = info.audio[audio]; if (!a) throw new Error('This file has no sound to listen to.');
    this.now = from;
    const worker = utilityProcess.fork(path.join(here, 'captions-worker.cjs'), [], { serviceName: 'Vespereel captions', stdio: 'ignore' });
    const pcm = start(['-v', 'error', '-nostdin', ...(from > 0 ? ['-ss', String(from)] : []), ...inputArgs(source), '-map', `0:${a.index}`, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1']);
    pcm.stdout.pause(); run.stop = () => { run.alive = false; pcm.kill('SIGKILL'); worker.kill(); };
    let sent = 0; let credit = 0; const RATE = 32000; let rest = Buffer.alloc(0); let over = false;
    const pump = () => {
      if (!run.alive || credit <= 0 || from + sent / RATE > this.now + 120) return;
      const more = pcm.stdout.read(); const chunk = more && Buffer.concat([rest, more]);
      if (!chunk) return over ? (credit = 0, worker.postMessage({ end: true })) : undefined;
      const even = chunk.length & ~1; rest = Buffer.from(chunk.subarray(even)); sent += even; credit--;
      worker.postMessage({ pcm: new Uint8Array(chunk.subarray(0, even)) });
    };
    pcm.stdout.on('readable', pump); pcm.stdout.on('end', () => { over = true; pump(); }); run.pump = pump;
    worker.on('message', (m) => {
      if (!run.alive) return;
      if (m.credit) { credit += m.credit; pump(); }
      if (m.cue) this.notify('captions.cue', { ...m.cue, s: from + m.cue.s, e: from + m.cue.e });
      if (m.upTo !== undefined) this.notify('captions.state', { state: 'listening', upTo: from + m.upTo });
      if (m.ready) this.notify('captions.state', { state: 'listening', upTo: from });
      if (m.done) { this.notify('captions.state', { state: 'done' }); run.stop(); }
      if (m.error) { this.notify('captions.state', { state: 'failed', error: m.error }); run.stop(); }
    });
    worker.on('exit', () => { if (run.alive) { run.alive = false; pcm.kill('SIGKILL'); this.notify('captions.state', { state: 'failed', error: 'The caption engine stopped.' }); } });
    this.notify('captions.state', { state: 'starting' });
    worker.postMessage({ init: { vad: path.join(this.dir, 'silero_vad.onnx'), steps: steps.filter((x) => x.model).map((x) => ({ ...x, dir: this.folder(x.model) })) } });
  }
  at(t) { this.now = t; this.run?.pump?.(); }
  stop() { if (this.run?.alive) this.run.stop(); this.run = null; }
}
