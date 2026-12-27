import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { run, inputArgs, engineCaps } from './ffmpeg.js';

const SDR = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,';
async function pre(info) { return info?.video?.hdr && (await engineCaps()).tonemap ? SDR : ''; }

/** One frame as JPEG or PNG. exact also reaches frames between keyframes. */
export async function frameAt(source, info, t, { width = 320, exact = false, png = false, signal } = {}) {
  const scale = width ? `scale=${width}:-2` : 'null';
  return run(['-v', 'error', '-nostdin', ...(exact ? [] : ['-skip_frame', 'nokey', '-noaccurate_seek']), '-ss', Math.max(0, t).toFixed(3), ...inputArgs(source),
    '-map', `0:${info.video.index}`, '-frames:v', '1', '-vf', `${await pre(info)}${scale}`, ...(png ? ['-c:v', 'png'] : ['-c:v', 'mjpeg', '-q:v', width && width < 500 ? '5' : '2', '-pix_fmt', 'yuvj420p']), '-strict', '-1', '-f', 'image2pipe', 'pipe:1'], { timeout: 20000, signal });
}
export async function coverArt(source) {
  return run(['-v', 'error', ...inputArgs(source), '-map', '0:v:0', '-frames:v', '1', '-vf', "scale='min(600,iw)':-2", '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', '-f', 'image2pipe', 'pipe:1'], { timeout: 15000 });
}

const hex = (r, g, b) => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
/** The colour of one moment: an average that favours the colourful parts of the picture over grey ones. */
export function moodOf(rgb) {
  let R = 0, G = 0, B = 0, W = 0;
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    const max = Math.max(r, g, b), sat = max ? (max - Math.min(r, g, b)) / max : 0;
    const w = 0.12 + sat * (max / 255);
    R += r * w; G += g * w; B += b * w; W += w;
  }
  return W ? hex(R / W, G / W, B / W) : '#000000';
}
/** Colours of a film sampled from start to end. This is what the timeline is drawn with. */
export async function paletteOf(source, info, { samples = 80, signal } = {}) {
  const out = []; const filter = `${await pre(info)}scale=8:5:flags=area,format=rgb24`;
  for (let i = 0; i < samples; i++) {
    if (signal?.aborted) return null;
    const t = (info.duration * (i + 0.5)) / samples;
    const px = await run(['-v', 'error', '-nostdin', '-threads', '1', '-skip_frame', 'nokey', '-noaccurate_seek', '-ss', t.toFixed(2), ...inputArgs(source), '-map', `0:${info.video.index}`,
      '-frames:v', '1', '-vf', filter, '-f', 'rawvideo', 'pipe:1'], { timeout: 12000, signal }).catch(() => null);
    out.push(px?.length ? moodOf(px) : out.at(-1) ?? '#000000');
  }
  return out;
}
/** Find black bars. Returns null when there are none worth removing. */
export async function detectBars(source, info) {
  const { width: w, height: h } = info.video; const seen = [];
  for (const at of [0.15, 0.35, 0.55, 0.75]) {
    const child = await run(['-hide_banner', '-nostdin', '-v', 'info', '-ss', String(info.duration * at), ...inputArgs(source), '-map', `0:${info.video.index}`, '-frames:v', '12',
      '-vf', `${await pre(info)}cropdetect=limit=24:round=2:skip=0:reset=0,metadata=print:file=-`, '-an', '-f', 'null', '-'], { timeout: 15000, encoding: 'utf8' }).catch(() => '');
    const last = (k) => { const m = [...child.matchAll(new RegExp(`lavfi\\.cropdetect\\.${k}=(-?\\d+)`, 'g'))].at(-1); return m ? +m[1] : null; };
    const c = { x: last('x'), y: last('y'), w: last('w'), h: last('h') };
    if (c.w > w / 3 && c.h > h / 3) seen.push(c);
  }
  if (!seen.length) return null;
  const x = Math.min(...seen.map((c) => c.x)), y = Math.min(...seen.map((c) => c.y));
  const r = Math.max(...seen.map((c) => c.x + c.w)), b = Math.max(...seen.map((c) => c.y + c.h));
  return (r - x) / w > 0.98 && (b - y) / h > 0.98 ? null : { x: x / w, y: y / h, w: (r - x) / w, h: (b - y) / h };
}

/** Pictures and colours saved on disk, so nothing is worked out twice. */
export class ArtCache {
  constructor(dir) { this.dir = dir; }
  file(key) { return path.join(this.dir, key.replace(/[^\w.-]/g, '_')); }
  has(key) { return access(this.file(key)).then(() => true, () => false); }
  async put(key, data) { await mkdir(this.dir, { recursive: true }); await writeFile(this.file(key), data); return key; }
  get(key) { return readFile(this.file(key)); }
  async json(key, make) {
    try { return JSON.parse(await this.get(key)); } catch { /* not made yet */ }
    const v = await make(); if (v) await this.put(key, JSON.stringify(v)); return v;
  }
}
