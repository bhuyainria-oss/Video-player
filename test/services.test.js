import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import tls from 'node:tls';
import dgram from 'node:dgram';
import { execFileSync } from 'node:child_process';
import { writeFile, mkdir, readFile, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sample, H264, temp } from './helpers/media.js';

const dir = await temp(); const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const listen = (fn) => new Promise((r) => { const s = http.createServer(fn); s.listen(0, '127.0.0.1', () => r({ s, base: `http://127.0.0.1:${s.address().port}` })); });
const body = async (req) => { let b = ''; for await (const c of req) b += c; return b; };

// Stand-ins for the internet services. Must be set before the modules load.
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
let seen = [];
const web = await listen(async (req, res) => {
  seen.push(req.method + req.url); const json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  if (req.url.startsWith('/tv/singlesearch')) return json({ name: 'The Harbour', premiered: '2021-02-03', summary: '<p>Fog.</p>', image: { original: `${web.base}/p.jpg` }, url: 'u', _embedded: { episodes: [{ season: 1, number: 2, name: 'Low Tide', summary: '<b>x</b>' }] } });
  if (req.url.startsWith('/tmdb/search')) return json({ results: [{ id: 5, title: 'Night Train', release_date: '2019-01-01', overview: 'Rails.', poster_path: '/n.jpg' }] });
  if (req.url.endsWith('.jpg')) { res.setHeader('Content-Type', 'image/jpeg'); return res.end(JPG); }
  if (req.url.startsWith('/os/subtitles')) { if (req.headers['api-key'] !== 'good') return res.writeHead(403).end(); return json({ data: [{ attributes: { release: 'B', language: 'en', download_count: 9, files: [{ file_id: 2 }] } }, { attributes: { release: 'A', language: 'en', download_count: 1, moviehash_match: true, files: [{ file_id: 1 }] } }] }); }
  if (req.url === '/os/download') return json({ link: `${web.base}/s.srt` });
  if (req.url === '/s.srt') return res.end('1\n00:00:01,000 --> 00:00:02,000\nHi\n');
  if (req.url.startsWith('/cat/')) return readFile(path.join(dir, 'cat', req.url.slice(5))).then((b) => res.end(b), () => res.writeHead(404).end());
  res.writeHead(404).end();
});
Object.assign(process.env, { VESPEREEL_TVMAZE: `${web.base}/tv`, VESPEREEL_TMDB: `${web.base}/tmdb`, VESPEREEL_TMDB_IMG: web.base, VESPEREEL_OPENSUBTITLES: `${web.base}/os`, VESPEREEL_CATALOGUE: `${web.base}/cat/` });
const { Library } = await import('../src/main/library.js'); const { JsonStore } = await import('../src/main/store.js'); const { ArtCache } = await import('../src/main/frames.js');
const { enrich } = await import('../src/main/metadata.js'); const subs = await import('../src/main/subtitles.js'); const { Plugins } = await import('../src/main/plugins.js'); const { syncFolder } = await import('../src/main/sync.js');
const dlna = await import('../src/main/cast/dlna.js'); const cc = await import('../src/main/cast/chromecast.js'); const { Caster } = await import('../src/main/cast/index.js'); const { probe } = await import('../src/main/ffmpeg.js');
test.after(() => web.s.close());

