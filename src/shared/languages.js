// Languages the listening models know. Codes are what Whisper uses.
export const SPOKEN = 'ar az bg bn bs ca cs da de el en es et fa fi fr gl gu he hi hr hu hy id is it ja ka kk km kn ko lt lv mk ml mn mr ms my ne nl no pa pl ps pt ro ru si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh'.split(' ');
/** Languages the translator on this computer goes between, in any direction, with the names it uses for them. */
export const LOCAL = { ar: 'arb_Arab', bn: 'ben_Beng', cs: 'ces_Latn', de: 'deu_Latn', en: 'eng_Latn', es: 'spa_Latn', fa: 'pes_Arab', fr: 'fra_Latn', gu: 'guj_Gujr', he: 'heb_Hebr', hi: 'hin_Deva', id: 'ind_Latn', it: 'ita_Latn', ja: 'jpn_Jpan', km: 'khm_Khmr', ko: 'kor_Hang', mr: 'mar_Deva', ms: 'zsm_Latn', my: 'mya_Mymr', nl: 'nld_Latn', pl: 'pol_Latn', pt: 'por_Latn', ru: 'rus_Cyrl', ta: 'tam_Taml', te: 'tel_Telu', th: 'tha_Thai', tl: 'tgl_Latn', tr: 'tur_Latn', uk: 'ukr_Cyrl', ur: 'urd_Arab', vi: 'vie_Latn', zh: 'zho_Hans', 'zh-hant': 'zho_Hant' };

const names = new Intl.DisplayNames(['en'], { type: 'language' });
export const languageName = (c) => (c === 'zh-hant' ? 'Chinese, traditional' : c === 'zh' ? 'Chinese, simplified' : names.of(c) ?? c);

/** These have a listening model of their own, which is much better at them than the general ones of its size. */
export const EAST = ['ja', 'ko', 'zh'];
/** The best model for a language at the accuracy that was chosen. */
export const listener = (spoken, quality) => (EAST.includes(spoken) && quality !== 'turbo' ? 'east' : quality);

/**
 * What to do to get from what is spoken to what should be shown.
 * spoken: a code or 'auto'. show: 'original' or a code. both: also show what is spoken. translator: 'local' or 'deepl'.
 */
export function captionPlan({ spoken = 'auto', show = 'original', both = false, quality = 'base', translator = 'local' }) {
  const model = listener(spoken, quality); const listen = (slot) => ({ slot, kind: 'whisper', model, task: 'transcribe', language: spoken === 'auto' ? '' : spoken });
  if (show === 'original' || show === spoken) return { steps: [listen('main')], models: [model] };
  if (translator === 'local' && (!LOCAL[show] || (spoken !== 'auto' && !LOCAL[spoken]))) return { steps: [], models: [], problem: LOCAL[show] ? 'spoken-unknown' : 'show-unknown' };
  return { steps: [listen('second'), { slot: 'main', kind: 'text', from: spoken, to: show, hideSource: !both }], models: [model, ...(translator === 'local' ? ['translate'] : [])] };
}

// What the listening models write ---------------------------------------------
const SCRIPTS = [['ja', /[\u3040-\u30ff]/], ['ko', /[\uac00-\ud7af]/], ['bn', /[\u0980-\u09ff]/], ['th', /[\u0e00-\u0e7f]/], ['km', /[\u1780-\u17ff]/], ['my', /[\u1000-\u109f]/], ['ta', /[\u0b80-\u0bff]/], ['te', /[\u0c00-\u0c7f]/], ['gu', /[\u0a80-\u0aff]/], ['kn', /[\u0c80-\u0cff]/], ['ml', /[\u0d00-\u0d7f]/], ['pa', /[\u0a00-\u0a7f]/], ['he', /[\u0590-\u05ff]/], ['el', /[\u0370-\u03ff]/], ['ka', /[\u10a0-\u10ff]/], ['hy', /[\u0530-\u058f]/],
  ['hi', /[\u0900-\u097f]/, ['mr', 'ne']], ['ar', /[\u0600-\u06ff]/, ['fa', 'ur', 'ps']], ['ru', /[\u0400-\u04ff]/, ['uk', 'bg', 'sr', 'mk', 'be', 'kk', 'uz', 'az', 'bs']], ['zh', /[\u4e00-\u9fff]/, ['ja']]];
