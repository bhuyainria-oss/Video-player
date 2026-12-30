// Runs the real app with real files and checks what a person would see and hear.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { launch } from './launch.js';
import { run, probe } from '../../src/main/ffmpeg.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { sample, H264, temp } from '../helpers/media.js';
import { pgs } from '../helpers/pgs.js';

const dir = await temp(); const films = path.join(dir, 'Films'); await mkdir(films); const home = path.join(dir, 'home'); let app, page, problems;
const js = (fn, arg) => page.evaluate(fn, arg); const until = (fn, arg, ms = 25000) => page.waitForFunction(fn, arg, { timeout: ms }); const act = (id, ...a) => js(([i, x]) => { vespereelTest.run(i, ...x); }, [id, a]);
const at = () => js(() => vespereelTest.player.time); const mode = () => js(() => vespereelTest.player.mode?.mode);
const open = async (file) => { await js((p) => vespereelTest.run('openPath', p), file); await until((p) => vespereelTest.player.media?.path === p && vespereelTest.player.pending === null && vespereelTest.player.video.readyState >= 3 && !vespereelTest.player.video.paused, file, 40000); };
const seek = async (t) => { await js((x) => vespereelTest.player.seek(x), t); await until((x) => vespereelTest.player.pending === null && !vespereelTest.player.video.seeking && Math.abs(vespereelTest.player.video.currentTime - x) < 3 && vespereelTest.player.video.readyState >= 3, t, 30000); };
/** Average colour of the picture the person is looking at. */
const colour = () => js(() => { const v = vespereelTest.player.video; const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(v, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); });
const near = (a, b, d = 45) => a.every((x, i) => Math.abs(x - b[i]) < d);
const srt = (n, w) => Array.from({ length: n }, (_, i) => `${i + 1}\n00:00:${String(i * 3).padStart(2, '0')},200 --> 00:00:${String(i * 3 + 2).padStart(2, '0')},800\n<i>${w}</i> ${i + 1}\n`).join('\n');

