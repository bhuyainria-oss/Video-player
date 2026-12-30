// Text translation through DeepL, for people who add their own key. Only subtitle text is sent.
const hostFor = (key) => process.env.VESPEREEL_DEEPL ?? (key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com');
async function ask(key, where, init = {}) {
  const r = await fetch(hostFor(key) + where, { ...init, headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json', ...init.headers }, signal: AbortSignal.timeout(20000) });
  if (r.status === 403) throw new Error('DeepL did not accept the key. Check it in Settings, under Subtitles.'); if (r.status === 456) throw new Error('This month’s DeepL allowance is used up.'); if (r.status === 429) throw Object.assign(new Error('DeepL is busy. Try again in a moment.'), { busy: true }); if (!r.ok) throw new Error(`DeepL answered with an error (${r.status}).`); return r.json();
}
export async function targets(key) { return (await ask(key, '/v2/languages?type=target')).map((l) => ({ code: l.language.toLowerCase(), name: l.name })); }
export async function usage(key) { const u = await ask(key, '/v2/usage'); return { used: u.character_count, limit: u.character_limit }; }
/** Italics and line breaks survive; the lines before are sent as context, which makes pronouns and names come out better. */
export async function translateLines(lines, { key, to, from, context = '' }) {
  const out = []; const mark = (t) => t.replace(/&/g, '&amp;').replace(/<(?!\/?[ibu]>)/g, '&lt;').replace(/\n/g, '<br/>'); const back = (t) => t.replace(/\s*<br\s*\/?>\s*/g, '\n').replace(/&lt;/g, '‹').replace(/&gt;/g, '›').replace(/&amp;/g, '&').trim();
  for (let i = 0; i < lines.length; i += 40) {
    const body = JSON.stringify({ text: lines.slice(i, i + 40).map(mark), target_lang: to.toUpperCase(), ...(from && from !== 'auto' ? { source_lang: from.toUpperCase() } : {}), ...(context ? { context: context.slice(-600) } : {}), tag_handling: 'xml', split_sentences: 'nonewlines' }); let r;
    for (let n = 0; ; n++) try { r = await ask(key, '/v2/translate', { method: 'POST', body }); break; } catch (e) { if (!e.busy || n > 3) throw e; await new Promise((k) => setTimeout(k, 800 * 2 ** n)); }
    out.push(...r.translations.map((t) => back(t.text))); context = lines.slice(Math.max(0, i + 36), i + 40).join(' ');
  } return out;
}
