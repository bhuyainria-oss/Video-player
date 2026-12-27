import { randomUUID } from 'node:crypto';
import { access, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { start, inputArgs, engineCaps } from './ffmpeg.js';
import { frameAt } from './frames.js';
import { videoFilters, encoderArgs } from './plan.js';

const free = async (dir, stem, ext) => {
  const safe = stem.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Vespereel';
  await mkdir(dir, { recursive: true });
  for (let i = 1; ; i++) { const p = path.join(dir, `${safe}${i > 1 ? ` (${i})` : ''}.${ext}`); if (await access(p).then(() => false, () => true)) return p; }
};
export const FORMATS = {
  mp4: { label: 'MP4, plays everywhere (H.264)', ext: 'mp4', video: true },
  hevc: { label: 'MP4, smaller file (H.265)', ext: 'mp4', video: true },
  copy: { label: 'MKV, original quality without converting', ext: 'mkv', video: true },
  mp3: { label: 'MP3, sound only', ext: 'mp3' },
  flac: { label: 'FLAC, lossless sound only', ext: 'flac' },
  gif: { label: 'GIF, short and silent', ext: 'gif', video: true, max: 30 },
};
export class Tools {
  constructor(notify) { this.notify = notify; this.jobs = new Map(); }

  async screenshot(media, t, dir, png = true) {
    const file = await free(dir, `${media.title} ${stampName(t)}`, png ? 'png' : 'jpg');
    await writeFile(file, await frameAt(media.source, media.info, t, { width: 0, exact: true, png })); return file;
  }
  /** Convert a whole film or a part of it. Progress is reported while it runs. */
  async convert(media, { format = 'mp4', from = 0, to = null, audio = 0, dir }) {
    const f = FORMATS[format]; const { info, source, title } = media; const caps = await engineCaps();
    if (f.video && !info.video) throw new Error('This file has no picture to convert.');
    if (!f.video && !info.audio.length) throw new Error('This file has no sound to convert.');
    const end = to ?? info.duration; let length = end - from;
    if (!(length > 0)) throw new Error('Choose an end point after the start point.');
    if (f.max && length > f.max) length = f.max;
    const part = from > 0 || to != null;
    const out = await free(dir, part ? `${title} ${stampName(from)}` : `${title} converted`, f.ext);
    const args = ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...(from > 0 ? ['-ss', String(from)] : []), ...inputArgs(source), '-t', String(length)];
    const a = info.audio[audio];
    if (format === 'copy') args.push('-map', '0:v:0?', '-map', '0:a?', '-map', '0:s?', '-c', 'copy');
    else if (format === 'gif') args.push('-map', `0:${info.video.index}`, '-vf', `${info.video.hdr ? '' : ''}fps=12,scale='min(560,iw)':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0');
    else if (f.video) {
      args.push('-map', `0:${info.video.index}`, '-vf', videoFilters(info, {}, caps));
      args.push(...(format === 'hevc' ? ['-c:v', 'libx265', '-preset', 'medium', '-crf', '23', '-tag:v', 'hvc1', '-x265-params', 'log-level=error'] : caps.encoder === 'libx264' ? ['-c:v', 'libx264', '-preset', 'medium', '-crf', '19'] : encoderArgs(caps.encoder, info.video.height)));
      if (a) args.push('-map', `0:${a.index}`, '-c:a', 'aac', '-b:a', '224k', '-ac', String(Math.min(a.channels, 6)));
      args.push('-movflags', '+faststart');
    } else args.push('-map', `0:${a.index}`, ...(format === 'mp3' ? ['-c:a', 'libmp3lame', '-q:a', '2'] : ['-c:a', 'flac']));
    args.push(out);
    return this.job({ label: `${path.basename(out)}`, args, length, out });
  }
  job({ label, args, length, out }) {
    const id = randomUUID(); const child = start(args); let err = '';
    const j = { id, label, progress: 0, state: 'running', out }; this.jobs.set(id, j); j.cancel = () => { j.state = 'cancelled'; child.kill('SIGKILL'); };
    const tell = () => this.notify('job', { id, label, progress: j.progress, state: j.state, out, error: j.error });
    child.stdout.on('data', (d) => { const us = [...String(d).matchAll(/out_time_us=(\d+)/g)].at(-1); if (us) { j.progress = Math.min(1, +us[1] / 1e6 / length); tell(); } });
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.once('close', async (code) => {
      if (code === 0) { j.state = 'done'; j.progress = 1; } else { if (j.state !== 'cancelled') { j.state = 'failed'; j.error = err.trim().split('\n').at(-1); } await rm(out, { force: true }); }
      tell(); this.jobs.delete(id);
    });
    tell(); return { id, out };
  }
  cancel(id) { this.jobs.get(id)?.cancel(); }
  /** A page of evenly spaced frames. */
  async contactSheet(media, dir, { cols = 4, rows = 5 } = {}) {
    const { info, source, title } = media; const n = cols * rows; const out = await free(dir, `${title} contact sheet`, 'jpg');
    const args = ['-v', 'error', '-nostdin', '-y']; const labels = [];
    for (let i = 0; i < n; i++) { args.push('-ss', (info.duration * (i + 0.5) / n).toFixed(2), ...inputArgs(source)); labels.push(`[${i}:${info.video.index}]select='eq(n,0)',scale=480:270:force_original_aspect_ratio=decrease,pad=488:278:(ow-iw)/2:(oh-ih)/2:color=0x222a38,setsar=1[t${i}]`); }
    const layout = Array.from({ length: n }, (_, i) => `${(i % cols) * 488}_${Math.floor(i / cols) * 278}`).join('|');
    args.push('-filter_complex', `${labels.join(';')};${Array.from({ length: n }, (_, i) => `[t${i}]`).join('')}xstack=inputs=${n}:layout=${layout}[o]`, '-map', '[o]', '-frames:v', '1', '-q:v', '3', out);
    await new Promise((ok, bad) => { const c = start(args); let e = ''; c.stderr.on('data', (d) => { e += d; }); c.once('close', (code) => (code === 0 ? ok() : bad(new Error(e.trim().split('\n').at(-1) || 'The contact sheet could not be made.')))); });
    return out;
  }
  async saveRecording(bytes, dir) {
    const raw = await free(dir, `Screen recording ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}`, 'webm');
    await writeFile(raw, Buffer.from(bytes)); return raw;
  }
}
const stampName = (t) => { const s = Math.floor(t); const p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(s / 3600))}.${p(Math.floor(s / 60) % 60)}.${p(s % 60)}`; };
