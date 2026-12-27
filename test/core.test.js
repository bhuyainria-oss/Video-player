import test from 'node:test';
import assert from 'node:assert/strict';
import { parseName, episodeQueue } from '../src/main/parse-name.js';
import { parseSubtitles, toSrt, toVtt, decodeText } from '../src/main/subtitle-parse.js';
import { decide, streamArgs, escapeFilterPath } from '../src/main/plan.js';

test('file names become titles', () => {
  const p = (f) => parseName(f);
  assert.deepEqual(p('/m/Night.Train.2019.1080p.BluRay.x264-GRP.mkv'), { kind: 'film', title: 'Night Train', year: 2019 });
  assert.deepEqual(p('/m/Blade Runner 2049 (2017).mkv'), { kind: 'film', title: 'Blade Runner 2049', year: 2017 });
  assert.deepEqual(p('/m/holiday_video.mp4'), { kind: 'film', title: 'holiday video', year: null });
  const e = p('/tv/The.Harbour.S02E05.Low.Tide.720p.WEB-DL.mkv');
  assert.equal(e.show, 'The Harbour'); assert.equal(e.season, 2); assert.equal(e.episode, 5); assert.equal(e.title, 'Low Tide');
  const f = p('/tv/Harbour Lights (2021)/Season 01/03 - Fog.mkv');
  assert.equal(f.show, 'Harbour Lights'); assert.equal(f.year, 2021); assert.equal(f.season, 1); assert.equal(f.episode, 3); assert.equal(f.title, 'Fog');
  assert.equal(p('/tv/Show 1x07.avi').episode, 7);
  assert.equal(p('/a/01 Song.flac').kind, 'music');
});
test('episodes queue in order and leave other shows out', () => {
  const files = ['/t/A.S01E10.mkv', '/t/A.S01E2.mkv', '/t/B.S01E03.mkv', '/t/A.S02E01.mkv', '/t/A.S01E02.srt'];
  assert.deepEqual(episodeQueue('/t/A.S01E2.mkv', files), ['/t/A.S01E2.mkv', '/t/A.S01E10.mkv', '/t/A.S02E01.mkv']);
  assert.deepEqual(episodeQueue('/t/Lecture 2.mp4', ['/t/Lecture 10.mp4', '/t/Lecture 2.mp4', '/t/party.mp4']), ['/t/Lecture 2.mp4', '/t/Lecture 10.mp4']);
  assert.deepEqual(episodeQueue('/t/Alien (1979).mkv', ['/t/Alien (1979).mkv', '/t/Aliens (1986).mkv']), ['/t/Alien (1979).mkv']);
});
test('subtitles: srt, vtt, ass and odd encodings', () => {
  const srt = '1\r\n00:00:01,500 --> 00:00:02,000\r\n<i>Hi</i> <font color="red">you</font>\r\nthere\r\n\r\n2\r\n00:01:00,000 --> 00:01:01,000\r\n<script>x</script>B\r\n';
  assert.deepEqual(parseSubtitles(srt), [{ s: 1.5, e: 2, t: '<i>Hi</i> you\nthere' }, { s: 60, e: 61, t: 'xB' }]);
  assert.deepEqual(parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000 line:0\nYo'), [{ s: 1, e: 2, t: 'Yo' }]);
  const ass = '[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:05.10,0:00:06.00,D,{\\i1}One{\\i0}, two\\Nthree';
  assert.deepEqual(parseSubtitles(ass), [{ s: 5.1, e: 6, t: '<i>One</i>, two\nthree' }]);
  assert.deepEqual(parseSubtitles(toSrt([{ s: 3599.9996, e: 3601, t: 'x' }])), [{ s: 3600, e: 3601, t: 'x' }]);
  assert.match(toVtt([{ s: 10, e: 12, t: 'x' }, { s: 1, e: 2, t: 'gone' }], -9), /00:00:01\.000 --> 00:00:03\.000\nx/);
  assert.equal(decodeText(Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0x66, 0xfc, 0x72, 0x20, 0x64, 0x69, 0x63, 0x68])), 'Grüße für dich');
});
const info = (over = {}) => ({ format: 'matroska,webm', video: { index: 0, codec: 'h264', pixFmt: 'yuv420p', width: 1920, height: 1080, fps: 25 }, audio: [{ index: 1, codec: 'aac', channels: 2 }, { index: 2, codec: 'ac3', channels: 6 }], subs: [], ...over });
test('the cheapest way to play is chosen', () => {
  assert.equal(decide(info()).mode, 'direct');
  assert.equal(decide(info(), { audio: 1 }).mode, 'remux');
  assert.equal(decide(info({ format: 'avi' })).mode, 'remux');
  const hevc = info({ video: { index: 0, codec: 'hevc', pixFmt: 'yuv420p10le', height: 2160, hdr: 'HDR10' } });
  assert.equal(decide(hevc).mode, 'transcode');
  assert.equal(decide(hevc, {}, { hevc: true, hevc10: true }).mode, 'direct');
  assert.equal(decide(hevc, { sdr: true }, { hevc: true, hevc10: true }).mode, 'transcode');
  assert.equal(decide(info(), { burn: 0 }).mode, 'transcode');
  assert.equal(decide(info(), { force: 'transcode' }).mode, 'transcode');
});
test('engine commands', () => {
  const args = streamArgs({ source: 'x', info: info(), plan: { mode: 'remux' }, start: 12, opts: { audio: 1, audioDelay: -0.5 }, inputFor: (s) => ['-i', s] }).join(' ');
  assert.match(args, /-ss 12\.000000 -i x -itsoffset -0\.500 -ss 12\.000000 -i x/); assert.match(args, /-map 0:0 -c:v copy/); assert.match(args, /-map 1:2 -c:a aac/);
  assert.equal(escapeFilterPath("C:\\My 'subs'\\a.srt").startsWith('C\\:/My '), true);
});
