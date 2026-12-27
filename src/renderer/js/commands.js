import { settings } from './state.js';
const mac = vr.platform === 'darwin';
/** Every action in the app. Shortcuts, menus, the command search, clicks and plugins all use this list. */
export const commands = new Map();
export const define = (list) => { for (const [id, label, key, run, more] of list) commands.set(id, { id, label, key, run, ...more }); };
export const run = (id, ...args) => { const c = commands.get(id); if (c && (!c.when || c.when())) return c.run(...args); };
export const keyFor = (id) => settings.keys?.[id] ?? commands.get(id)?.key ?? '';
const NAMES = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc' };
export function comboOf(e) {
  if (['Shift', 'Control', 'Alt', 'Meta', 'Dead', 'Unidentified'].includes(e.key)) return ''; const mod = mac ? e.metaKey : e.ctrlKey; let k = NAMES[e.key] ?? e.key; const letter = k.length === 1; if (letter) k = k.toUpperCase();
  const shift = e.shiftKey && (!letter || k.toLowerCase() !== k.toUpperCase()); return [mod && 'Mod', (mac ? e.ctrlKey : false) && 'Ctrl', e.altKey && 'Alt', shift && 'Shift', k].filter(Boolean).join('+');
}
export const showKey = (combo) => combo.split('+').map((k, i, a) => (k === '' && i === a.length - 1 ? '+' : { Mod: mac ? '⌘' : 'Ctrl', Alt: mac ? '⌥' : 'Alt', Shift: mac ? '⇧' : 'Shift', Ctrl: mac ? '⌃' : 'Ctrl', Left: '←', Right: '→', Up: '↑', Down: '↓' }[k] ?? k)).filter(Boolean).join(mac ? '' : '+');
export function handleKey(e) {
  const t = e.target; const typing = t.matches?.('input:not([type=range]), textarea, select, [contenteditable]'); const combo = comboOf(e); if (!combo || (typing && !combo.startsWith('Mod+'))) return false; if (document.querySelector('dialog[open]')) return false;
  if ((combo === 'Space' || combo === 'Enter') && t.matches?.('button, [role=switch], [role=radio]') && t.matches(':focus-visible')) return false;
  if (t.matches?.('input[type=range]') && /^(Left|Right|Up|Down)$/.test(combo)) return false;
  for (const c of commands.values()) if (keyFor(c.id) === combo) { if (c.when && !c.when()) continue; e.preventDefault(); c.run(); return true; } return false;
}
