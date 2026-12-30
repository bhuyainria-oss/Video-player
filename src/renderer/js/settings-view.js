import { h, fill, icon, button, iconButton, toggle, select, segmented, slider, fail, toast, dialog } from './dom.js';
import { settings, setSetting, emit, on, app } from './state.js';
import { SETTINGS, SECTIONS } from '/shared/settings.js';
import { helperRow } from './dialogs.js';
import { commands, keyFor, showKey, comboOf, run } from './commands.js';

export class SettingsView {
  constructor() {
    this.section = 'playback'; this.find = h('input', { type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', oninput: () => this.draw() }); this.nav = h('nav'); this.page = h('div.set-page');
    this.el = h('main.settings', { hidden: true }, h('header.top', h('div.top-left', iconButton('left', 'Back', () => run('closeSettings'))), h('h1', 'Settings'), h('label.find', icon('search'), this.find)), h('div.set-body', this.nav, this.page)); on('plugins', () => !this.el.hidden && this.draw());
  }
  open(section) { if (section) this.section = section; this.find.value = ''; this.draw(); if (!section) this.find.focus(); }
  draw() {
    const q = this.find.value.trim().toLowerCase(); fill(this.nav, SECTIONS.map(([k, l]) => h('button', { type: 'button', 'aria-current': !q && this.section === k ? 'page' : null, onclick: () => { this.find.value = ''; this.section = k; this.draw(); } }, l)));
    if (q) { const words = q.split(/\s+/); const hit = SETTINGS.filter((s) => { const t = `${s.label} ${s.help ?? ''} ${SECTIONS.find(([k]) => k === s.section)[1]} ${(s.options ?? []).map((o) => o[1]).join(' ')}`.toLowerCase(); return words.every((w) => t.includes(w)); }); fill(this.page, hit.length ? hit.map((s) => this.row(s, true)) : h('p.hint', 'No setting matches. Try another word.')); return; }
    const mine = SETTINGS.filter((s) => s.section === this.section); const more = mine.filter((s) => s.advanced); fill(this.page, h('h2', SECTIONS.find(([k]) => k === this.section)[1]), mine.filter((s) => !s.advanced).map((s) => this.row(s)), this.section === 'library' && this.folders(), more.length > 0 && h('details', h('summary', 'More options'), more.map((s) => this.row(s))), this.section === 'files' && h('div.row', button('Reset all settings', async () => { Object.assign(settings, await vr.call('settings.reset')); emit('settings', 'theme'); emit('settings', 'keys'); this.draw(); toast('All settings are back to normal'); }, { kind: 'quiet' })));
  }
  row(s, where) {
    if (s.type === 'keys') return this.keys(); if (s.type === 'plugins') return this.plugins(); if (s.type === 'helper') return helperRow(); const v = settings[s.key]; const set = (x) => setSetting(s.key, x).catch(fail); let c;
    if (s.type === 'switch') c = toggle(v, set, s.label); else if (s.type === 'choice') c = s.options.length <= 3 && s.options.reduce((a, o) => a + o[1].length, 0) < 34 ? segmented(s.options, v, set, s.label) : select(s.options, v, set, s.label);
    else if (s.type === 'swatch') { c = h('div.swatches', { role: 'radiogroup', 'aria-label': s.label }); const draw = (x) => fill(c, s.options.map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === x), 'aria-label': l, title: l, 'data-accent': k, onclick: () => { draw(k); set(k); } }))); draw(v); }
    else if (s.type === 'range') c = slider('', { ...s, value: v, reset: s.default, show: (x) => `${x}${s.unit ?? ''}`, oninput: set }); else if (s.type === 'colour') c = h('input', { type: 'color', value: v, 'aria-label': s.label, oninput: (e) => set(e.target.value) });
    else if (s.type === 'folder') { const name = h('span.path', v || (s.key === 'saveDir' ? app.saveDir : 'Not set')); c = h('div.row', name, button('Choose', async () => { const d = await vr.call('pick.folder'); if (d) { set(d); name.textContent = d; } }), s.key !== 'saveDir' && v && button('Stop', () => { set(''); name.textContent = 'Not set'; })); }
    else c = h('input', { type: s.type === 'secret' ? 'password' : 'text', value: v, spellcheck: false, autocomplete: 'off', 'aria-label': s.label, onchange: (e) => set(e.target.value) });
    return h('div.set', { class: `t-${s.type}` }, h('div', h('strong', s.label), s.help && h('small', s.help), where && h('small.where', SECTIONS.find(([k]) => k === s.section)[1])), c);
  }
  folders() { const l = app.library.folders; return h('section.block', h('h3', 'Folders'), l.map((f) => h('div.set', h('div', h('span.path', f)), iconButton('bin', 'Remove folder from library', async () => { await vr.call('library.removeFolder', f); app.library.folders = l.filter((x) => x !== f); emit('library'); this.draw(); }))), h('div.row', button('Add folder', () => run('addFolder'), { icon: 'plus' }), button('Look for changes', () => vr.call('library.scan')), button('Get artwork now', () => run('enrich')))); }
  keys() {
    const box = h('section.block', h('h3', 'Keyboard shortcuts'), h('p.hint', 'Click a shortcut, then press the new keys. Press Backspace to remove it.')); const list = [...commands.values()].filter((c) => !c.hidden);
    for (const c of list) { const b = h('button.key', { type: 'button', 'aria-label': `Shortcut for ${c.label}` }, showKey(keyFor(c.id)) || 'None'); b.addEventListener('click', () => { b.textContent = 'Press keys'; b.classList.add('wait'); const done = (combo) => { removeEventListener('keydown', key, true); b.classList.remove('wait'); if (combo !== undefined) { const keys = { ...settings.keys, [c.id]: combo }; const other = combo && list.find((x) => x !== c && keyFor(x.id) === combo); if (other) { keys[other.id] = ''; toast(`${showKey(combo)} no longer does “${other.label}”`); } setSetting('keys', keys); if (other) return this.draw(); } b.textContent = showKey(keyFor(c.id)) || 'None'; }; const key = (e) => { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') return done(); if (e.key === 'Backspace' || e.key === 'Delete') return done(''); const combo = comboOf(e); if (combo) done(combo); }; addEventListener('keydown', key, true); b.addEventListener('blur', () => { if (b.classList.contains('wait')) done(); }, { once: true }); }); box.append(h('div.set', h('div', h('span', c.label)), b)); }
    box.append(h('div.row', button('Reset shortcuts', () => { setSetting('keys', {}); this.draw(); }, { kind: 'quiet' }))); return box;
  }
  plugins() {
    const box = h('section.plug-store', h('p.hint', 'Plugins run in a locked frame. They cannot use the internet or read your files.')); const list = h('div', h('p.hint', 'Loading')); box.append(list);
    const CAN = { read: 'sees what is playing', control: 'controls playback', text: 'reads the subtitles' };
    const draw = async () => { const [mine, cat] = await Promise.all([vr.call('plugins.list'), vr.call('plugins.catalogue', true)]); const change = async (f) => { try { await f(); } catch (e) { fail(e); } emit('plugins'); };
      const card = (p, ctl) => h('div.set', h('div', h('strong', p.name), h('small', p.description), h('small.where', (p.can ?? []).map((x) => CAN[x]).filter(Boolean).join(', '))), h('div.row', ctl)); const more = cat.plugins.filter((p) => !p.installed);
      fill(list, mine.length > 0 && h('h3', 'Installed'), mine.map((p) => card(p, [toggle(p.enabled, (v) => change(() => vr.call('plugins.enable', p.id, v)), `Use ${p.name}`), iconButton('bin', `Remove ${p.name}`, () => change(() => vr.call('plugins.remove', p.id)))])), more.length > 0 && h('h3', 'Available'), more.map((p) => card(p, button('Install', () => change(() => vr.call('plugins.install', p.id))))), !cat.reached && h('p.hint', 'The online catalogue could not be reached, so only plugins that came with the app are shown.')); };
    draw().catch(fail); return box;
  }
}
export { dialog };
