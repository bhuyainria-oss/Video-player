import { utilityProcess } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL, sentences, spread } from '../shared/languages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REST = 3 * 60 * 1000; // the model takes about 900 MB of memory, so it is let go when nobody needs it
/** Translates subtitle lines on this computer. */
export class Translator {
  constructor(folder) { this.folder = folder; this.jobs = new Map(); this.n = 0; }
  wake() {
    clearTimeout(this.sleep); if (this.worker) return; const w = (this.worker = utilityProcess.fork(path.join(here, 'translator-worker.cjs'), [], { serviceName: 'Vespereel translator', stdio: 'ignore' })); const drop = (why) => { if (this.worker === w) this.worker = null; for (const [id, j] of this.jobs) if (j.w === w) { this.jobs.delete(id); j.bad(new Error(why)); } };
    w.on('message', (m) => { if (m.failed) { drop('The translator could not start. Remove it in Settings and download it again.'); w.kill(); return; } const j = this.jobs.get(m.id); if (!j) return; this.jobs.delete(m.id); m.error ? j.bad(new Error('This text could not be translated.')) : j.ok(m.out); if (!this.jobs.size) { clearTimeout(this.sleep); this.sleep = setTimeout(() => this.stop(), REST); } });
    w.on('exit', () => drop('The translator stopped. There may not be enough free memory.')); w.postMessage({ dir: this.folder() });
  }
  async lines(lines, { from, to }) {
    if (!LOCAL[to]) throw new Error('The translator does not know this language.'); if (from === to || !LOCAL[from]) return lines; // an unknown or misheard language is shown as it is
    const groups = sentences(lines); if (!groups.length) return lines; this.wake(); const w = this.worker; const id = ++this.n;
    const out = await new Promise((ok, bad) => { this.jobs.set(id, { ok, bad, w }); w.postMessage({ id, texts: groups.map((g) => g.text), from: LOCAL[from], to: LOCAL[to] }); }); return spread(lines.length, groups, out, to);
  }
  stop() { clearTimeout(this.sleep); const w = this.worker; this.worker = null; w?.kill(); }
}
