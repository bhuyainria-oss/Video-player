import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, chmod, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const RELEASE = process.env.VESPEREEL_YTDLP ?? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
// The folder versions start several times faster than the single-file ones, which unpack themselves on every run.
const PACK = { darwin: { file: 'yt-dlp_macos.zip', bin: 'yt-dlp_macos' }, win32: { file: 'yt-dlp_win.zip', bin: 'yt-dlp.exe' }, linux: { file: 'yt-dlp_linux', bin: 'yt-dlp_linux' } }[process.platform];
const exists = (p) => access(p).then(() => true, () => false);
const DAY = 86400000;

const exec = (bin, args, { timeout = 60000, env } = {}) => new Promise((ok, bad) => {
  const c = spawn(bin, args, { windowsHide: true, env: { ...process.env, ...env } }); let out = '', err = ''; const t = setTimeout(() => c.kill('SIGKILL'), timeout);
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err = (err + d).slice(-6000); }); c.once('error', (e) => { clearTimeout(t); bad(e); });
  c.once('close', (code) => { clearTimeout(t); code === 0 ? ok(out) : bad(Object.assign(new Error(err.trim().split('\n').filter((l) => /^ERROR/.test(l)).at(-1)?.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '') || 'The page could not be read.'), { stderr: err })); });
});

/**
 * Keeps an official copy of yt-dlp for this app: downloaded only when the person agrees,
 * checked against the project's published checksum, and renewed when sites change.
 */
