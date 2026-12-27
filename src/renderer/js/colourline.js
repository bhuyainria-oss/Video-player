// The film's own colours, drawn as one continuous line from first scene to last.
const PLAIN = '#7d8ba3';
export function paint(canvas, palette, { part = null, dim = 0.38 } = {}) {
  const w = canvas.clientWidth, hh = canvas.clientHeight; if (!w || !hh) return; const r = devicePixelRatio || 1; canvas.width = w * r; canvas.height = hh * r; const c = canvas.getContext('2d'); c.scale(r, r);
  if (palette?.length) { const g = c.createLinearGradient(0, 0, w, 0); palette.forEach((p, i) => g.addColorStop((i + 0.5) / palette.length, lift(p))); c.fillStyle = g; } else c.fillStyle = PLAIN;
  if (part === null) { c.fillRect(0, 0, w, hh); return; } c.globalAlpha = dim; c.fillRect(0, 0, w, hh); c.globalAlpha = 1; c.fillRect(0, 0, w * part, hh);
}
/** Very dark scenes are lifted a little, or the line would disappear into the interface. */
const seen = new Map();
export function lift(hex) {
  if (seen.has(hex)) return seen.get(hex); let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const y = 0.21 * r + 0.72 * g + 0.07 * b; const need = 92;
  if (y < need) { const k = y < 4 ? 0 : Math.min(2.6, need / y); [r, g, b] = [r, g, b].map((x) => x * k); const now = 0.21 * r + 0.72 * g + 0.07 * b; const plus = Math.max(0, need - now) * 0.9; [r, g, b] = [r + plus * 0.95, g + plus, b + plus * 1.12]; }
  const out = `rgb(${[r, g, b].map((x) => Math.round(Math.min(255, x))).join()})`; if (seen.size > 5000) seen.clear(); seen.set(hex, out); return out;
}