before(async () => {
  // Red, then green, then blue: any seek that lands in the wrong place shows the wrong colour.
  const rgb = (codec, out, more = []) => run(['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=25:d=10[a];color=lime:s=320x180:r=25:d=10[b];color=blue:s=320x180:r=25:d=10[c];[a][b][c]concat=n=3', '-f', 'lavfi', '-i', 'sine=440:d=30', '-f', 'lavfi', '-i', 'sine=880:d=30', '-map', '0', '-map', '1', ...codec, ...more, out], { timeout: 120000 });
  await writeFile(path.join(dir, 'en.srt'), srt(10, 'Line')); await writeFile(path.join(dir, 'de.srt'), srt(10, 'Zeile')); await writeFile(path.join(dir, 'ch.txt'), ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1\nSTART=0\nEND=10\ntitle=Intro\n[CHAPTER]\nTIMEBASE=1/1\nSTART=10\nEND=30\ntitle=Film\n');
  await rgb([...H264, '-c:a', 'aac'], path.join(films, 'Plain (2020).mp4')); await rgb(['-c:v', 'mpeg4', '-q:v', '3', '-c:a', 'libmp3lame'], path.join(films, 'Old (1999).avi')); await rgb(['-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-pix_fmt', 'yuv420p10le', '-c:a', 'flac'], path.join(films, 'Ten bit (2022).mkv'));
  await rgb([...H264, '-c:a:0', 'ac3'], path.join(dir, 'base.mkv'));
  await run(['-v', 'error', '-y', '-i', path.join(dir, 'base.mkv'), '-f', 'lavfi', '-i', 'sine=880:d=30', '-i', path.join(dir, 'en.srt'), '-i', path.join(dir, 'de.srt'), '-i', path.join(dir, 'ch.txt'), '-map', '0:v', '-map', '0:a', '-map', '1', '-map', '2', '-map', '3', '-map', '3', '-map_chapters', '4', '-c', 'copy', '-c:a:1', 'aac', '-c:s:0', 'srt', '-c:s:1', 'srt', '-c:s:2', 'ass', '-metadata:s:a:0', 'language=fre', '-metadata:s:a:1', 'language=ger', '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=ger', '-metadata:s:s:2', 'language=ger', '-metadata:s:s:2', 'title=Styled', path.join(films, 'Tracks (2021).mkv')]);
  for (const n of [1, 2, 3]) await sample(films, `Show S01E0${n}.mp4`, [...H264, '-c:a', 'aac'], 6); await run(['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=330:d=8', '-metadata', 'title=Tone', '-metadata', 'artist=Nobody', path.join(films, 'tone.flac')]);
  ({ app, page, problems } = await launch({ home }));
});
after(async () => { await app?.close(); });
const f = (n) => path.join(films, n);

test('the library fills itself and sorts what it finds', async () => {
  await js((d) => vr.call('library.addPath', d), films); await until(() => vespereelTest.app.library.items.length === 8 && !vespereelTest.app.library.scanning, null, 60000); const kinds = await js(() => vespereelTest.app.library.items.map((i) => i.kind).sort()); assert.deepEqual(kinds, ['episode', 'episode', 'episode', 'film', 'film', 'film', 'film', 'music']);
  await page.click('.tabs button:has-text("Films")'); assert.equal(await page.locator('.poster').count(), 4); await page.click('.tabs button:has-text("Series")'); await page.click('.poster'); assert.equal(await page.locator('.wide').count(), 3); await page.fill('.library input[type=search]', 'ten bit'); await until(() => document.querySelectorAll('.wide').length === 1); await page.fill('.library input[type=search]', '');
});
for (const [name, want] of [['Plain (2020).mp4', 'direct'], ['Tracks (2021).mkv', 'remux'], ['Old (1999).avi', 'transcode'], ['Ten bit (2022).mkv', null]]) test(`plays ${name} and jumps to the right picture`, async () => {
  await open(f(name)); if (want) assert.equal(await mode(), want); const t = await at(); await page.waitForTimeout(700); assert.ok(await at() > t, 'time moves');
  await seek(25); assert.ok(near(await colour(), [0, 0, 255]), `blue at 25s, got ${await colour()}`); await seek(14); assert.ok(near(await colour(), [0, 255, 0]), `green at 14s, got ${await colour()}`); await seek(2); assert.ok(near(await colour(), [255, 0, 0]), `red at 2s, got ${await colour()}`);
});
test('subtitles: two languages together, timing, styling and the transcript', async () => {
  await open(f('Tracks (2021).mkv')); await until(() => vespereelTest.subs.active.length === 1); await act('pause'); await js(async () => { const s = vespereelTest.subs; await s.show('in:1'); }); await seek(3.8);
  await until(() => document.querySelectorAll('.cue').length === 2); assert.equal(await page.locator('.slot-bottom .cue').innerText(), 'Line 2'); assert.equal(await page.locator('.slot-top .cue').innerText(), 'Zeile 2'); assert.equal(await page.locator('.cue i').count(), 2);
  await js(() => vespereelTest.subs.set('in:0', { delay: 3 })); await until(() => document.querySelector('.slot-bottom .cue')?.innerText === 'Line 1'); await act('panel', 'left', 'lines'); await until(() => document.querySelectorAll('.lines li').length === 10); await page.click('.lines li:nth-child(5) button'); await until(() => Math.abs(vespereelTest.player.time - 15.2) < 1); await act('left');
  await js(async () => { const s = vespereelTest.subs; for (const t of [...s.active]) s.hide(t.key); await s.show('in:2'); }); await until(() => document.querySelector('.frame .JASSUB canvas, .frame canvas:not(.hold)')); await page.waitForTimeout(900);
  const styled = await js(() => ({ on: !!vespereelTest.subs.ass, plain: document.querySelectorAll('.cue').length, active: vespereelTest.subs.active.map((t) => t.key) })); assert.deepEqual(styled, { on: true, plain: 0, active: ['in:2'] }, 'styled subtitles use their own renderer'); await js(() => { const s = vespereelTest.subs; for (const t of [...s.active]) s.hide(t.key); });
});
test('picture-based subtitles from Blu-ray', async () => {
  const sup = path.join(dir, 'x.sup'); await writeFile(sup, pgs({ from: 11, to: 16 })); const file = path.join(dir, 'Disc.mkv'); await run(['-v', 'error', '-y', '-i', f('Plain (2020).mp4'), '-itsoffset', '11', '-i', sup, '-map', '0', '-map', '1', '-c', 'copy', '-metadata:s:s:0', 'language=jpn', file]);
  await open(file); await js(() => vespereelTest.subs.show('in:0')); await until(() => vespereelTest.player.mode?.mode === 'transcode' && vespereelTest.player.pending === null); await seek(13); await act('pause');
  const box = () => js(() => { const v = vespereelTest.player.video; const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); g.drawImage(v, 0, 0, 320, 180); return [...g.getImageData(160, 145, 1, 1).data].slice(0, 3); }); assert.ok(near(await box(), [255, 255, 255], 60), `white box, got ${await box()}`); await seek(18); assert.ok(near(await box(), [0, 255, 0], 60), `box gone, got ${await box()}`);
});
test('internet video: a plain file and a live-style playlist', async () => {
  await run(['-v', 'error', '-y', '-i', f('Plain (2020).mp4'), '-c', 'copy', '-f', 'hls', '-hls_time', '4', '-hls_list_size', '0', path.join(dir, 'live.m3u8')]); const s = http.createServer(async (q, r) => { const b = await readFile(path.join(dir, path.basename(decodeURIComponent(q.url)))).catch(() => readFile(f(path.basename(decodeURIComponent(q.url)))).catch(() => null)); if (!b) return r.writeHead(404).end(); const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''); if (!m) return r.writeHead(200, { 'Accept-Ranges': 'bytes', 'Content-Length': b.length }).end(b); const to = m[2] ? +m[2] : b.length - 1; r.writeHead(206, { 'Content-Range': `bytes ${m[1]}-${to}/${b.length}` }).end(b.subarray(+m[1], to + 1)); }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  for (const u of [`${base}/Plain%20(2020).mp4`, ...(process.platform === 'linux' && !process.env.VESPEREEL_FFMPEG ? [] : [`${base}/live.m3u8`])]) { await js((x) => vespereelTest.run('openPath', x), u); await until((x) => vespereelTest.player.media?.info && !vespereelTest.player.media.path && vespereelTest.queue.current.path === x && vespereelTest.player.video.readyState >= 3 && vespereelTest.player.pending === null, u, 40000); await seek(25); assert.ok(near(await colour(), [0, 0, 255]), `${u} ${await colour()}`); } s.close();
});
test('a web page plays, and pages without a findable video offer the helper', async () => {
  const s = http.createServer(async (q, r) => { if (q.url === '/watch') return r.setHeader('Content-Type', 'text/html').end('<title>Harbour film</title><meta property="og:video" content="/film.mp4">'); if (q.url === '/none') return r.setHeader('Content-Type', 'text/html').end('<p>text</p>'); const b = await readFile(f('Plain (2020).mp4')); const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''); if (q.url !== '/film.mp4') return r.writeHead(404).end(); if (!m) return r.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': b.length }).end(b); const to = m[2] ? +m[2] : b.length - 1; r.writeHead(206, { 'Content-Range': `bytes ${m[1]}-${to}/${b.length}` }).end(b.subarray(+m[1], to + 1)); }); await new Promise((k) => s.listen(0, '127.0.0.1', k)); const base = `http://127.0.0.1:${s.address().port}`;
  await js((u) => vespereelTest.run('openPath', u), `${base}/watch`); await until(() => vespereelTest.player.media?.title === 'Harbour film' && vespereelTest.player.video.readyState >= 3 && vespereelTest.player.pending === null, null, 40000); await seek(14); assert.ok(near(await colour(), [0, 255, 0]));
  if (!await js(() => vr.call('web.status').then((x) => x.ready))) { await js((u) => vespereelTest.run('openPath', u), `${base}/none`); await until(() => /One more piece/.test(document.querySelector('dialog[open] h2')?.textContent)); await page.keyboard.press('Escape'); } s.close();
});
test('second sound track, earlier and later sound', async () => {
  await open(f('Tracks (2021).mkv')); await js(() => vespereelTest.player.setAudio(1)); await until(() => vespereelTest.player.pending === null && !vespereelTest.player.video.paused && vespereelTest.player.video.readyState >= 3); await page.waitForTimeout(600);
  const pitch = () => js(() => { const s = vespereelTest.player.sound; const a = s.ctx.createAnalyser(); a.fftSize = 4096; s.out.connect(a); return new Promise((r) => setTimeout(() => { const d = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(d); s.out.disconnect(a); r(d.indexOf(Math.max(...d)) * s.ctx.sampleRate / a.fftSize); }, 500)); }); assert.ok(Math.abs(await pitch() - 880) < 25, `hears ${await pitch()} Hz`);
  await js(() => vespereelTest.player.setAudioDelay(-0.4)); await page.waitForTimeout(500); await until(() => vespereelTest.player.pending === null && vespereelTest.player.video.readyState >= 3); assert.ok(await js(() => !vespereelTest.player.video.error)); await js(() => vespereelTest.player.setAudio(0));
});
test('keyboard, speed, repeat, zoom and picture', async () => {
  await open(f('Plain (2020).mp4')); await seek(5); await page.keyboard.press('Space'); assert.equal(await js(() => vespereelTest.player.playing), false); await page.keyboard.press('ArrowRight'); await until(() => Math.abs(vespereelTest.player.time - 15) < 0.6); await page.keyboard.press(']'); assert.equal(await js(() => vespereelTest.player.speed), 1.1); await page.keyboard.press('Backspace');
  await js(() => { const p = vespereelTest.player; p.loop = { a: 11, b: 12 }; p.seek(11.7); p.play(); }); await page.waitForTimeout(1500); const t = await at(); assert.ok(t >= 10.9 && t < 12.2, `stays inside the loop, at ${t}`); await js(() => { vespereelTest.player.loop = null; });
  await js(() => vespereelTest.player.look({ zoom: 200, rotate: 90, gamma: 130, brightness: 120 })); assert.match(await js(() => vespereelTest.player.video.style.filter), /tune.*brightness/); await js(() => vespereelTest.player.resetLook());
  await page.keyboard.press('ArrowUp'); assert.ok(await js(() => vespereelTest.player.sound.level > 1), 'goes above 100%'); await js(() => vespereelTest.run('setVolume', 1));
});
test('the timeline shows previews and the film’s colours', async () => {
  await open(f('Plain (2020).mp4')); await until(() => vespereelTest.el.player.timeline.palette?.length === 80, null, 60000); const p = await js(() => vespereelTest.el.player.timeline.palette); assert.match(p[5], /^#f[a-f0-9]0\w0\w$|^#ff/); assert.ok(parseInt(p[70].slice(5), 16) > 200); const b = await page.locator('.timeline').boundingBox(); await page.mouse.move(b.x + 40, b.y); await page.waitForTimeout(400); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await until(() => !document.querySelector('.tip img').hidden && document.querySelector('.tip img').naturalWidth > 0); await page.mouse.click(b.x + b.width * 0.9, b.y + b.height / 2); await until(() => Math.abs(vespereelTest.player.time - 27) < 1.5);
});
test('remembers the place, queues episodes and moves on', async () => {
  await open(f('Plain (2020).mp4')); await seek(20); await act('home'); await page.click('.tabs button:has-text("Home")'); await until(() => document.querySelector('.lead')); await open(f('Plain (2020).mp4')); assert.ok(await at() > 18, 'continues where it stopped');
  await open(f('Show S01E01.mp4')); await until(() => vespereelTest.queue.items.length === 3); await js(() => vespereelTest.player.seek(5.5)); await until(() => document.querySelector('.next-up')); await page.click('.next-up .main'); await until(() => /E02/.test(vespereelTest.player.media.path)); const next = await js(() => vespereelTest.el.library.continuing().map((c) => c.it.title)); assert.ok(next.some((t) => /Plain/.test(t)));
});
test('typing in a search box does not control the film', async () => {
  await open(f('Plain (2020).mp4')); await act('left'); await js(() => vespereelTest.run('panel', 'left', 'queue')); await act('palette'); await page.keyboard.type('zoom in m'); assert.equal(await page.inputValue('.palette input'), 'zoom in m'); assert.equal(await js(() => vespereelTest.player.playing && !vespereelTest.player.sound.muted), true); await page.keyboard.press('Escape'); await js(() => vespereelTest.el.player.left.close());
});
test('music shows its cover page', async () => { await open(f('tone.flac')); assert.equal(await page.locator('.cover h1').innerText(), 'Tone'); });
test('settings: search, change, survive', async () => { await act('settings'); await page.fill('.settings input[type=search]', 'interlaced'); assert.equal(await page.locator('.set').count(), 1); await page.fill('.settings input[type=search]', 'theme'); await page.click('.set button:has-text("Dawn")'); assert.equal(await js(() => document.documentElement.dataset.theme), 'dawn'); await page.click('.set button:has-text("Dusk")'); await act('closeSettings'); });
test('plugins install, run locked in, and control playback', async () => {
  await act('settings', 'plugins'); await page.locator('.set', { hasText: 'Sleep timer' }).locator('button:has-text("Install")').click(); await page.locator('.set', { hasText: 'Line trainer' }).locator('button:has-text("Install")').click(); await until(() => vespereelTest.plugins.frames.size === 2); await open(f('Tracks (2021).mkv')); await until(() => vespereelTest.subs.active.length === 1); await act('panel', 'right', 'plugins');
  const frame = async (id) => { for (let i = 0; i < 50; i++) { const x = page.frames().find((y) => y.url().startsWith(`plugin://${id}`)); if (x) return x; await page.waitForTimeout(100); } throw new Error(`no frame ${id}`); }; const trainer = await frame('line-trainer'); await trainer.click('button:has-text("Next")'); await until(() => vespereelTest.player.time > 0); await trainer.waitForFunction(() => /Line \d/.test(document.querySelector('.big').innerText));
  assert.equal(await trainer.evaluate(() => fetch('https://example.com').then(() => 'reached', () => 'blocked')), 'blocked'); assert.equal(await trainer.evaluate(() => { try { return typeof parent.vr; } catch { return 'blocked'; } }), 'blocked'); await (await frame('sleep-timer')).click('button:has-text("30 min")'); await page.waitForTimeout(300); assert.match(await (await frame('sleep-timer')).locator('p').first().innerText(), /29:|30:/); await act('right');
});
test('screenshot, bookmark, mini player and full screen', async () => {
  const save = path.join(dir, 'saved'); await js((d) => vespereelTest.setSetting('saveDir', d), save); await open(f('Plain (2020).mp4')); await seek(12); await page.keyboard.press('c'); await until(() => /Screenshot saved/.test(document.querySelector('.toasts')?.innerText)); const [shot] = await readdir(save); assert.ok((await stat(path.join(save, shot))).size > 100); assert.equal((await probe(path.join(save, shot))).video.width, 320);
  await page.keyboard.press('d'); await until(() => document.querySelectorAll('.ticks .mark').length === 1); await act('mini'); await until(() => innerWidth < 500); await act('mini'); await until(() => innerWidth > 700);
});
test('a clip is saved while watching', async () => { await js(() => vr.call('tools.convert', vespereelTest.player.media.id, { format: 'mp4', from: 10, to: 13 })); await until(() => /Saved Plain/.test(document.querySelector('.toasts')?.innerText), null, 60000); const file = (await readdir(path.join(dir, 'saved'))).find((x) => x.endsWith('.mp4')); assert.ok(Math.abs((await probe(path.join(dir, 'saved', file))).duration - 3) < 0.3); });
test('a damaged file gives a clear message', async () => { await writeFile(path.join(dir, 'bad.mp4'), 'not a film'); await js((p) => vespereelTest.run('openPath', p), path.join(dir, 'bad.mp4')); await until(() => /could not be read/.test(document.querySelector('.toasts')?.innerText)); });
test('nothing went wrong quietly', () => assert.deepEqual(problems.filter((p) => !p.includes('example.com')), []));
