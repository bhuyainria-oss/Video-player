import { readdir, stat, access } from 'node:fs/promises';
import { watch } from 'node:fs';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { probe } from './ffmpeg.js';
import { frameAt, coverArt } from './frames.js';
import { fingerprint } from './fingerprint.js';
import { parseName, VIDEO_EXT, AUDIO_EXT, ext, naturalSort } from './parse-name.js';

export const idOf = (p) => createHash('sha1').update(p).digest('hex').slice(0, 16);
const exists = (p) => access(p).then(() => true, () => false);
const IGNORED = /^(\.|@eadir|\$recycle|system volume|node_modules|sample$|samples$|extras?$|featurettes$)/i;

export class Library extends EventEmitter {
  constructor(store, art) {
    super(); this.store = store; this.art = art;
    store.data.folders ??= []; store.data.items ??= {}; store.data.shows ??= {};
    this.watchers = new Map(); this.busy = false; this.again = false;
  }
  get items() { return this.store.data.items; }
  snapshot() { return { folders: this.store.data.folders, items: Object.values(this.items), shows: this.store.data.shows, scanning: this.busy }; }
  changed() { this.store.touch(); clearTimeout(this.tell); this.tell = setTimeout(() => this.emit('change'), 250); }

  async addFolder(dir) {
    if (!this.store.data.folders.includes(dir)) this.store.data.folders.push(dir);
    this.changed(); this.watchAll(); await this.scan();
  }
  removeFolder(dir) {
    this.store.data.folders = this.store.data.folders.filter((f) => f !== dir);
    const kept = (p) => this.store.data.folders.some((f) => p.startsWith(f + path.sep));
    for (const [id, it] of Object.entries(this.items)) if (!kept(it.path)) delete this.items[id];
    this.watchers.get(dir)?.close(); this.watchers.delete(dir); this.changed();
  }
  watchAll() {
    for (const dir of this.store.data.folders) {
      if (this.watchers.has(dir)) continue;
      try {
        const w = watch(dir, { recursive: true }, () => { clearTimeout(this.soon); this.soon = setTimeout(() => this.scan(), 3000); });
        w.on('error', () => this.watchers.delete(dir)); this.watchers.set(dir, w);
      } catch { /* network folders cannot always be watched; a manual rescan still works */ }
    }
  }
  async walk(dir, out = [], depth = 0) {
    if (depth > 12) return out;
    let entries; try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
      if (IGNORED.test(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await this.walk(p, out, depth + 1);
      else if (e.isFile() && (VIDEO_EXT.has(ext(e.name)) || AUDIO_EXT.has(ext(e.name)))) out.push(p);
    }
    return out;
  }
  async scan() {
    if (this.busy) { this.again = true; return; }
    this.busy = true; this.changed();
    try {
      do {
        this.again = false;
        for (const dir of this.store.data.folders) {
          if (!(await exists(dir))) continue; // an unplugged drive keeps its place in the library
          const found = await this.walk(dir); const ids = new Set(found.map(idOf));
          for (const [id, it] of Object.entries(this.items)) if (it.path.startsWith(dir + path.sep) && !ids.has(id)) delete this.items[id];
          const todo = [];
          for (const p of found.sort(naturalSort)) {
            const st = await stat(p).catch(() => null); if (!st) continue;
            const old = this.items[idOf(p)];
            if (old && old.size === st.size && old.mtime === st.mtimeMs) continue;
            const it = { id: idOf(p), path: p, size: st.size, mtime: st.mtimeMs, added: old?.added ?? Date.now(), ...parseName(p) };
            this.items[it.id] = it; todo.push(it);
          }
          this.changed();
          const work = async () => { for (let it; (it = todo.shift());) await this.describe(it).catch(() => { it.broken = true; }); };
          await Promise.all([work(), work()]);
        }
      } while (this.again);
    } finally { this.busy = false; this.changed(); this.emit('scanned'); }
  }
  async describe(it) {
    const info = await probe(it.path);
    Object.assign(it, { duration: info.duration, width: info.video?.width, height: info.video?.height, hdr: info.video?.hdr ?? null, fp: await fingerprint(it.path) });
    if (it.kind === 'music') { if (info.title) it.title = info.title; it.artist = info.artist; it.album = info.album; }
    if (!info.video) {
      if (info.cover) it.art = await this.art.put(`cover-${it.id}.jpg`, await coverArt(it.path)).catch(() => null);
    } else {
      it.frame = await this.art.put(`frame-${it.id}.jpg`, await frameAt(it.path, info, info.duration * 0.22, { width: 960 })).catch(() => null);
      const local = await this.localPoster(it); if (local) it.poster = local;
    }
    this.changed();
  }
  /** Artwork people already keep beside their films. */
  async localPoster(it) {
    const dir = path.dirname(it.path); const base = path.basename(it.path, path.extname(it.path));
    const own = (await readdir(dir).catch(() => [])).filter((f) => VIDEO_EXT.has(ext(f))).length === 1;
    const names = [`${base}-poster`, base, ...(own || it.kind === 'episode' ? ['poster', 'folder', 'cover'] : [])];
    for (const n of names) for (const e of ['jpg', 'jpeg', 'png', 'webp']) {
      const p = path.join(dir, `${n}.${e}`);
      if (await exists(p)) return this.art.put(`poster-${it.id}.jpg`, await coverArt(p)).catch(() => null);
    }
    return null;
  }
}
