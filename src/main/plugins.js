import { readdir, readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const FILE = /^[\w-]+\.(js|css|json)$/;
export const CATALOGUE = process.env.VESPEREEL_CATALOGUE ?? 'https://raw.githubusercontent.com/bhuyainria-oss/Video-player/main/plugins/';

/**
 * Plugins are small pages that run in a locked frame. They can only talk to the
 * player through messages, and cannot reach the internet, files or other plugins.
 */
export class Plugins {
  constructor({ bundled, installed, store }) { this.bundled = bundled; this.installed = installed; this.store = store; store.data.plugins ??= {}; }
  async read(dir) {
    const m = JSON.parse(await readFile(path.join(dir, 'plugin.json'), 'utf8'));
    if (!ID.test(m.id) || path.basename(dir) !== m.id) throw new Error('This plugin has an invalid name.');
    return { id: m.id, name: String(m.name), version: String(m.version), author: String(m.author ?? ''), description: String(m.description ?? ''), can: (m.can ?? []).filter((x) => ['read', 'control', 'text'].includes(x)) };
  }
  async scan(dir) {
    const out = []; for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) if (d.isDirectory()) try { out.push(await this.read(path.join(dir, d.name))); } catch { /* not a plugin */ }
    return out;
  }
  async list() { return (await this.scan(this.installed)).map((p) => ({ ...p, enabled: this.store.data.plugins[p.id]?.enabled !== false })); }
  /** What can be added: plugins that came with the app, plus the online catalogue when it can be reached. */
  async catalogue(online = true) {
    const have = new Map((await this.list()).map((p) => [p.id, p]));
    const all = new Map((await this.scan(this.bundled)).map((p) => [p.id, { ...p, from: 'bundled' }])); let reached = false;
    if (online) try {
      const r = await fetch(new URL('catalog.json', CATALOGUE), { signal: AbortSignal.timeout(6000) });
      if (r.ok) { reached = true; for (const p of (await r.json()).plugins ?? []) if (ID.test(p.id) && !all.has(p.id)) all.set(p.id, { ...p, from: 'online' }); }
    } catch { /* offline: the bundled ones still show */ }
    return { reached, plugins: [...all.values()].map((p) => ({ ...p, files: undefined, installed: have.has(p.id) })) };
  }
  async install(id) {
    if (!ID.test(id)) throw new Error('This plugin has an invalid name.');
    const target = path.join(this.installed, id); let files;
    const local = await readdir(path.join(this.bundled, id)).catch(() => null);
    if (local) files = await Promise.all(local.filter((f) => FILE.test(f)).map(async (f) => [f, await readFile(path.join(this.bundled, id, f))]));
    else {
      const cat = await (await fetch(new URL('catalog.json', CATALOGUE), { signal: AbortSignal.timeout(8000) })).json();
      const entry = cat.plugins?.find((p) => p.id === id); if (!entry) throw new Error('This plugin is no longer in the catalogue.');
      files = await Promise.all(Object.entries(entry.files).filter(([f]) => FILE.test(f)).map(async ([f, sum]) => {
        const data = Buffer.from(await (await fetch(new URL(`${id}/${f}`, CATALOGUE), { signal: AbortSignal.timeout(15000) })).arrayBuffer());
        if (createHash('sha256').update(data).digest('hex') !== sum) throw new Error('This plugin does not match the catalogue, so it was not installed.');
        return [f, data];
      }));
    }
    await rm(target, { recursive: true, force: true }); await mkdir(target, { recursive: true });
    for (const [f, data] of files) await writeFile(path.join(target, f), data);
    this.store.data.plugins[id] = { ...this.store.data.plugins[id], enabled: true }; this.store.touch(); return this.read(target);
  }
  async remove(id) { if (!ID.test(id)) return; await rm(path.join(this.installed, id), { recursive: true, force: true }); delete this.store.data.plugins[id]; this.store.touch(); }
  enable(id, on) { (this.store.data.plugins[id] ??= {}).enabled = !!on; this.store.touch(); }
  data(id) { return this.store.data.plugins[id]?.data ?? {}; }
  save(id, data) { if (JSON.stringify(data).length > 200000) throw new Error('This plugin tried to save too much.'); (this.store.data.plugins[id] ??= {}).data = data; this.store.touch(); }
  /** Answers plugin:// addresses. */
  async serve(url) {
    const { host: id, pathname } = new URL(url);
    const csp = `default-src 'none'; script-src plugin://${id}/; style-src plugin://${id}/ 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
    const headers = { 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' };
    if (!ID.test(id)) return new Response(null, { status: 404 });
    if (pathname === '/') return new Response(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/_kit.css"><script src="/_kit.js"></script><body><script type="module" src="/main.js"></script>`, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
    const f = pathname.slice(1); const type = { js: 'text/javascript', css: 'text/css', json: 'application/json' }[f.split('.').pop()];
    const file = f === '_kit.js' || f === '_kit.css' ? path.join(this.bundled, f) : FILE.test(f) ? path.join(this.installed, id, f) : null;
    if (!file) return new Response(null, { status: 404, headers });
    try { return new Response(await readFile(file), { headers: { ...headers, 'Content-Type': `${type}; charset=utf-8`, 'Access-Control-Allow-Origin': '*' } }); } catch { return new Response(null, { status: 404, headers }); }
  }
}
