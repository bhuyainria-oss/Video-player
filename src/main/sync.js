import { readdir, readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';

/**
 * Keeps watch progress and bookmarks in step through any folder that is already
 * shared between computers (iCloud Drive, Dropbox, OneDrive, a network drive).
 * Every computer only writes its own file, so two can never overwrite each other.
 */
export async function syncFolder(dir, device, progress, bookmarks) {
  await mkdir(dir, { recursive: true });
  let pulled = 0;
  for (const f of await readdir(dir)) {
    const m = /^vespereel-([\w-]+)\.json$/.exec(f); if (!m || m[1] === device) continue;
    let other; try { other = JSON.parse(await readFile(path.join(dir, f), 'utf8')); } catch { continue; }
    for (const [map, theirs] of [[progress, other.progress], [bookmarks, other.bookmarks]]) for (const [k, v] of Object.entries(theirs ?? {})) if (/^[0-9a-f]{16}$/.test(k) && Number.isFinite(v?.at) && !(map[k]?.at >= v.at)) { map[k] = v; pulled++; }
  }
  const mine = (map) => Object.fromEntries(Object.entries(map).filter(([k]) => /^[0-9a-f]{16}$/.test(k)));
  const file = path.join(dir, `vespereel-${device}.json`);
  await writeFile(`${file}.tmp`, JSON.stringify({ version: 1, progress: mine(progress), bookmarks: mine(bookmarks) })); await rename(`${file}.tmp`, file);
  return pulled;
}
