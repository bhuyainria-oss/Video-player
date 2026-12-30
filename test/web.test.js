import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { findInPage } from '../src/main/page-finder.js';
import { fromYtDlp, WebHelper } from '../src/main/web-helper.js';
import { resolveLink, friendly } from '../src/main/links.js';
import { tidyRolling, parseSubtitles } from '../src/main/subtitle-parse.js';
import { temp } from './helpers/media.js';

const P = 'https://site.example/watch/1';
test('finds the video a page names, however it names it', () => {
  const first = (html) => findInPage(html, P).list[0];
  assert.equal(first('<meta property="og:video" content="/v/a.mp4?x=1&amp;y=2">'), 'https://site.example/v/a.mp4?x=1&y=2');
  assert.equal(first('<video controls><source src="s.mp4" res="360"><source src="b.mp4" res="1080"></video>'), 'https://site.example/watch/b.mp4');
  assert.equal(first('<script type="application/ld+json">{"@graph":[{"@type":"VideoObject","contentUrl":"https://c.example/x.mp4"}]}</script>'), 'https://c.example/x.mp4');
  assert.equal(first(String.raw`<script>p({"file":"https:\/\/cdn.example\/hls\/m.m3u8?t=1\u0026k=2"})</script>`), 'https://cdn.example/hls/m.m3u8?t=1&k=2');
  assert.equal(first('<script>a("https://x.example/ads/preroll.mp4");b("https://x.example/film.mp4")</script>'), 'https://x.example/film.mp4');
  const none = findInPage('<title>Hi &amp; bye</title><video src="blob:abc"></video><a href="javascript:x.mp4">a</a><iframe src="//p.example/e/1"></iframe>', P); assert.deepEqual(none, { title: 'Hi & bye', list: [], frames: ['https://p.example/e/1'] });
});
test('yt-dlp answers become two streams, subtitles and chapters', () => {
  const vtt = (n) => [{ ext: 'json3', url: 'x' }, { ext: 'vtt', url: n }]; const r = fromYtDlp({ title: 'T', language: 'en', requested_formats: [{ url: 'v', vcodec: 'avc1', http_headers: { A: 'b' }, cookies: 'sid=1; Domain=.x; Path=/; Secure; q=2; Domain=.x' }, { url: 'a', vcodec: 'none' }], subtitles: { de: vtt('sd'), live_chat: vtt('no') }, automatic_captions: { 'en-orig': vtt('eo'), en: vtt('e'), fr: vtt('f'), bn: vtt('b') }, chapters: [{ start_time: 0, end_time: 5, title: 'A' }] }, { languages: ['bn'] });
  assert.equal(r.candidates[0].source.path, 'v'); assert.equal(r.candidates[0].source.headers.Cookie, 'sid=1; q=2'); assert.equal(r.candidates[0].extraAudio.path, 'a'); assert.deepEqual(r.subs.map((s) => [s.lang, s.url]), [['de', 'sd'], ['en', 'eo'], ['bn', 'b']]); assert.equal(r.chapters.length, 1);
  assert.throws(() => fromYtDlp({ requested_formats: [{ url: 'v', has_drm: true }] }), /copy protected/); assert.match(friendly('Sign in to confirm your age'), /signed in/);
});
test('rolling captions from websites are made readable', () => {
  const raw = 'WEBVTT\n\n00:00.000 --> 00:02.000 align:start\n \nhello<00:00:01.000><c> there</c>\n\n00:02.000 --> 00:02.010\nhello there\n \n\n00:02.010 --> 00:04.000\nhello there\nhow<c> are you</c>\n\n00:04.000 --> 00:04.010\nhow are you\n \n'; assert.deepEqual(tidyRolling(parseSubtitles(raw)).map((c) => c.t), ['hello there', 'how are you']);
});
test('links: own finder, embedded players, helper offer, protected sites', async () => {
  const s = http.createServer((q, r) => { const page = { '/a': '<title>Film A</title><video src="/a.mp4"></video>', '/b': '<iframe src="/player"></iframe>', '/player': '<script>x="/deep/z.m3u8";y="http://127.0.0.1:1/deep/z.m3u8"</script>', '/c': 'nothing here' }[q.url]; if (q.url === '/stream') r.setHeader('Content-Type', 'video/mp4'); else r.setHeader('Content-Type', 'text/html'); r.writeHead(page || q.url === '/stream' ? 200 : 404).end(q.method === 'HEAD' ? undefined : page); }); await new Promise((k) => s.listen(0, '127.0.0.1', k)); const b = `http://127.0.0.1:${s.address().port}`;
  const a = await resolveLink(`${b}/a`); assert.equal(a.title, 'Film A'); assert.equal(a.candidates[0].source.path, `${b}/a.mp4`); assert.equal(a.candidates[0].source.headers.Referer, `${b}/a`); assert.equal((await resolveLink(`${b}/b`)).candidates[0].source.path, 'http://127.0.0.1:1/deep/z.m3u8'); assert.equal((await resolveLink(`${b}/stream`)).candidates[0].source.path, `${b}/stream`);
  await assert.rejects(resolveLink(`${b}/c`), (e) => e.code === 'NEEDS_HELPER'); await assert.rejects(resolveLink('https://www.netflix.com/watch/1'), /copy protected/); await assert.rejects(resolveLink('file:///etc/passwd'), /not supported/); s.close();
});
test('the helper is refused when its checksum is wrong', { skip: process.platform !== 'linux' && 'the stand-in is a shell script' }, async () => {
  const good = '#!/bin/sh\n[ "$1" = "--version" ] && echo 2026.01.01 && exit 0\necho \'{"title":"X","url":"http://v","vcodec":"avc1"}\'\n'; let body = good; let sum = createHash('sha256').update(good).digest('hex'); const s = http.createServer((q, r) => r.end(q.url.includes('SUMS') ? `${sum}  yt-dlp_linux\n` : body)); await new Promise((k) => s.listen(0, '127.0.0.1', k)); process.env.VESPEREEL_YTDLP = `http://127.0.0.1:${s.address().port}/`;
  const { WebHelper: Fresh } = await import('../src/main/web-helper.js?again'); const dir = await temp(); const h = new Fresh(dir); body = 'tampered'; await assert.rejects(h.install(), /checksum/); assert.equal(await h.installed(), null); body = good; assert.deepEqual(await h.install(), { ready: true, own: true, version: '2026.01.01' }); assert.equal((await h.read('http://x', 720)).title, 'X'); await h.remove(); assert.equal(await h.installed(), null); s.close(); assert.ok(WebHelper);
});