test('library: scan, artwork, online details, removal', async () => {
  const films = path.join(dir, 'Films'); await mkdir(path.join(films, 'The Harbour', 'Season 1'), { recursive: true });
  const src = await sample(dir, 's.mp4', [...H264, '-c:a', 'aac'], 6);
  await cp(src, path.join(films, 'Night.Train.2019.1080p.mp4')); await cp(src, path.join(films, 'The Harbour', 'Season 1', '02.mp4')); await writeFile(path.join(films, 'broken.mkv'), 'nope');
  const lib = new Library(new JsonStore(path.join(dir, 'lib.json')), new ArtCache(path.join(dir, 'art'))); lib.store.data.folders.push(films); await lib.scan();
  const items = Object.values(lib.items); assert.equal(items.length, 3); const film = items.find((i) => i.title === 'Night Train'); assert.ok(film.frame && film.duration > 5 && film.fp.length === 16); assert.ok(items.find((i) => i.title === 'broken').broken);
  film.duration = 5400; const r = await enrich(lib, { tmdbKey: 'k' }); assert.deepEqual(r, { shows: 1, films: 1, missed: 0 });
  assert.equal(lib.store.data.shows['The Harbour'].episodes['1x2'].title, 'Low Tide'); assert.equal(film.summary, 'Rails.'); assert.ok(await lib.art.has(film.poster));
  const before = seen.length; await enrich(lib, { tmdbKey: 'k' }); assert.equal(seen.length, before, 'nothing is looked up twice');
  lib.removeFolder(films); assert.equal(Object.keys(lib.items).length, 0); lib.store.flush(); clearTimeout(lib.tell);
});
test('OpenSubtitles: best match first, clear message for a bad key', async () => {
  const r = await subs.searchOnline({ key: 'good', query: 'Night Train', hash: 'abc', languages: 'en' }); assert.deepEqual(r.map((x) => x.name), ['A', 'B']);
  await assert.rejects(subs.searchOnline({ key: 'bad', query: 'x' }), /did not accept the key/);
  const f = await subs.downloadOnline(1, 'good', path.join(dir, 'dl', 'a.srt')); assert.equal((await subs.readFileCues(f)).cues[0].t, 'Hi');
});
test('plugins: bundled, online with checksum, tampering refused', async () => {
  const code = 'vespereel.say("hi")'; const manifest = JSON.stringify({ id: 'extra', name: 'Extra', version: '1.0.0', can: ['control', 'root'] });
  const sum = (s) => createHash('sha256').update(s).digest('hex'); await mkdir(path.join(dir, 'cat', 'extra'), { recursive: true });
  await writeFile(path.join(dir, 'cat', 'extra', 'main.js'), code); await writeFile(path.join(dir, 'cat', 'extra', 'plugin.json'), manifest);
  const cat = (s) => writeFile(path.join(dir, 'cat', 'catalog.json'), JSON.stringify({ plugins: [{ id: 'extra', name: 'Extra', version: '1.0.0', files: { 'main.js': s, 'plugin.json': sum(manifest) } }] })); await cat(sum(code));
  const p = new Plugins({ bundled: path.join(root, 'plugins'), installed: path.join(dir, 'installed'), store: new JsonStore(path.join(dir, 'st.json')) });
  assert.ok((await p.catalogue()).plugins.some((x) => x.id === 'extra' && x.from === 'online')); const m = await p.install('extra'); assert.deepEqual(m.can, ['control']);
  assert.equal(await (await p.serve('plugin://extra/main.js')).text(), code); assert.match((await p.serve('plugin://extra/')).headers.get('content-security-policy'), /default-src 'none'/); assert.equal((await p.serve('plugin://extra/../../st.json')).status, 404);
  await p.remove('extra'); await cat(sum('other')); await assert.rejects(p.install('extra'), /does not match/); await assert.rejects(p.install('../x'), /invalid/); assert.equal((await p.list()).length, 0); p.store.flush();
});
test('progress follows a film between two computers, newest wins', async () => {
  const d = path.join(dir, 'sync'); const k = 'a'.repeat(16); const A = { [k]: { t: 10, at: 1 } }, B = { [k]: { t: 50, at: 2 }, 'not a key': { at: 9 } };
  await syncFolder(d, 'aaaa', A, {}); await syncFolder(d, 'bbbb', B, {}); assert.equal(await syncFolder(d, 'aaaa', A, {}), 1); assert.equal(A[k].t, 50); assert.equal(A['not a key'], undefined);
  await syncFolder(d, 'bbbb', B, {}); assert.equal(B[k].t, 50);
});

