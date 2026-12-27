import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';

/** A small JSON file kept in memory. Writes are batched and atomic. */
export class JsonStore {
  constructor(file, defaults = {}) {
    this.file = file;
    this.timer = null;
    let saved = {};
    try { saved = JSON.parse(readFileSync(file, 'utf8')); }
    catch (err) {
      // Keep an unreadable file for rescue instead of overwriting it.
      if (err.code !== 'ENOENT') { try { renameSync(file, `${file}.damaged`); } catch { /* nothing to keep */ } }
    }
    this.data = { ...structuredClone(defaults), ...saved };
  }
  get(key) { return this.data[key]; }
  set(key, value) { this.data[key] = value; this.touch(); }
  touch() { this.timer ??= setTimeout(() => this.flush(), 400); }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.file);
  }
}
