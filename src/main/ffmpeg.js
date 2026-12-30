import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const exe = process.platform === 'win32' ? '.exe' : '';

function locate(tool) {
  const env = process.env[`VESPEREEL_${tool.toUpperCase()}`];
  if (env) return env;
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'engine', tool + exe),
    path.join(here, '../../vendor', `${process.platform}-${process.arch}`, tool + exe),
  ].filter(Boolean);
  return candidates.find(existsSync) ?? tool;
}
export const FFMPEG = locate('ffmpeg');
export const FFPROBE = locate('ffprobe');

const children = new Set();
/** Start the engine and remember it, so quitting the app never leaves one running. */
export function start(args, { bin = FFMPEG, stdio = ['ignore', 'pipe', 'pipe'], cwd } = {}) {
  const child = spawn(bin, args, { stdio, cwd, windowsHide: true });
  children.add(child);
  child.once('close', () => children.delete(child));
  child.once('error', () => children.delete(child));
  return child;
}
export function killAll() { for (const c of children) c.kill('SIGKILL'); }

/** Run to completion and return stdout. */
export function run(args, { bin = FFMPEG, timeout = 60000, signal, encoding = 'buffer' } = {}) {
  return new Promise((resolve, reject) => {
    const child = start(args, { bin });
    const out = []; let err = '';
    const stop = () => child.kill('SIGKILL');
    const timer = timeout ? setTimeout(stop, timeout) : null;
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(timer); signal?.removeEventListener('abort', stop);
      const buf = Buffer.concat(out);
      if (code === 0) resolve(encoding === 'buffer' ? buf : buf.toString('utf8'));
      else reject(Object.assign(new Error(err.trim().split('\n').slice(-3).join('\n') || `engine stopped (${code})`), { code, stderr: err }));
    });
  });
}

export const isUrl = (p) => /^[a-z][a-z0-9+.-]+:\/\//i.test(p);
/** Options that must come before -i for a given source. */
export function inputArgs(source) {
  const p = typeof source === 'string' ? source : source.path;
  if (!isUrl(p)) return ['-i', p.startsWith('-') ? `./${p}` : p];
  const args = [];
  // Remote playlists must not be able to read files on this computer.
  args.push('-protocol_whitelist', 'http,https,tcp,tls,crypto,httpproxy,rtmp,rtmps,rtmpt,rtp,srtp,udp,rtsp,srt,ftp');
  if (/^https?:/i.test(p)) {
    args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-reconnect_on_network_error', '1', '-reconnect_on_http_error', '429,500,502,503,504');
    if (!/\.m3u8/i.test(p)) args.push('-fflags', '+discardcorrupt'); // when a connection breaks, the last frame is only half there
    const headers = Object.entries(source.headers ?? {}).filter(([k, v]) => !/[\r\n]/.test(k + v));
    if (headers.length) args.push('-headers', headers.map(([k, v]) => `${k}: ${v}\r\n`).join(''));
  }
  if (/^rtsp:/i.test(p)) args.push('-rtsp_transport', 'tcp');
  return [...args, '-i', p];
}

const num = (x) => (Number.isFinite(+x) ? +x : null);
const rate = (r) => { const [a, b] = String(r ?? '').split('/').map(Number); return a && b ? a / b : null; };
const IMAGE_SUBS = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']);

/** Turn ffprobe's report into the shape the rest of the app uses. */
export function shapeProbe(raw) {
  const streams = raw.streams ?? [];
  const tag = (s, k) => s.tags?.[k] ?? s.tags?.[k.toUpperCase()] ?? null;
  const ofType = (t) => streams.filter((s) => s.codec_type === t);
  const picture = (s) => s.disposition?.attached_pic === 1;
  const v = ofType('video').find((s) => !picture(s));
  const colour = v?.color_transfer;
  const dovi = v?.side_data_list?.find((d) => /DOVI/i.test(d.side_data_type));
  return {
    format: raw.format?.format_name ?? '',
    duration: num(raw.format?.duration) ?? 0,
    size: num(raw.format?.size) ?? 0,
    bitrate: num(raw.format?.bit_rate),
    title: raw.format?.tags?.title ?? null,
    artist: raw.format?.tags?.artist ?? raw.format?.tags?.ARTIST ?? null,
    album: raw.format?.tags?.album ?? raw.format?.tags?.ALBUM ?? null,
    video: v ? {
      index: v.index, codec: v.codec_name, profile: v.profile, width: v.width, height: v.height,
      pixFmt: v.pix_fmt ?? '', fps: rate(v.avg_frame_rate) ?? rate(v.r_frame_rate),
      interlaced: ['tt', 'bb', 'tb', 'bt'].includes(v.field_order),
      hdr: dovi ? (dovi.dv_bl_signal_compatibility_id ? 'Dolby Vision (HDR10 base)' : 'Dolby Vision')
        : colour === 'smpte2084' ? 'HDR10' : colour === 'arib-std-b67' ? 'HLG' : null,
      bitrate: num(v.bit_rate),
    } : null,
    cover: ofType('video').some(picture),
    audio: ofType('audio').map((s, n) => ({
      n, index: s.index, codec: s.codec_name, profile: s.profile, channels: s.channels, layout: s.channel_layout,
      sampleRate: num(s.sample_rate), lang: tag(s, 'language'), title: tag(s, 'title'), default: s.disposition?.default === 1,
    })),
    subs: ofType('subtitle').map((s, n) => ({
      n, index: s.index, codec: s.codec_name, image: IMAGE_SUBS.has(s.codec_name), lang: tag(s, 'language'),
      title: tag(s, 'title'), default: s.disposition?.default === 1, forced: s.disposition?.forced === 1,
    })),
    fonts: ofType('attachment').filter((s) => /font|ttf|otf/i.test(`${tag(s, 'mimetype')} ${tag(s, 'filename')}`)).length,
    chapters: (raw.chapters ?? []).map((c, i) => ({
      start: num(c.start_time) ?? 0, end: num(c.end_time) ?? 0, title: c.tags?.title ?? `Chapter ${i + 1}`,
    })),
  };
}
export async function probe(source, { signal } = {}) {
  const json = await run(['-v', 'error', '-of', 'json', '-show_format', '-show_streams', '-show_chapters', ...inputArgs(source)],
    { bin: FFPROBE, timeout: 45000, signal, encoding: 'utf8' });
  return shapeProbe(JSON.parse(json));
}

let caps;
/** What this copy of the engine can do on this computer. Checked once. */
export function engineCaps() {
  caps ??= (async () => {
    const filters = await run(['-hide_banner', '-filters'], { encoding: 'utf8' }).catch(() => '');
    const wanted = { darwin: ['h264_videotoolbox'], win32: ['h264_nvenc', 'h264_qsv', 'h264_amf'], linux: ['h264_nvenc'] }[process.platform] ?? [];
    let encoder = 'libx264';
    for (const name of wanted) {
      const ok = await run(['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=25:d=0.4', '-pix_fmt', 'yuv420p', '-c:v', name, '-f', 'null', '-'], { timeout: 8000 })
        .then(() => true, () => false);
      if (ok) { encoder = name; break; }
    }
    return { encoder, tonemap: / zscale /.test(filters) && / tonemap /.test(filters) };
  })();
  return caps;
}
