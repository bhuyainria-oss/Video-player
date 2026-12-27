/** What plays now and what comes after. */
export class Queue extends EventTarget {
  constructor(start) { super(); this.items = []; this.index = -1; this.repeat = 'off'; this.start = start; }
  tell() { this.dispatchEvent(new Event('change')); }
  get current() { return this.items[this.index]; }
  get next() { return this.repeat === 'one' ? this.current : this.items[this.index + 1] ?? (this.repeat === 'all' && this.items.length > 1 ? this.items[0] : null); }
  replace(items, at = 0, play = true, opts) { this.items = [...items]; this.index = at; this.tell(); if (play && this.items[at]) this.start(this.items[at], opts); }
  play(i, opts) { if (!this.items[i]) return; this.index = i; this.tell(); this.start(this.items[i], opts); }
  go(d) { const i = this.index + d; if (this.items[i]) this.play(i); else if (this.repeat === 'all' && this.items.length) this.play((i + this.items.length) % this.items.length); }
  remove(i) { this.items.splice(i, 1); if (i < this.index) this.index--; else if (i === this.index) this.index = i - 1; this.tell(); }
  move(a, b) { if (a === b) return; const now = this.current; const [x] = this.items.splice(a, 1); this.items.splice(b, 0, x); this.index = this.items.indexOf(now); this.tell(); }
  insert(items, soon) { const at = soon ? this.index + 1 : this.items.length; this.items.splice(at, 0, ...items); this.tell(); }
  shuffle() { const now = this.current; const rest = this.items.filter((x) => x !== now); for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; } this.items = now ? [now, ...rest] : rest; this.index = now ? 0 : -1; this.tell(); }
}
