import chardet from 'chardet';

/** Decode a subtitle file whatever encoding it was saved in. */
export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
  let name = chardet.detect(buf) ?? 'windows-1252';
  if (/^ISO-8859-1$/i.test(name)) name = 'windows-1252';
  try { return new TextDecoder(name).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

const clock = (s) => {
  const p = s.trim().replace(',', '.').split(':').map(Number);
  return p.reduce((a, b) => a * 60 + b, 0);
};
/** Keep only italic, bold and underline; everything else is stripped. */
const markup = (s) => s
  .replace(/\{\\an?\d+\}/g, '').replace(/<(\/?)(i|b|u)\b[^>]*>/gi, (_, c, t) => `\u0001${c}${t.toLowerCase()}\u0002`)
  .replace(/<[^>]*>/g, '').replace(/\u0001/g, '<').replace(/\u0002/g, '>')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '‹').replace(/&gt;/g, '›').replace(/&amp;/g, '&').trim();

export function parseTimed(text) {
  const cues = [];
  const re = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|\n*$(?![\s\S]))/g;
  for (const m of text.replace(/\r\n?/g, '\n').matchAll(re)) {
    const t = markup(m[3]);
    if (t) cues.push({ s: clock(m[1]), e: clock(m[2]), t });
  }
  return cues.sort((a, b) => a.s - b.s);
}
export function parseAss(text) {
  const cues = []; let order = null; let events = false;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\[/.test(line)) { events = /^\[events\]/i.test(line); continue; }
    if (!events) continue;
    if (/^format:/i.test(line)) { order = line.slice(7).split(',').map((s) => s.trim().toLowerCase()); continue; }
    if (!/^dialogue:/i.test(line) || !order) continue;
    const parts = line.slice(9).split(',');
    const f = Object.fromEntries(order.slice(0, -1).map((k, i) => [k, parts[i]?.trim()]));
    let t = parts.slice(order.length - 1).join(',');
    if (/\\p[1-9]/.test(t)) continue; // drawings, not words
    t = t.replace(/\{[^}]*\}/g, (tag) => [...tag.matchAll(/\\([ibu])([01])/g)].map(([, k, on]) => `<${on === '1' ? '' : '/'}${k}>`).join(''))
      .replace(/\\N/g, '\n').replace(/\\n/g, ' ').replace(/\\h/g, ' ');
    t = markup(t);
    if (t) cues.push({ s: clock(f.start), e: clock(f.end), t });
  }
  return cues.sort((a, b) => a.s - b.s);
}
export function parseSubtitles(text) {
  return /^\[script info\]/im.test(text) || /^dialogue:/im.test(text) ? parseAss(text) : parseTimed(text);
}
const stamp = (t, sep) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
};
export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${stamp(c.s, ',')} --> ${stamp(c.e, ',')}\n${c.t}\n`).join('\n');
export const toVtt = (cues, shift = 0) => `WEBVTT\n\n${cues.filter((c) => c.e + shift > 0).map((c) => `${stamp(c.s + shift, '.')} --> ${stamp(c.e + shift, '.')}\n${c.t}\n`).join('\n')}`;
/** Websites often send captions that repeat the line before while the next one is spoken. Keep each line once. */
export function tidyRolling(cues) {
  const out = []; let shown = '';
  for (const c of cues) { const lines = c.t.split('\n').map((l) => l.trim()).filter(Boolean); const fresh = lines.filter((l) => l !== shown); if (lines.length) shown = lines.at(-1); if (!fresh.length) { if (out.length) out.at(-1).e = Math.max(out.at(-1).e, c.e); continue; } const last = out.at(-1); if (last && last.e > c.s) last.e = c.s; out.push({ ...c, t: fresh.join('\n') }); }
  return out;
}
