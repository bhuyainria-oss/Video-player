// Feeds the engine's stream to the video element piece by piece, keeping the film's own timestamps.
const find = (b, s, from = 0) => { const c = [...s].map((x) => x.charCodeAt(0)); outer: for (let i = from; i <= b.length - c.length; i++) { for (let j = 0; j < c.length; j++) if (b[i + j] !== c[j]) continue outer; return i; } return -1; };
const hex = (n) => n.toString(16).padStart(2, '0').toUpperCase();
/** Browsers want exact codec names, which are read from the first bytes of the stream. */
export function codecsOf(b) {
  const out = []; let i;
  if ((i = find(b, 'avcC')) > 0) out.push(`avc1.${hex(b[i + 5])}${hex(b[i + 6])}${hex(b[i + 7])}`);
  else if ((i = find(b, 'hvcC')) > 0) {
    const p = i + 5; const space = ['', 'A', 'B', 'C'][b[p] >> 6]; const tier = b[p] & 32 ? 'H' : 'L'; let compat = 0; const raw = ((b[p + 1] << 24) | (b[p + 2] << 16) | (b[p + 3] << 8) | b[p + 4]) >>> 0; for (let k = 0; k < 32; k++) if (raw & (1 << k)) compat |= 1 << (31 - k);
    const cons = [...b.subarray(p + 5, p + 11)]; while (cons.length && cons.at(-1) === 0) cons.pop();
    out.push(['hvc1', `${space}${b[p] & 31}`, (compat >>> 0).toString(16).toUpperCase(), `${tier}${b[p + 11]}`, ...cons.map((x) => x.toString(16).toUpperCase())].join('.'));
  } else if ((i = find(b, 'av1C')) > 0) { const a = b[i + 5], c = b[i + 6]; out.push(`av01.${a >> 5}.${String(a & 31).padStart(2, '0')}${c & 128 ? 'H' : 'M'}.${c & 64 ? (c & 32 ? 12 : 10) : '08'}`); }
  else if ((i = find(b, 'vpcC')) > 0) { const p = i + 8; out.push(`vp09.${String(b[p]).padStart(2, '0')}.${String(b[p + 1]).padStart(2, '0')}.${String(b[p + 2] >> 4).padStart(2, '0')}`); }
  if (find(b, 'mp4a') > 0) out.push('mp4a.40.2'); else if (find(b, 'Opus') > 0) out.push('opus'); else if (find(b, 'fLaC') > 0) out.push('flac');
  return out;
}
const NET = /\b(40\d|410|429|50\d)\b|timed out|connection|reset|input\/output|network|resolve|forbidden|server returned|returned nothing|fetch/i;
const AHEAD = 40; const BEHIND = 25;
export class Feed {
  constructor(video, url, { at = 0, duration, live, onfail, onend, more = null }) {
    Object.assign(this, { video, at, duration, live, onfail, onend, more }); this.stop = new AbortController(); this.placed = false;
    this.ms = new MediaSource(); this.src = URL.createObjectURL(this.ms); video.src = this.src;
    this.ms.addEventListener('sourceopen', () => { URL.revokeObjectURL(this.src); this.pump(url).catch((e) => { if (!this.stop.signal.aborted) onfail(e); }); }, { once: true });
  }
  close() { this.stop.abort(); }
  /**
   * Plays one stream to its end. Websites often break a connection long before the film is over; `more` then
   * gives a new stream from any moment, which is added to the same picture without a visible seam.
   */
  async pump(url) {
    const signal = this.stop.signal; let tries = 0; let reached = 0; let empty = 0;
    for (;;) {
      let why = null; try { if (await this.take(url) === 'nothing' && !this.sb) { if (!this.more) return this.onend(); empty++; } } catch (e) { if (signal.aborted) return; if (!this.more || e.final || (!this.sb && (tries >= 4 || !NET.test(e.message)))) throw e; why = e; }
      if (signal.aborted) return; const end = this.end(); if (!this.more || (this.duration && end >= this.duration - 4)) break;
      if (end > reached + 1) { tries = 0; empty = 0; } else if (!why && ++empty > 2) break; reached = Math.max(reached, end); // it ends here every time, so it really is the end
      if (++tries > 12) throw Object.assign(why ?? new Error('stopped'), { message: 'The website stopped sending this video. Wait a moment, then open it again.' });
      await new Promise((r) => setTimeout(r, Math.min(8000, 200 * 2 ** tries))); if (signal.aborted) return; for (;;) try { url = await this.more(end || this.at, tries === 2 || tries === 5 || /40[134]|410|forbidden/i.test(why?.message ?? '')); break; } catch (e) { if (signal.aborted) return; if (++tries > 12) throw e; await new Promise((r) => setTimeout(r, 3000)); }
      if (signal.aborted) return;
    }
    if (!this.sb) return this.onend(); if (this.ms.readyState === 'open') { this.ms.endOfStream(); if (!this.placed) this.place(true); }
  }
  end() { const b = this.video.buffered; return b.length ? b.end(b.length - 1) : 0; }
  async take(url) {
    const signal = this.stop.signal; const res = await fetch(url, { signal }); if (res.status === 204) return 'nothing';
    if (!res.ok) throw new Error((await res.text()).trim().split('\n').at(-1) || 'The engine could not read this file.');
    const reader = res.body.getReader(); let head = new Uint8Array(0);
    for (;;) { const { value, done } = await reader.read(); if (done) throw new Error('The engine returned nothing to play.'); const j = new Uint8Array(head.length + value.length); j.set(head); j.set(value, head.length); head = j; if (find(head, 'moof') > 0 || head.length > 4e6) break; }
    if (!this.sb) {
      const codecs = codecsOf(head); const type = `${codecs.some((c) => /^(avc|hvc|av0|vp0)/.test(c)) ? 'video' : 'audio'}/mp4; codecs="${codecs.join(', ')}"`;
      if (!MediaSource.isTypeSupported(type)) throw Object.assign(new Error(`This computer cannot show ${codecs[0]}.`), { unsupported: true, final: true });
      this.ms.duration = this.live ? Infinity : this.duration; this.sb = this.ms.addSourceBuffer(type);
    } else if (this.ms.readyState === 'open') this.sb.abort(); // the last piece may have been cut in half
    await this.append(head); if (!this.placed) this.place();
    for (;;) {
      const { value, done } = await reader.read(); if (signal.aborted || done) return 'done';
      await this.append(value); if (!this.placed) this.place();
      while (this.ahead() > AHEAD && !signal.aborted) await new Promise((r) => setTimeout(r, 250));
    }
  }
  ahead() { const b = this.video.buffered; const t = this.placed ? this.video.currentTime : this.at; for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) >= t) return b.end(i) - t; return 0; }
  /** Move to the requested moment as soon as it has arrived. */
  place(force = false) {
    const b = this.video.buffered; if (!b.length) return; const from = b.start(0), to = b.end(b.length - 1);
    if (this.live) { this.video.currentTime = from; this.placed = true; } else if (to > this.at + 0.05 || force) { this.video.currentTime = Math.min(Math.max(this.at, from + 0.001), Math.max(from, to - 0.05)); this.placed = true; }
  }
  async append(chunk) {
    for (let tries = 0; ; tries++) {
      if (this.stop.signal.aborted || this.ms.readyState !== 'open') return;
      try { this.sb.appendBuffer(chunk); await this.settled(); break; } catch (e) { if (e.name !== 'QuotaExceededError' || tries > 240) throw Object.assign(e, { final: true }); await this.trim(6); await new Promise((r) => setTimeout(r, 500)); }
    }
    if (this.placed && this.video.currentTime - (this.video.buffered.length ? this.video.buffered.start(0) : 0) > BEHIND * 2) await this.trim(BEHIND);
  }
  settled() { return new Promise((ok, bad) => { const done = () => { this.sb.removeEventListener('updateend', done); this.sb.removeEventListener('error', err); ok(); }; const err = () => { this.sb.removeEventListener('updateend', done); bad(Object.assign(new Error('Part of this file could not be decoded.'), { final: true })); }; this.sb.addEventListener('updateend', done); this.sb.addEventListener('error', err, { once: true }); }); }
  async trim(keep) { const to = this.video.currentTime - keep; const b = this.video.buffered; if (this.sb.updating || !b.length || to <= b.start(0) + 1) return; this.sb.remove(0, to); await this.settled(); }
  has(t) { const b = this.video.buffered; for (let i = 0; i < b.length; i++) if (t >= b.start(i) && t <= b.end(i) - 0.15) return true; return false; }
}
