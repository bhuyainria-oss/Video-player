// Shared state and a tiny event bus.
const bus = new EventTarget();
export const on = (name, fn) => { const f = (e) => fn(e.detail); bus.addEventListener(name, f); return () => bus.removeEventListener(name, f); };
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const settings = {}; export const app = { library: { items: [], shows: {}, folders: [] }, progress: {}, bookmarks: {}, history: [], playlists: {}, palettes: {}, formats: {} };
export async function setSetting(key, value) { settings[key] = value; emit('settings', key); try { settings[key] = await vr.call('settings.set', key, value); } catch (e) { emit('error', e); } return settings[key]; }
/** How far through something is, as {t, d, part}. Finished films start again from the beginning. */
export function progressOf(fp) { const p = fp && app.progress[fp]; if (!p || !p.d) return null; const part = p.t / p.d; return { t: p.t, d: p.d, at: p.at, part, done: p.done || part > 0.95 }; }
