import { readdir, readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { run, start, inputArgs } from './ffmpeg.js';
import { decodeText, parseSubtitles, toSrt } from './subtitle-parse.js';
import { SUB_EXT, ext, naturalSort } from './parse-name.js';

const TEXT = new Set(['srt', 'ass', 'ssa', 'vtt']);

/** Subtitle files kept beside the film or in a Subs folder. */
export async function besideFile(file) {
  const dir = path.dirname(file); const stem = path.basename(file, path.extname(file)).toLowerCase();
  const list = async (d) => (await readdir(d).catch(() => [])).filter((f) => SUB_EXT.has(ext(f))).map((f) => path.join(d, f));
  const near = (await list(dir)).filter((f) => path.basename(f).toLowerCase().startsWith(stem));
  const sub = (await Promise.all((await readdir(dir).catch(() => [])).filter((d) => /^(subs?|subtitles?|untertitel)$/i.test(d)).map(async (d) => {
    const inside = path.join(dir, d); const own = await list(inside);
    const mine = own.filter((f) => path.basename(f).toLowerCase().startsWith(stem));
    const folder = (await readdir(inside).catch(() => [])).find((x) => x.toLowerCase() === stem);
    return [...(mine.length ? mine : own.length <= 6 ? own : []), ...(folder ? await list(path.join(inside, folder)) : [])];
  }))).flat();
  return [...near, ...sub].sort(naturalSort).map((p) => {
    const tail = path.basename(p, path.extname(p)).toLowerCase().replace(stem, '').split(/[._\s-]+/).filter(Boolean);
    const forced = tail.includes('forced');
    return { key: `file:${p}`, path: p, codec: ext(p), lang: tail.find((x) => /^[a-z]{2,3}$/.test(x)) ?? null, title: path.basename(p), forced, image: ext(p) === 'sub' };
  });
}
/** Read any subtitle file into cues. Unusual formats go through the engine first. */
export async function readFileCues(file) {
  const kind = ext(file); const raw = await readFile(file);
  if (TEXT.has(kind)) { const text = decodeText(raw); return { cues: parseSubtitles(text), ass: kind === 'ass' || kind === 'ssa' ? text : null }; }
  const text = await run(['-v', 'error', ...inputArgs(file), '-map', '0:s:0', '-c:s', 'srt', '-f', 'srt', 'pipe:1'], { encoding: 'utf8' });
  return { cues: parseSubtitles(text), ass: null };
}
/** Pull every text track out of a film in one pass, because each pass has to read the whole file. */
export async function extractEmbedded(source, info, dir, signal) {
  await mkdir(dir, { recursive: true });
  const tracks = info.subs.filter((s) => !s.image); if (!tracks.length) return;
  const isAss = (s) => s.codec === 'ass' || s.codec === 'ssa';
  const args = ['-v', 'error', '-nostdin', '-y', ...inputArgs(source)];
  for (const s of tracks) args.push('-map', `0:${s.index}`, '-c:s', isAss(s) ? 'copy' : 'srt', '-f', isAss(s) ? 'ass' : 'srt', path.join(dir, `${s.n}.${isAss(s) ? 'ass' : 'srt'}`));
  await run(args, { timeout: 0, signal });
}
export async function readEmbedded(dir, n, codec) {
  const ass = codec === 'ass' || codec === 'ssa';
  const text = await readFile(path.join(dir, `${n}.${ass ? 'ass' : 'srt'}`), 'utf8');
  return { cues: parseSubtitles(text), ass: ass ? text : null };
}
/** Fonts packed inside an MKV, so styled subtitles look as they were made. */
export async function embeddedFonts(source, tmpRoot) {
  const dir = await mkdtemp(path.join(tmpRoot, 'vespereel-fonts-'));
  try {
    await new Promise((ok) => {
      const child = start(['-v', 'quiet', '-nostdin', '-dump_attachment:t', '', ...inputArgs(source), '-t', '0', '-f', 'null', '-'], { stdio: 'ignore', cwd: dir });
      child.once('close', ok); child.once('error', ok);
    });
    const out = [];
    for (const f of await readdir(dir)) if (/\.(ttf|otf|ttc)$/i.test(f)) out.push(await readFile(path.join(dir, f)));
    return out;
  } finally { await rm(dir, { recursive: true, force: true }); }
}
export async function saveCues(file, cues) { await writeFile(file, toSrt(cues), 'utf8'); return file; }

// Online search ------------------------------------------------------------
const API = process.env.VESPEREEL_OPENSUBTITLES ?? 'https://api.opensubtitles.com/api/v1';
const headers = (key) => ({ 'Api-Key': key, 'User-Agent': 'Vespereel v0.2.1', Accept: 'application/json', 'Content-Type': 'application/json' });
async function ask(url, init) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  if (r.status === 401 || r.status === 403) throw new Error('OpenSubtitles did not accept the key. Check it in Settings, under Subtitles.');
  if (r.status === 406 || r.status === 429) throw new Error('The daily download limit for this OpenSubtitles key is used up.');
  if (!r.ok) throw new Error(`OpenSubtitles answered with an error (${r.status}).`);
  return r.json();
}
export async function searchOnline({ hash, query, season, episode, languages, key }) {
  const q = new URLSearchParams();
  // Parameters are alphabetical and lower case, which the service asks for.
  if (episode) q.set('episode_number', episode);
  if (languages) q.set('languages', languages.toLowerCase());
  if (hash) q.set('moviehash', hash);
  if (query) q.set('query', query.toLowerCase());
  if (season) q.set('season_number', season);
  const { data } = await ask(`${API}/subtitles?${q}`, { headers: headers(key) });
  return (data ?? []).map(({ attributes: a }) => ({ fileId: a.files?.[0]?.file_id, name: a.release || a.files?.[0]?.file_name, lang: a.language, downloads: a.download_count, exact: !!a.moviehash_match, hearingImpaired: !!a.hearing_impaired }))
    .filter((x) => x.fileId).sort((a, b) => b.exact - a.exact || b.downloads - a.downloads).slice(0, 40);
}
export async function downloadOnline(fileId, key, dest) {
  const { link } = await ask(`${API}/download`, { method: 'POST', headers: headers(key), body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }) });
  const r = await fetch(link, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('The subtitle could not be downloaded.');
  await mkdir(path.dirname(dest), { recursive: true }); await writeFile(dest, Buffer.from(await r.arrayBuffer()));
  return dest;
}