/** The writing itself tells more than the model's guess: a line with kana is Japanese, whatever the label says. */
export function languageOf(text, guess = '') {
  guess = guess === 'yue' ? 'zh' : guess; for (const [code, seen, others = []] of SCRIPTS) if (seen.test(text)) return others.includes(guess) ? guess : code;
  return SCRIPTS.some(([code, , others = []]) => (code === guess || others.includes(guess)) && !['sr', 'uz', 'az', 'bs'].includes(guess)) ? '' : guess;
}
/** Removes what models invent on music and noise: endless repeats, and descriptions in brackets. Returns '' if nothing is left. */
export function heard(raw) {
  const text = raw.replace(/<\|[^|]*\|>/g, '').replace(/(?<=[\u3000-\u9fff\uff00-\uffef\u0030-\u0039]) +(?=[\u3000-\u9fff\uff00-\uffef])|(?<=[\u3000-\u9fff\uff00-\uffef]) +(?=\d)/g, '').trim();
  const once = text.replace(/(.{1,12}?)\1{4,}/gsu, '$1').trim(); if (once.length < text.length * 0.5 || /^[[(♪（【].*[\])♪）】]$/.test(once) || !/[\p{L}\p{N}]/u.test(once)) return ''; return once;
}

// Subtitle lines as a translator should see them -----------------------------
const DASH = /^\s*[-–—]\s*/;
const TIGHT = new Set(['zh', 'zh-hant', 'ja', 'th', 'km', 'my']); // written without spaces
export const ends = (t) => /[.!?…。！？।॥؟♪:)\]"”»]\s*$/.test(t);
/**
 * Turns subtitle lines into sentences. A sentence that runs over two or three subtitles is translated as one,
 * because half a sentence cannot be translated well. Two people speaking in one subtitle are kept apart.
 * Returns [{ text, parts: [{ line, share }], italic, dash }].
 */
export function sentences(lines) {
  const out = []; let open = null;
  lines.forEach((raw, line) => {
    const italic = /^\s*<i>[\s\S]*<\/i>\s*$/.test(raw); const plain = raw.replace(/<[^>]*>/g, '').trim(); const rows = plain.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!rows.length) { open = null; return; }
    if (rows.length > 1 && rows.filter((r) => DASH.test(r)).length > 1) { for (const r of rows) DASH.test(r) || !out.length ? out.push({ text: r.replace(DASH, ''), parts: [{ line, share: 1 }], italic, dash: true }) : (out.at(-1).text += ` ${r}`); open = null; return; }
    const dash = DASH.test(rows[0]); const text = rows.join(' ').replace(DASH, '');
    if (open && !dash && open.italic === italic && open.parts.length < 4 && open.text.length + text.length < 200) { open.text += ` ${text}`; open.parts.push({ line, share: text.length }); }
    else { open = { text, parts: [{ line, share: text.length }], italic, dash }; out.push(open); }
    if (ends(text)) open = null;
  });
  return out;
}
/** Breaks a long subtitle into two rows of about the same length. */
export function wrap(text, to) {
  const wide = /[\u3000-\u9fff\uac00-\ud7af]/.test(text); if (text.length <= (wide ? 20 : 42)) return text; const mid = text.length / 2; let best = -1;
  for (let i = 1; i < text.length - 1; i++) if (TIGHT.has(to) ? /[、。，！？ ]/.test(text[i - 1]) : text[i] === ' ') if (best < 0 || Math.abs(i - mid) < Math.abs(best - mid)) best = i;
  if (best < 0) best = wide ? Math.ceil(mid) : 0; return best ? `${text.slice(0, best).trim()}\n${text.slice(best).trim()}` : text;
}
/** Puts translated sentences back into as many subtitles as there were. */
export function spread(count, groups, translated, to) {
  const rows = Array.from({ length: count }, () => []);
  groups.forEach((g, i) => {
    const text = translated[i].trim(); const dress = (t) => (t ? (g.italic ? `<i>${t}</i>` : t) : ''); if (g.parts.length === 1) { const t = g.dash ? `- ${text}` : wrap(text, to); if (text) rows[g.parts[0].line].push(dress(t)); return; }
    const words = TIGHT.has(to) ? [...text] : text.split(/\s+/); const glue = TIGHT.has(to) ? '' : ' '; const total = g.parts.reduce((n, p) => n + p.share, 0); let used = 0; let sum = 0; const length = words.join(glue).length;
    g.parts.forEach((p, k) => {
      sum += p.share; const goal = (sum / total) * length; const mine = []; const left = g.parts.length - 1 - k; const taken = () => words.slice(0, used).join(glue).length;
      while (used < words.length - left && (k === g.parts.length - 1 || !mine.length || taken() + words[used].length / 2 <= goal)) mine.push(words[used++]);
      if (mine.length) rows[p.line].push(dress(wrap(mine.join(glue), to)));
    });
  });
  return rows.map((r) => r.join('\n'));
}