export class WebHelper {
  constructor(dir, { notify = () => {}, node = process.execPath, custom = () => '' } = {}) { this.dir = path.join(dir, 'yt-dlp'); this.notify = notify; this.node = node; this.custom = custom; }
  get note() { return path.join(this.dir, 'installed.json'); }
  async installed() { try { const j = JSON.parse(await readFile(this.note, 'utf8')); return (await exists(path.join(this.dir, j.folder, PACK.bin))) ? { ...j, bin: path.join(this.dir, j.folder, PACK.bin) } : null; } catch { return null; } }
  /** Our own copy first, then one the person installed themselves. */
  async find() {
    const mine = await this.installed(); if (mine) return { bin: mine.bin, own: true, version: mine.version, checked: mine.checked };
    for (const bin of [this.custom(), 'yt-dlp', '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp'].filter(Boolean)) { const v = await exec(bin, ['--version'], { timeout: 15000 }).catch(() => null); if (v) return { bin, own: false, version: v.trim() }; }
    return null;
  }
  async status() { const f = await this.find(); return { ready: !!f, own: !!f?.own, version: f?.version ?? null }; }
  async sums() {
    const r = await fetch(`${RELEASE}SHA2-256SUMS`, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('The yt-dlp project could not be reached. Try again later.');
    const line = (await r.text()).split('\n').find((l) => l.trim().endsWith(`  ${PACK.file}`)); const sum = line?.slice(0, 64); if (!/^[0-9a-f]{64}$/.test(sum ?? '')) throw new Error('The yt-dlp project has no version for this computer.'); return sum;
  }
  install() { this.busy ??= this.fetchNew().finally(() => { this.busy = null; }); return this.busy; }
  async fetchNew() {
    const sum = await this.sums(); const old = await this.installed(); if (old?.sum === sum) { await this.save({ ...old, checked: Date.now() }); return this.status(); }
    await mkdir(this.dir, { recursive: true }); const part = path.join(this.dir, 'download.part');
    const r = await fetch(RELEASE + PACK.file); if (!r.ok) throw new Error(`yt-dlp could not be downloaded (${r.status}).`); const total = +r.headers.get('content-length') || 0; const hash = createHash('sha256'); const out = createWriteStream(part); let got = 0, last = 0;
    for await (const c of r.body) { hash.update(c); got += c.length; if (!out.write(c)) await new Promise((k) => out.once('drain', k)); if (total && got / total - last > 0.01) { last = got / total; this.notify('web.download', { progress: last }); } } await new Promise((k) => out.end(k));
    if (hash.digest('hex') !== sum) { await rm(part, { force: true }); throw new Error('The download did not match its checksum, so it was thrown away. Try again.'); }
    const folder = sum.slice(0, 12); const target = path.join(this.dir, folder); await rm(target, { recursive: true, force: true }); await mkdir(target);
    if (PACK.file.endsWith('.zip')) await (process.platform === 'darwin' ? exec('/usr/bin/ditto', ['-xk', part, target]) : exec(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', part, '-C', target])); else await rename(part, path.join(target, PACK.bin));
    await rm(part, { force: true }); const bin = path.join(target, PACK.bin); if (process.platform !== 'win32') await chmod(bin, 0o755);
    // Trust the new copy only once it has answered.
    let version; try { version = (await exec(bin, ['--version'], { timeout: 90000 })).trim(); } catch { await rm(target, { recursive: true, force: true }); throw new Error('yt-dlp was downloaded but would not start on this computer.'); }
    await this.save({ sum, folder, version, checked: Date.now() }); for (const d of await readdir(this.dir, { withFileTypes: true })) if (d.isDirectory() && d.name !== folder) await rm(path.join(this.dir, d.name), { recursive: true, force: true }).catch(() => {});
    this.notify('web.download', { progress: 1, done: true }); return this.status();
  }
  async save(j) { delete j.bin; await writeFile(`${this.note}.tmp`, JSON.stringify(j)); await rename(`${this.note}.tmp`, this.note); }
  async remove() { await rm(this.dir, { recursive: true, force: true }); return this.status(); }

  args(url, height) {
    // Vespereel's own Node runs the small scripts some sites, such as YouTube, need. Nothing else has to be installed.
    return ['--no-config', '--no-playlist', '--no-warnings', '--no-js-runtimes', '--js-runtimes', `node:${this.node}`, '-J', '-f', `bv*[height<=${height}][vcodec^=avc1]+ba[acodec^=mp4a]/bv*[height<=${height}]+ba/b[height<=${height}]/bv*+ba/b`, '--', url];
  }
  async read(url, height) {
    const tool = await this.find(); if (!tool) return null; const go = (bin) => exec(bin, this.args(url, height), { timeout: 90000, env: { ELECTRON_RUN_AS_NODE: '1' } }); const stale = tool.own && Date.now() - (tool.checked ?? 0) > DAY;
    try { const j = JSON.parse(await go(tool.bin)); if (stale) this.install().catch(() => {}); return j; } catch (err) {
      // When a site has changed, the newest yt-dlp usually knows about it already.
      if (tool.own && Date.now() - (tool.checked ?? 0) > 3600000) { const before = tool.version; const now = await this.install().catch(() => null); if (now && now.version !== before) return JSON.parse(await go((await this.find()).bin)); } throw err;
    }
  }
}
const cookie = (s) => (s ? s.split(/;\s*(?=[^=;]+=)/).filter((c) => !/^(domain|path|expires|secure|version|max-age|samesite)\b/i.test(c)).join('; ') : '');
/** Turn yt-dlp's answer into something the player can open. */
export function fromYtDlp(j, { languages = [] } = {}) {
  if (j._type === 'playlist') { j = (j.entries ?? []).find(Boolean); if (!j) throw new Error('No video was found on this page.'); }
  const f = j.requested_formats ?? j.requested_downloads?.[0]?.requested_formats ?? [j.requested_downloads?.[0]?.url ? j.requested_downloads[0] : j]; if (!f[0]?.url) throw new Error('No playable video was found on this page.'); if (f.some((x) => x.has_drm)) throw new Error('This video is copy protected, so it only plays on its own site or app.');
  const src = (x) => { const c = cookie(x.cookies); return { path: x.url, headers: { ...(x.http_headers ?? {}), ...(c ? { Cookie: c } : {}) } }; }; const hasPicture = (x) => x.vcodec && x.vcodec !== 'none'; const [v, a] = f.length > 1 && !hasPicture(f[0]) ? [f[1], f[0]] : f;
  const pickSub = (list) => list?.find((x) => x.ext === 'vtt') ?? list?.find((x) => x.ext === 'srt'); const subs = []; const spoken = (j.language ?? '').slice(0, 2);
  for (const [lang, list] of Object.entries(j.subtitles ?? {})) { const s = pickSub(list); if (s && lang !== 'live_chat') subs.push({ lang, url: s.url, title: s.name ?? '' }); }
  for (const [lang, list] of Object.entries(j.automatic_captions ?? {})) { const short = lang.slice(0, 2); if (!(lang.endsWith('-orig') || short === spoken || languages.includes(short)) || subs.some((x) => x.auto && x.lang.slice(0, 2) === short)) continue; const s = pickSub(list); if (s) subs.push({ lang: lang.replace(/-orig$/, ''), url: s.url, title: 'made by the site', auto: true }); }
  return { candidates: [{ source: src(v), extraAudio: a ? src(a) : null }], title: ['generic', 'html5'].includes(j.extractor) ? (j.title ?? '').replace(/ \(\d+\)$/, '') : j.title ?? '', by: j.uploader ?? j.channel ?? '', live: !!j.is_live, chapters: (j.chapters ?? []).map((c) => ({ start: c.start_time, end: c.end_time, title: c.title })), subs };
}
