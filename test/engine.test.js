import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { probe, run, inputArgs, engineCaps } from '../src/main/ffmpeg.js';
import { decide, streamArgs } from '../src/main/plan.js';
import { frameAt, paletteOf, detectBars } from '../src/main/frames.js';
import { extractEmbedded, readEmbedded, besideFile } from '../src/main/subtitles.js';
import { MediaServer } from '../src/main/media-server.js';
import { Tools } from '../src/main/tools.js';
import { sample, H264, temp } from './helpers/media.js';

const dir = await temp();
async function beeps(file) {
  const info = await probe(file); const offset = info.audio.length ? +(await run(['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', '-read_intervals', '%+#1', file], { bin: (await import('../src/main/ffmpeg.js')).FFPROBE, encoding: 'utf8' })).split('\n')[0] : 0;
  const pcm = await run(['-v', 'error', '-i', file, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1']); const x = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1)));
  const out = []; let last = -1e9; x.forEach((v, i) => { if (Math.abs(v) > 1500) { if (i - last > 800) out.push(offset + i / 8000); last = i; } }); return out;
}
const cases = [
  ['mkv.mkv', [...H264, '-c:a', 'ac3'], {}, 'remux'],
  ['old.avi', ['-c:v', 'mpeg4', '-c:a', 'libmp3lame'], {}, 'transcode'],
  ['wm.wmv', ['-c:v', 'wmv2', '-c:a', 'wmav2'], {}, 'transcode'],
  ['hevc.mkv', ['-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-pix_fmt', 'yuv420p10le', '-c:a', 'flac'], {}, 'transcode'],
  ...(process.platform === 'linux' && !process.env.VESPEREEL_FFMPEG ? [] : [['tv.ts', ['-c:v', 'mpeg2video', '-c:a', 'mp2'], {}, 'transcode']]),
];
for (const [name, args, opts, mode] of cases) test(`seeking inside ${name} keeps picture and sound together`, async () => {
  const file = await sample(dir, name, args); const info = await probe(file); const plan = decide(info, opts); assert.equal(plan.mode, mode);
  const caps = await engineCaps(); const out = path.join(dir, `${name}.out.mp4`);
  await writeFile(out, await run(streamArgs({ source: file, info, plan, start: 5.3, opts, caps, inputFor: inputArgs })));
  const got = await beeps(out); assert.ok(got.length >= 5, `beeps: ${got}`);
  for (const b of got.slice(0, 5)) assert.ok(Math.abs(b - Math.round(b)) < 0.05, `beep at ${b}`);
  assert.equal(Math.round(got[0]), 6);
  const p = await probe(out); assert.equal(p.video.codec, 'h264'); assert.match(p.video.pixFmt, /yuv420p/);
});
test('sound can be moved earlier', async () => {
  const file = path.join(dir, 'mkv.mkv'); const info = await probe(file); const opts = { audioDelay: -0.3 }; const out = path.join(dir, 'early.mp4');
  await writeFile(out, await run(streamArgs({ source: file, info, plan: decide(info, opts), start: 5.3, opts, caps: await engineCaps(), inputFor: inputArgs })));
  assert.ok(Math.abs((await beeps(out))[0] - 5.7) < 0.05);
});
test('frames, colours and black bars', async () => {
  const file = await sample(dir, 'bars.mp4', ['-vf', 'scale=320:120,pad=320:180:0:30:black', ...H264, '-c:a', 'aac']); const info = await probe(file);
  const jpg = await frameAt(file, info, 3); assert.equal(jpg.readUInt16BE(0), 0xffd8);
  const png = await frameAt(file, info, 3, { width: 0, exact: true, png: true }); assert.equal(png.readUInt32BE(16), 320);
  const pal = await paletteOf(file, info, { samples: 4 }); assert.equal(pal.length, 4); assert.match(pal[0], /^#[0-9a-f]{6}$/);
  const bars = await detectBars(file, info); assert.ok(bars && Math.abs(bars.h - 120 / 180) < 0.03, JSON.stringify(bars));
  const full = path.join(dir, 'mkv.mkv'); assert.equal(await detectBars(full, await probe(full)), null);
});
test('subtitles inside and beside a film', async () => {
  await writeFile(path.join(dir, 'a.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHello\n'); await writeFile(path.join(dir, 'b.srt'), '1\n00:00:01,000 --> 00:00:02,000\nGrüße\n');
  const file = path.join(dir, 'film.mkv');
  await run(['-v', 'error', '-y', '-i', path.join(dir, 'mkv.mkv'), '-i', path.join(dir, 'a.srt'), '-i', path.join(dir, 'b.srt'), '-map', '0', '-map', '1', '-map', '2', '-c', 'copy', '-c:s:0', 'srt', '-c:s:1', 'ass', '-metadata:s:s:1', 'language=ger', file]);
  const info = await probe(file); assert.equal(info.subs.length, 2); assert.equal(info.subs[1].lang, 'ger');
  const cache = path.join(dir, 'cache'); await extractEmbedded(file, info, cache);
  assert.equal((await readEmbedded(cache, 0, 'subrip')).cues[0].t, 'Hello'); const ass = await readEmbedded(cache, 1, 'ass'); assert.equal(ass.cues[0].t, 'Grüße'); assert.match(ass.ass, /Script Info/);
  await writeFile(path.join(dir, 'film.de.forced.srt'), ''); await mkdir(path.join(dir, 'Subs'), { recursive: true }); await writeFile(path.join(dir, 'Subs', 'film.fr.srt'), '');
  const near = await besideFile(file); assert.deepEqual(near.map((s) => [s.lang, s.forced]), [['de', true], ['fr', false]]);
});
test('the media server checks its token and answers ranges', async () => {
  const s = await new MediaServer().listen(); const file = path.join(dir, 'a.srt'); s.addFile('x', file); const url = s.url('file', 'x');
  assert.equal((await fetch(url.replace(s.token, 'wrong'))).status, 404);
  const r = await fetch(url, { headers: { Range: 'bytes=3-5' } }); assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 3);
  assert.equal((await fetch(url, { headers: { Range: 'bytes=99999-' } })).status, 416); s.close();
});
test('converting a part, with progress', async () => {
  const file = path.join(dir, 'mkv.mkv'); const info = await probe(file); let done; const end = new Promise((r) => { done = r; });
  const t = new Tools((_n, j) => { if (j.state !== 'running') done(j); });
  const { out } = await t.convert({ source: file, info, title: 'A: film?' }, { format: 'gif', from: 2, to: 4, dir }); const j = await end;
  assert.equal(j.state, 'done', j.error); assert.ok(!/[:?]/.test(path.basename(out))); assert.ok(Math.abs((await probe(out)).duration - 2) < 0.3);
  assert.ok((await probe(await t.contactSheet({ source: file, info, title: 'Sheet' }, dir))).video.width > 1500);
});
