import { spawn } from 'node:child_process';
import path from 'node:path';

const MEDIA = /\.(m3u8|mpd|mp4|m4v|mkv|webm|mov|mp3|m4a|flac|ogg|opus|wav|ts|avi)(\?|#|$)/i;
const run = (bin, args, timeout = 45000) => new Promise((ok, bad) => {
  const c = spawn(bin, args, { windowsHide: true }); let out = '', err = ''; const t = setTimeout(() => c.kill('SIGKILL'), timeout);
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  c.once('error', bad); c.once('close', (code) => { clearTimeout(t); code === 0 ? ok(out) : bad(new Error(err.trim().split('\n').at(-1)?.replace(/^ERROR:\s*/, '') || 'The link could not be opened.')); });
});
export async function findYtDlp(custom) {
  for (const bin of [custom, 'yt-dlp', '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp'].filter(Boolean)) { const v = await run(bin, ['--version'], 8000).catch(() => null); if (v) return { bin, version: v.trim() }; }
  return null;
}
/** Direct media links play as they are. Web pages need the separate yt-dlp program, if the person has it. */
export async function resolveLink(input, { ytdlp = '', maxHeight = 1080 } = {}) {
  const url = new URL(input);
  if (!/^(https?|rtsp|rtmps?|srt|udp|rtp|ftp):$/.test(url.protocol)) throw new Error('This kind of address is not supported.');
  const name = decodeURIComponent(path.posix.basename(url.pathname)).replace(/\.\w+$/, '') || url.hostname;
  if (!/^https?:$/.test(url.protocol) || MEDIA.test(url.pathname)) return { source: { path: url.href }, title: name };
  const type = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) }).then((r) => r.headers.get('content-type') ?? '', () => '');
  if (/^(video|audio)\/|mpegurl|dash\+xml/i.test(type)) return { source: { path: url.href }, title: name };
  const tool = await findYtDlp(ytdlp);
  if (!tool) throw Object.assign(new Error('This is a web page, not a video file. To play web pages, install yt-dlp and try again.'), { code: 'NEEDS_YTDLP' });
  const j = JSON.parse(await run(tool.bin, ['--no-config', '--no-playlist', '-J', '-f', `bv*[height<=${maxHeight}][vcodec^=avc1]+ba[acodec^=mp4a]/bv*[height<=${maxHeight}]+ba/b[height<=${maxHeight}]/b`, '--', url.href]));
  const f = j.requested_formats ?? j.requested_downloads?.[0]?.requested_formats ?? [j.requested_downloads?.[0] ?? j];
  const src = (x) => ({ path: x.url, headers: x.http_headers ?? {} });
  return { source: src(f[0]), extraAudio: f[1] ? src(f[1]) : null, title: j.title ?? name, chapters: (j.chapters ?? []).map((c) => ({ start: c.start_time, end: c.end_time, title: c.title })) };
}
