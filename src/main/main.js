import { app, BrowserWindow, ipcMain, dialog, protocol, shell, Menu, powerSaveBlocker, nativeTheme, desktopCapturer, session, safeStorage, systemPreferences } from 'electron';
import { readFile, access, stat, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JsonStore } from './store.js';
import { probe, killAll, inputArgs, engineCaps, FFMPEG } from './ffmpeg.js';
import { decide, streamArgs } from './plan.js';
import { MediaServer } from './media-server.js';
import { Library, idOf } from './library.js';
import { ArtCache, frameAt, paletteOf, detectBars, coverArt } from './frames.js';
import { fingerprint } from './fingerprint.js';
import { parseName, episodeQueue, VIDEO_EXT, AUDIO_EXT, SUB_EXT, ext, naturalSort } from './parse-name.js';
import * as subs from './subtitles.js';
import { enrich } from './metadata.js';
import { Caster } from './cast/index.js';
import { Tools, FORMATS } from './tools.js';
import { Plugins } from './plugins.js';
import { Captions } from './captions.js';
import { resolveLink } from './links.js';
import { WebHelper } from './web-helper.js';
import { targets, usage, translateLines } from './translate.js';
import { Translator } from './translator.js';
import { captionPlan, listener, LOCAL } from '../shared/languages.js';
import { tidyRolling, parseSubtitles } from './subtitle-parse.js';
import { syncFolder } from './sync.js';
import { DEFAULTS, clean } from '../shared/settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const ORIGIN = 'app://vespereel';
if (process.env.VESPEREEL_HOME) app.setPath('userData', process.env.VESPEREEL_HOME);
app.setName('Vespereel');
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  { scheme: 'plugin', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport');
app.commandLine.appendSwitch('disable-component-update'); // the app only goes online when the person asks it to

// A player needs no spelling dictionary, and fetching one would be a connection nobody asked for.
app.on('session-created', (s) => { s.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/'); s.setSpellCheckerLanguages([]); s.setSpellCheckerEnabled(false); });

const data = (f) => path.join(app.getPath('userData'), f);
let win; let settings; let state; let library; let art; let server; let caster; let tools; let plugins; let captions, translator; let web;
const media = new Map(); let playerCaps = {}; let waitingFiles = []; let ready = false; let blocker = null; let miniFrom = null;
const notify = (name, value) => { if (win && !win.isDestroyed()) win.webContents.send('event', name, value); };

const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', wasm: 'application/wasm', json: 'application/json' };
const contentType = (e) => (/^(html|js|mjs|css|json|svg)$/.test(e) ? `${MIME[e]}; charset=utf-8` : MIME[e] ?? 'application/octet-stream');
const CSP = () => ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", `media-src blob: http://127.0.0.1:${server.port}`, `connect-src 'self' blob: data: http://127.0.0.1:${server.port}`, "worker-src 'self' blob:", 'frame-src plugin:', "base-uri 'none'", "form-action 'none'"].join('; ');
// The styled-subtitle renderer builds its bindings at run time, so only that worker may do so.
const WORKER_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self' blob: data:; font-src 'self' data:";
async function serveApp(req) {
  const { pathname } = new URL(req.url); const p = decodeURIComponent(pathname);
  if (p.startsWith('/art/')) { try { return new Response(await art.get(p.slice(5)), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=600' } }); } catch { return new Response(null, { status: 404 }); } }
  const map = [['/shared/', path.join(root, 'src/shared')], ['/lib/jassub/', path.join(root, 'node_modules/jassub/dist')], ['/lib/sofia/', path.join(root, 'node_modules/@fontsource-variable/sofia-sans/files')], ['/lib/sofia-condensed/', path.join(root, 'node_modules/@fontsource-variable/sofia-sans-extra-condensed/files')], ['/', path.join(root, 'src/renderer')]];
  const [prefix, dir] = map.find(([k]) => p.startsWith(k)); const file = path.join(dir, p === '/' ? 'index.html' : p.slice(prefix.length));
  if (!file.startsWith(dir)) return new Response(null, { status: 403 });
  try { return new Response(await readFile(file), { headers: { 'Content-Type': contentType(ext(file)), 'Content-Security-Policy': p === '/lib/jassub/jassub-worker.js' ? WORKER_CSP : CSP(), 'X-Content-Type-Options': 'nosniff' } }); } catch { return new Response(null, { status: 404 }); }
}

// Settings. Keys for online services are stored encrypted where the system allows it.
const SECRETS = new Set(['osKey', 'tmdbKey', 'deeplKey']);
const seal = (v) => (v && safeStorage.isEncryptionAvailable() ? { sealed: safeStorage.encryptString(v).toString('base64') } : v);
const unseal = (v) => { if (!v?.sealed) return typeof v === 'string' ? v : ''; try { return safeStorage.decryptString(Buffer.from(v.sealed, 'base64')); } catch { return ''; } };
const setting = (k) => (SECRETS.has(k) ? unseal(settings.get(k)) : settings.get(k));
const allSettings = () => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, setting(k)]));
const saveDir = () => setting('saveDir') || path.join(app.getPath('videos'), 'Vespereel');

const need = (id) => { const m = media.get(id); if (!m) throw new Error('That file is no longer open.'); return m; };
const publicMedia = (m) => ({ id: m.id, path: m.path, url: m.path ? null : m.source.path, title: m.title, subtitle: m.subtitle, kind: m.kind, show: m.show, season: m.season, episode: m.episode, fp: m.fp, info: m.info, chapters: m.chapters, live: m.live, art: m.art });

async function openMedia(input) {
  let source = input; let file = null; let link = {};
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(input) && !/^file:/i.test(input)) { link = await resolveLink(input, { helper: web, height: setting('webHeight'), languages: [...setting('subLang').split(/[,\s]+/), setting('capShow')].filter(Boolean).map((x) => x.slice(0, 2).toLowerCase()) }); }
  else { file = /^file:/i.test(input) ? fileURLToPath(input) : path.resolve(input); source = file; await access(file).catch(() => { throw new Error('The file could not be found. It may have been moved, or its drive is not connected.'); }); }
  const id = idOf(file ?? input); const old = media.get(id);
  if (old && file) return publicMedia(old);
  let info;
  for (const c of link.candidates ?? []) { info = await probe(c.source).catch(() => null); if (info && (info.video || info.audio.length)) { source = c.source; link.extraAudio = c.extraAudio; break; } info = null; }
  if (!info) try { if (link.candidates) throw new Error('none'); info = await probe(source); } catch { throw new Error(file ? 'This file could not be read. It may be damaged, or not a video or sound file.' : 'The link did not lead to a video that can be played.'); }
  if (!info.video && !info.audio.length) throw new Error('There is no picture or sound in this file.');
  const lib = library.items[id]; const name = lib ?? (file ? parseName(file) : { kind: 'link', title: link.title });
  const m = { ...name, id, path: file, source, info, extraAudio: link.extraAudio ?? null, live: link.live || !info.duration, webSubs: (link.subs ?? []).map((x, i) => ({ ...x, key: `web:${i}` })), by: link.by, chapters: (link.chapters?.length ? link.chapters : info.chapters), fp: file ? await fingerprint(file) : idOf(input), link: file ? null : input };
  if (name.kind === 'episode') { const ep = library.store.data.shows[name.show]?.episodes?.[`${name.season}x${name.episode}`]; m.title = ep?.title ?? name.title; m.subtitle = `${name.show}, season ${name.season}, episode ${name.episode}`; }
  else m.subtitle = name.kind === 'link' ? (link.by || (/^https?:/.test(input) ? new URL(input).hostname.replace(/^www\./, '') : '')) : name.kind === 'music' ? (info.artist ?? '') : name.year ? String(name.year) : '';
  if (name.kind === 'music' && info.title) m.title = info.title;
  if (!info.video && info.cover && file) { m.art = `cover-${id}.jpg`; if (!(await art.has(m.art))) await art.put(m.art, await coverArt(file)).catch(() => { m.art = null; }); }
  media.set(id, m); if (media.size > 40) media.delete(media.keys().next().value);
  return publicMedia(m);
}
/** Addresses from websites expire. This asks the page for a new one, for the picture and the sound alike. */
function renewLink(m) {
  if (!m.link) return Promise.resolve(null); if (m.renewing && Date.now() - m.renewed < 20000) return m.renewing; m.renewed = Date.now();
  return (m.renewing = resolveLink(m.link, { helper: web, height: setting('webHeight') }).then((l) => { const c = l.candidates?.[0]; if (!c) return null; m.source = c.source; m.extraAudio = c.extraAudio ?? null; return m.extraAudio ?? m.source; }));
}
const subDir = (m) => data(`cache/subs/${m.fp}`);
function extraction(m) { m.extracting ??= (async () => { const dir = subDir(m); if (!(await access(path.join(dir, 'done')).then(() => true, () => false))) { await subs.extractEmbedded(m.source, m.info, dir); await (await import('node:fs/promises')).writeFile(path.join(dir, 'done'), ''); } })().catch((e) => { m.extracting = null; throw e; }); return m.extracting; }
async function subtitleText(m, key) {
  if (key.startsWith('in:')) { const n = +key.slice(3); await extraction(m); return subs.readEmbedded(subDir(m), n, m.info.subs[n].codec); }
  if (key.startsWith('web:')) { const t = m.webSubs[+key.slice(4)]; const res = await fetch(t.url, { headers: m.source.headers, signal: AbortSignal.timeout(20000) }); if (!res.ok) throw new Error('These subtitles could not be loaded.'); return { cues: tidyRolling(parseSubtitles(await res.text())), ass: null }; }
  return subs.readFileCues(key.slice(5));
}
const syncNow = async () => { const dir = setting('syncDir'); if (!dir) return 0; const n = await syncFolder(dir, state.data.device, state.data.progress, state.data.bookmarks); if (n) { state.touch(); notify('progress', state.data.progress); } return n; };

const FILTERS = [{ name: 'Video and music', extensions: [...VIDEO_EXT, ...AUDIO_EXT] }, { name: 'All files', extensions: ['*'] }];
const pick = async (opts) => { const r = await dialog.showOpenDialog(win, opts); return r.canceled ? [] : r.filePaths; };

const api = {
  'app.start': async (caps) => {
    playerCaps = caps; ready = true; const files = waitingFiles; waitingFiles = [];
    return { version: app.getVersion(), platform: process.platform, settings: allSettings(), library: library.snapshot(), progress: state.data.progress, bookmarks: state.data.bookmarks, history: state.data.history, playlists: state.data.playlists, session: state.data.session, saveDir: saveDir(), formats: Object.fromEntries(Object.entries(FORMATS).map(([k, f]) => [k, { label: f.label, video: !!f.video }])), files };
  },
  'app.engine': async () => ({ ...(await engineCaps()), path: FFMPEG }),
  'app.session': (s) => { state.set('session', s); },
  'app.external': (url) => { if (/^https:\/\//.test(url)) return shell.openExternal(url); },
  'settings.set': (key, value) => {
    const v = clean(key, value); if (v === undefined) throw new Error('Unknown setting.');
    settings.set(key, SECRETS.has(key) ? seal(v) : v);
    if (key === 'theme') nativeTheme.themeSource = v === 'dusk' ? 'dark' : v === 'dawn' ? 'light' : 'system';
    if (key === 'syncDir' && v) syncNow().catch(() => {});
    return setting(key);
  },
  'settings.reset': () => { for (const [k, v] of Object.entries(DEFAULTS)) settings.data[k] = structuredClone(v); settings.touch(); return allSettings(); },

  'win.full': (on) => { win.setFullScreen(on ?? !win.isFullScreen()); return win.isFullScreen(); },
  'win.top': (on) => { win.setAlwaysOnTop(!!on, 'floating'); return win.isAlwaysOnTop(); },
  'win.mini': (on, aspect = 16 / 9) => {
    if (on && !miniFrom) {
      if (win.isFullScreen()) win.setFullScreen(false);
      miniFrom = { bounds: win.getBounds(), max: win.isMaximized(), top: win.isAlwaysOnTop() }; if (miniFrom.max) win.unmaximize();
      win.setMinimumSize(240, 135); const w = 440; const h = Math.round(w / Math.min(2.4, Math.max(0.6, aspect))); win.setSize(w, h, true); win.setAlwaysOnTop(true, 'floating');
      if (process.platform === 'darwin') { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); win.setWindowButtonVisibility(false); }
    } else if (!on && miniFrom) {
      const from = miniFrom; miniFrom = null; win.setAlwaysOnTop(from.top); win.setMinimumSize(720, 460); win.setBounds(from.bounds, true); if (from.max) win.maximize();
      if (process.platform === 'darwin') { win.setVisibleOnAllWorkspaces(false, { skipTransformProcessType: true }); win.setWindowButtonVisibility(true); }
    }
    return !!miniFrom;
  },
  'win.fit': (w, h) => { if (win.isFullScreen() || win.isMaximized()) return; win.setContentSize(Math.max(720, Math.round(w)), Math.max(460, Math.round(h)), true); },
  'win.bar': (color, symbolColor) => { if (process.platform === 'win32') win.setTitleBarOverlay({ color, symbolColor, height: 44 }); },
  'win.awake': (on) => { if (on && blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep'); else if (!on && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; } },

  'pick.files': () => pick({ properties: ['openFile', 'multiSelections'], filters: FILTERS }),
  'pick.folder': async () => (await pick({ properties: ['openDirectory', 'createDirectory'] }))[0] ?? null,
  'pick.subtitle': async (near) => (await pick({ properties: ['openFile'], defaultPath: near ? path.dirname(near) : undefined, filters: [{ name: 'Subtitles', extensions: [...SUB_EXT] }] }))[0] ?? null,
  'pick.playlist': async () => { const f = (await pick({ properties: ['openFile'], filters: [{ name: 'Playlists', extensions: ['m3u', 'm3u8', 'pls'] }] }))[0]; return f ? readPlaylist(f) : []; },

  'queue.around': async (file) => { const dir = path.dirname(file); const near = (await readdir(dir)).map((f) => path.join(dir, f)); const me = library.items[idOf(file)];
    const pool = me?.kind === 'episode' ? [...new Set([...near, ...Object.values(library.items).filter((i) => i.show === me.show).map((i) => i.path)])] : near; return episodeQueue(file, pool).map(describePath); },
  'queue.expand': async (paths) => { const out = []; for (const p of paths) { if (/^[a-z][a-z0-9+.-]+:\/\//i.test(p)) { out.push({ path: p, title: p }); continue; } const st = await stat(p).catch(() => null); if (st?.isDirectory()) out.push(...(await library.walk(p)).sort(naturalSort).map(describePath)); else if (['m3u', 'pls'].includes(ext(p))) out.push(...await readPlaylist(p)); else if (st) out.push(describePath(p)); } return out; },

  'media.open': (input) => openMedia(input),
  'media.plan': (id, opts) => decide(need(id).info, { ...opts, remote: !need(id).path, extraAudio: need(id).extraAudio }, playerCaps),
  'media.stream': async (id, opts = {}) => {
    const m = need(id); const caps = await engineCaps(); if (m.streamId) server.dropStream(m.streamId);
    const auto = caps.encoder === 'libx264' && m.info.video?.height > 1080 ? 1080 : 0;
    const o = { audio: opts.audio ?? 0, burn: opts.burn ?? undefined, force: opts.force, audioDelay: Number(opts.audioDelay) || 0, sdr: setting('hdr') === 'sdr', deinterlace: setting('deinterlace'), remote: !m.path, extraAudio: m.extraAudio ?? undefined };
    if (opts.renew) { await renewLink(m).catch(() => {}); if (m.extraAudio) o.extraAudio = m.extraAudio; }
    const plan = decide(m.info, o, playerCaps);
    if (plan.mode === 'direct') return { mode: 'direct', why: '', url: server.url('file', server.addFile(m.id, m.path)) };
    o.maxHeight = setting('convertLimit') || auto || undefined;
    const time = Math.max(0, Number(opts.t) || 0);
    m.streamId = server.addStream(streamArgs({ source: m.source, info: m.info, plan, start: m.live ? 0 : time, opts: o, caps, inputFor: inputArgs }));
    return { mode: plan.mode, why: plan.why, url: server.url('stream', m.streamId), encoder: plan.mode === 'transcode' ? caps.encoder : null };
  },
  'media.streamError': (id) => server.streams.get(need(id).streamId)?.error ?? '',
  'media.thumb': async (id, t) => {
    const m = need(id); if (!m.info.video || !m.path) return null; const step = Math.max(2, m.info.duration / 300); const slot = Math.round(t / step);
    m.thumbs ??= new Map(); if (m.thumbs.has(slot)) return m.thumbs.get(slot);
    m.thumbStop?.abort(); m.thumbStop = new AbortController();
    const jpg = await frameAt(m.source, m.info, Math.min(slot * step, m.info.duration - 0.5), { width: 240, signal: m.thumbStop.signal }).catch(() => null);
    if (!jpg) return null; const url = `data:image/jpeg;base64,${jpg.toString('base64')}`; m.thumbs.set(slot, url); return url;
  },
  'media.palette': async (id) => { const m = need(id); if (!m.info.video || !m.path || m.info.duration < 5) return null; for (const x of media.values()) if (x !== m) x.paletteStop?.abort(); m.paletteStop = new AbortController(); const p = await art.json(`palette-${m.fp}.json`, () => paletteOf(m.source, m.info, { signal: m.paletteStop.signal })); if (p) { state.data.palettes[m.fp] = p; state.touch(); } return p; },
  'media.palettes': () => state.data.palettes,
  'media.bars': async (id) => { const m = need(id); m.bars ??= detectBars(m.source, m.info); return m.bars; },
  'media.reveal': (p) => { if (typeof p === 'string') shell.showItemInFolder(path.resolve(p)); },

  'subs.list': async (id) => { const m = need(id); return [...m.info.subs.map((s) => ({ key: `in:${s.n}`, ...s })), ...(m.path ? await subs.besideFile(m.path) : []), ...(m.webSubs ?? []).map((t) => ({ key: t.key, lang: t.lang, title: t.title, codec: 'vtt', image: false })), ...(m.moreSubs ?? [])]; },
  'subs.add': (id, file) => { const m = need(id); const t = { key: `file:${file}`, path: file, codec: ext(file), lang: null, title: path.basename(file), image: false }; m.moreSubs = [...(m.moreSubs ?? []).filter((x) => x.key !== t.key), t]; return t; },
  'subs.load': async (id, key) => subtitleText(need(id), key),
  'subs.fonts': async (id) => { const m = need(id); m.fonts ??= m.info.fonts ? subs.embeddedFonts(m.source, app.getPath('temp')) : Promise.resolve([]); return (await m.fonts).map((b) => new Uint8Array(b)); },
  'subs.search': async (id, { query, languages }) => { const key = setting('osKey'); if (!key) throw Object.assign(new Error('Add an OpenSubtitles key in Settings to search.'), { code: 'NEEDS_KEY' }); const m = need(id); return subs.searchOnline({ key, languages, hash: m.path ? m.fp : null, query: query || m.show || m.title, season: m.season, episode: m.episode }); },
  'subs.download': async (id, { fileId, lang }) => { const m = need(id); const stem = m.path ? path.basename(m.path, path.extname(m.path)) : m.title; const file = await subs.downloadOnline(fileId, setting('osKey'), data(`cache/online-subs/${m.fp}/${stem.replace(/[^\w .-]/g, '_')}.${lang}.${fileId}.srt`)); const t = api['subs.add'](id, file); t.lang = lang; return t; },
  'subs.save': async (id, cues, tag) => { const m = need(id); const r = await dialog.showSaveDialog(win, { defaultPath: path.join(m.path ? path.dirname(m.path) : saveDir(), `${m.path ? path.basename(m.path, path.extname(m.path)) : m.title}.${tag}.srt`), filters: [{ name: 'Subtitles', extensions: ['srt'] }] }); return r.canceled ? null : subs.saveCues(r.filePath, cues); },

  'progress.set': (fp, p) => { state.data.progress[fp] = { ...state.data.progress[fp], ...p, at: Date.now() }; state.touch(); },
  'progress.clear': (fp) => { state.data.progress[fp] = { t: 0, d: 0, cleared: true, at: Date.now() }; state.touch(); return state.data.progress; },
  'history.add': (h) => { state.data.history = [{ ...h, at: Date.now() }, ...state.data.history.filter((x) => x.fp !== h.fp)].slice(0, 300); state.touch(); return state.data.history; },
  'history.clear': () => { state.data.history = []; state.touch(); return []; },
  'bookmarks.set': (fp, list) => { state.data.bookmarks[fp] = { list, at: Date.now() }; state.touch(); return state.data.bookmarks; },
  'playlists.set': (all) => { state.set('playlists', all); },
  'playlists.export': async (name, items) => { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(saveDir(), `${name}.m3u8`), filters: [{ name: 'Playlist', extensions: ['m3u8'] }] }); if (r.canceled) return null; await (await import('node:fs/promises')).writeFile(r.filePath, `#EXTM3U\n${items.map((i) => `#EXTINF:-1,${i.title}\n${i.path}`).join('\n')}\n`); return r.filePath; },

  'library.addFolder': async () => { const d = await api['pick.folder'](); if (d) library.addFolder(d).catch(() => {}); return d; },
  'library.addPath': (d) => { library.addFolder(d).catch(() => {}); },
  'library.removeFolder': (d) => { library.removeFolder(d); },
  'library.scan': () => { library.scan().catch(() => {}); },
  'library.enrich': () => enrich(library, { tmdbKey: setting('tmdbKey') }, (done, total) => notify('library.enrich', { done, total })),

  'cast.scan': () => caster.scan(),
  'cast.start': async (id, device, { time, audio, sub }) => { const m = need(id); let cues = null; let cuesFile = null; if (sub) { cues = sub.cues; cuesFile = data('cache/cast.srt'); await (await import('node:fs/promises')).mkdir(data('cache'), { recursive: true }); await subs.saveCues(cuesFile, cues); } return caster.start(device, m, { time, audio, cues, cuesFile }); },
  'cast.control': (what, value) => caster.control(what, value),
  'cast.stop': () => caster.stop(),

  'tools.shot': (id, t) => tools.screenshot(need(id), t, saveDir(), setting('shotFormat') === 'png'),
  'tools.convert': (id, o) => tools.convert(need(id), { ...o, dir: saveDir() }),
  'tools.sheet': (id) => tools.contactSheet(need(id), saveDir()),
  'tools.cancel': (id) => tools.cancel(id),
  'tools.saveRecording': (bytes) => tools.saveRecording(bytes, saveDir()),
  'tools.screens': async () => { if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') === 'denied') throw new Error('Allow Vespereel to record the screen in System Settings, under Privacy and Security.'); return (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } })).map((s) => ({ id: s.id, name: s.name, picture: s.thumbnail.toDataURL() })); },
  'tools.captureId': (id) => { captureId = id; },

  'plugins.list': () => plugins.list(),
  'plugins.catalogue': (online) => plugins.catalogue(online),
  'plugins.install': (id) => plugins.install(id),
  'plugins.remove': (id) => plugins.remove(id),
  'plugins.enable': (id, on) => plugins.enable(id, on),
  'plugins.data': (id) => plugins.data(id),
  'plugins.save': (id, d) => plugins.save(id, d),
  'plugins.export': async (name, text) => { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(saveDir(), name.replace(/[^\w .-]/g, '_')) }); if (r.canceled) return null; await (await import('node:fs/promises')).writeFile(r.filePath, String(text)); return r.filePath; },

  'captions.models': () => captions.models(),
  'captions.download': (id) => captions.download(id),
  'captions.remove': (id) => { if (id === 'translate') translator.stop(); return captions.remove(id); },
  'captions.start': async (id, o) => { const m = need(id); const plan = captionPlan({ ...o, quality: setting('capModel'), translator: setting('translator') }); if (plan.problem) throw new Error('These languages cannot be combined yet.'); captions.start({ source: m.extraAudio ?? m.source, info: m.extraAudio ? { audio: [{ index: 0 }], duration: m.live ? 0 : m.info.duration } : { ...m.info, duration: m.live ? 0 : m.info.duration }, audio: m.extraAudio ? 0 : o.audio, from: o.from, round: o.round, steps: await Promise.all(plan.steps.map(async (x) => { if (!x.model || x.language || !o.known) return x; const model = listener(o.known, x.model); return { ...x, language: o.known, model: (await captions.has(model)) ? model : x.model }; })), renew: () => renewLink(m) }); return plan; },
  'translate.targets': () => { if (setting('translator') === 'local') return Object.keys(LOCAL).map((code) => ({ code })); if (!setting('deeplKey')) throw Object.assign(new Error('Add your DeepL key in Settings, or translate on this computer.'), { code: 'NEEDS_DEEPL' }); return targets(setting('deeplKey')); },
  'translate.usage': () => (setting('translator') === 'local' ? null : usage(setting('deeplKey'))),
  'translate.lines': async (lines, o) => { if (setting('translator') === 'deepl') return translateLines(lines, { ...o, key: setting('deeplKey') }); if (!(await captions.has('translate'))) throw Object.assign(new Error('The translator is not downloaded yet.'), { code: 'NEEDS_MODEL' }); return translator.lines(lines, o); },
  'web.status': () => web.status(), 'web.install': () => web.install(), 'web.remove': () => web.remove(),
  'captions.at': (t) => captions.at(t),
  'captions.wait': (on) => captions.wait(on),
  'captions.stop': () => captions.stop(),
  'sync.now': () => syncNow(),
};
let captureId = null;
const describePath = (p) => { const it = library.items[idOf(p)] ?? parseName(p); return { path: p, title: it.title, show: it.show, season: it.season, episode: it.episode, kind: it.kind, duration: it.duration, frame: it.frame, fp: it.fp }; };
async function readPlaylist(file) {
  const text = await readFile(file, 'utf8'); const dir = path.dirname(file); let title = null; const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); const inf = /^#EXTINF:[^,]*,(.*)$/.exec(line); if (inf) { title = inf[1]; continue; }
    const entry = /^File\d+=(.+)$/i.exec(line)?.[1] ?? (line && !/^[#[]|^\w+=/.test(line) ? line : null); if (!entry) continue;
    const url = /^[a-z][a-z0-9+.-]+:\/\//i.test(entry) && !/^file:/i.test(entry);
    out.push(url ? { path: entry, title: title || entry } : { ...describePath(/^file:/i.test(entry) ? fileURLToPath(entry) : path.resolve(dir, entry)), ...(title ? { title } : {}) }); title = null;
  }
  return out;
}

function openFromSystem(files) {
  const good = files.filter((f) => typeof f === 'string' && !f.startsWith('-')); if (!good.length) return;
  if (ready) { notify('open', good); if (win?.isMinimized()) win.restore(); win?.focus(); } else waitingFiles.push(...good);
}
const fromArgs = (argv, cwd = process.cwd()) => argv.slice(1).filter((a) => !a.startsWith('-') && a !== '.' && path.resolve(cwd, a) !== root).map((a) => (/^[a-z][a-z0-9+.-]+:\/\//i.test(a) ? a : path.resolve(cwd, a)));

function createWindow() {
  const b = state.data.bounds ?? { width: 1240, height: 780 }; const mac = process.platform === 'darwin';
  win = new BrowserWindow({ ...b, minWidth: 720, minHeight: 460, show: false, backgroundColor: '#2a3242', title: 'Vespereel', icon: path.join(root, 'build/icon.png'),
    titleBarStyle: mac ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 16, y: 15 }, titleBarOverlay: mac ? undefined : { color: '#2a3242', symbolColor: '#e9e4e1', height: 44 },
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false } });
  win.once('ready-to-show', () => { win.show(); if (state.data.maximized) win.maximize(); });
  const remember = () => { if (miniFrom || win.isFullScreen()) return; state.data.maximized = win.isMaximized(); if (!win.isMaximized()) state.data.bounds = win.getBounds(); state.touch(); };
  win.on('resize', remember); win.on('move', remember);
  win.on('enter-full-screen', () => notify('win.full', true)); win.on('leave-full-screen', () => notify('win.full', false));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.on('closed', () => { win = null; ready = false; });
  win.loadURL(`${ORIGIN}/`);
}
function menu() {
  const mac = process.platform === 'darwin'; // On a Mac, menu shortcuts always fire, even while typing. Plain keys are left to the window, which knows when someone is typing.
  const act = (label, id, accelerator) => ({ label, accelerator: mac && !/\+/.test(accelerator ?? '') ? undefined : accelerator, registerAccelerator: false, click: () => notify('action', id) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ label: 'Vespereel', submenu: [{ role: 'about' }, { type: 'separator' }, act('Settings…', 'settings', 'Cmd+,'), { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [act('Open file…', 'open', 'CmdOrCtrl+O'), act('Open link…', 'openLink', 'CmdOrCtrl+U'), { type: 'separator' }, act('Take screenshot', 'shot'), act('Convert or save a clip…', 'convert'), { type: 'separator' }, { role: mac ? 'close' : 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Playback', submenu: [act('Play or pause', 'play', 'Space'), act('Skip back', 'back', 'Left'), act('Skip forward', 'forward', 'Right'), act('Previous', 'previous'), act('Next', 'next'), { type: 'separator' }, act('Faster', 'faster'), act('Slower', 'slower'), act('Normal speed', 'speedReset')] },
    { label: 'View', submenu: [act('Library', 'home'), act('Queue panel', 'left'), act('Adjust panel', 'right'), { type: 'separator' }, act('Mini player', 'mini'), act('Full screen', 'fullscreen'), ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }])] },
    { role: 'windowMenu' },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv, cwd) => { openFromSystem(fromArgs(argv, cwd)); win?.focus(); });
  app.on('open-file', (e, f) => { e.preventDefault(); openFromSystem([f]); });
  waitingFiles.push(...fromArgs(process.argv));
  app.whenReady().then(async () => {
    settings = new JsonStore(data('settings.json'), DEFAULTS);
    state = new JsonStore(data('state.json'), { device: randomUUID().slice(0, 8), progress: {}, bookmarks: {}, history: [], playlists: {}, palettes: {}, session: null });
    if (!state.data.saved) { state.data.saved = true; state.flush(); }
    art = new ArtCache(data('cache/art')); library = new Library(new JsonStore(data('library.json')), art); library.on('change', () => notify('library', library.snapshot()));
    library.on('scanned', () => { if (setting('online')) enrich(library, { tmdbKey: setting('tmdbKey') }, (done, total) => notify('library.enrich', { done, total })).catch(() => {}); });
    server = await new MediaServer({ origin: ORIGIN }).listen();
    caster = new Caster(notify); tools = new Tools(notify); captions = new Captions(data('speech'), notify); translator = new Translator(() => captions.folder('translate')); web = new WebHelper(data('helpers'), { notify, custom: () => setting('ytdlp') });
    plugins = new Plugins({ bundled: path.join(root, 'plugins'), installed: data('plugins'), store: state });
    protocol.handle('app', serveApp); protocol.handle('plugin', (r) => plugins.serve(r.url));
    const allow = new Set(['fullscreen', 'media', 'display-capture', 'speaker-selection', 'local-fonts']);
    session.defaultSession.setPermissionRequestHandler((wc, p, cb, d) => cb(allow.has(p) && (d.requestingUrl ?? '').startsWith(ORIGIN)));
    session.defaultSession.setDisplayMediaRequestHandler(async (_r, cb) => { const s = (await desktopCapturer.getSources({ types: ['screen', 'window'] })).find((x) => x.id === captureId); captureId = null; cb(s ? { video: s, ...(process.platform === 'win32' ? { audio: 'loopback' } : {}) } : {}); });
    ipcMain.handle('call', async (e, name, args) => {
      if (e.senderFrame !== win?.webContents.mainFrame || !e.senderFrame.url.startsWith(`${ORIGIN}/`) || !Object.hasOwn(api, name)) return { error: { message: 'Not allowed.' } };
      try { return { value: await api[name](...args) }; } catch (err) { return { error: { message: err.message, code: err.code } }; }
    });
    nativeTheme.themeSource = { dusk: 'dark', dawn: 'light', system: 'system' }[setting('theme')];
    menu(); createWindow(); engineCaps(); library.watchAll(); library.scan().catch(() => {}); syncNow().catch(() => {}); setInterval(() => syncNow().catch(() => {}), 120000);
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { settings?.flush(); state?.flush(); library?.store.flush(); captions?.stop(); translator?.stop(); caster?.stop(); killAll(); });
}