const wait = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 60)); } };
test('casting to a DLNA TV', async () => {
  const calls = []; let uri = '';
  const tv = await listen(async (req, res) => {
    if (req.url === '/desc.xml') return res.end(`<root><device><friendlyName>Living &amp; room</friendlyName><UDN>uuid:1</UDN><serviceList><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/av</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service></serviceList></device></root>`);
    const a = /#(\w+)"/.exec(req.headers.soapaction)[1]; const b = await body(req); calls.push(a); if (a === 'SetAVTransportURI') uri = /<CurrentURI>(.*?)<\/CurrentURI>/.exec(b)[1]; if (a === 'Seek') calls.push(/<Target>(.*?)</.exec(b)[1]);
    res.end(`<s:Envelope><s:Body><RelTime>0:01:05</RelTime><CurrentTransportState>PLAYING</CurrentTransportState></s:Body></s:Envelope>`);
  });
  const ssdp = dgram.createSocket('udp4'); await new Promise((r) => ssdp.bind(0, '127.0.0.1', r)); ssdp.on('message', (m, from) => { if (/MediaRenderer/.test(m)) ssdp.send(`HTTP/1.1 200 OK\r\nLOCATION: ${tv.base}/desc.xml\r\n\r\n`, from.port, from.address); });
  const found = []; await dlna.discover((d) => found.push(d), { wait: 1200, port: ssdp.address().port, address: '127.0.0.1' }); ssdp.close(); assert.equal(found.length, 1); assert.equal(found[0].name, 'Living & room');
  const notes = []; const c = new Caster((n, v) => notes.push([n, v])); c.devices.set(found[0].id, found[0]);
  const file = await sample(dir, 'cast.mkv', [...H264, '-c:a', 'ac3'], 8); const m = { source: file, info: await probe(file), title: 'A < B' };
  const r = await c.start('uuid:1', m, { time: 2 }); assert.equal(r.converting, true);
  const got = path.join(dir, 'tv.mp4'); await writeFile(got, Buffer.from(await (await fetch(uri)).arrayBuffer())); const p = await probe(got); assert.equal(p.video.codec, 'h264'); assert.equal(p.audio[0].codec, 'aac'); assert.ok(p.duration > 5);
  const s = await wait(() => notes.find(([n]) => n === 'cast.status')); assert.equal(s[1].time, 67); assert.equal(s[1].state, 'playing'); await c.control('pause'); assert.ok(calls.includes('Pause')); await c.control('volume', 0.4); assert.ok(calls.includes('SetVolume')); await c.stop();
  const direct = path.join(dir, 's.mp4'); assert.equal((await c.start('uuid:1', { source: direct, info: await probe(direct), title: 'x' })).converting, false); assert.ok(Math.abs(Buffer.from(await (await fetch(uri)).arrayBuffer()).length - (await readFile(direct)).length) === 0); await c.control('seek', 65); assert.ok(calls.includes('00:01:05')); await c.stop(); tv.s.close();
});
test('casting to a Chromecast', async (t) => {
  try { execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=cast'], { stdio: 'ignore' }); } catch { return t.skip('openssl is not installed'); }
  const got = []; let state = 'PLAYING';
  const tv = tls.createServer({ key: await readFile(path.join(dir, 'k.pem')), cert: await readFile(path.join(dir, 'c.pem')) }, (sock) => {
    let buf = Buffer.alloc(0); sock.on('error', () => {}); const say = (m, p) => sock.write(cc.encode({ source: m.dest, dest: m.source, ns: m.ns, payload: JSON.stringify(p) }));
    sock.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) { const n = buf.readUInt32BE(0); const m = cc.decode(buf.subarray(4, 4 + n)); buf = buf.subarray(4 + n); const p = JSON.parse(m.payload); got.push(p);
      if (p.type === 'LAUNCH') { say(m, { type: 'RECEIVER_STATUS', requestId: 0, status: {} }); setTimeout(() => say(m, { type: 'RECEIVER_STATUS', requestId: p.requestId, status: { applications: [{ appId: 'CC1AD845', transportId: 'web-1' }] } }), 50); }
      if (p.type === 'PAUSE') state = 'PAUSED'; if (['LOAD', 'PLAY', 'PAUSE', 'GET_STATUS', 'STOP', 'SEEK'].includes(p.type)) say(m, { type: 'MEDIA_STATUS', requestId: p.requestId, status: [{ mediaSessionId: 7, playerState: state, currentTime: 3 }] }); } });
  }); await new Promise((r) => tv.listen(0, '127.0.0.1', r));
  const notes = []; const c = new Caster((n, v) => notes.push([n, v])); c.devices.set('cc', { id: 'cc', name: 'TV', kind: 'chromecast', host: '127.0.0.1', port: tv.address().port }); const file = path.join(dir, 's.mp4');
  await c.start('cc', { source: file, info: await probe(file), title: 'Film' }, { time: 2, cues: [{ s: 1, e: 3, t: 'Hallo' }], cuesFile: 'x' }); const load = got.find((p) => p.type === 'LOAD');
  assert.match(await (await fetch(load.media.tracks[0].trackContentId)).text(), /Hallo/); await c.control('pause'); await wait(() => notes.find(([, v]) => v?.state === 'paused')); assert.ok(got.some((p) => p.type === 'PAUSE' && p.mediaSessionId === 7)); await c.stop(); tv.close();
});
