// Languages the listening models know. Codes are what Whisper uses.
export const SPOKEN = 'ar az bg bn bs ca cs da de el en es et fa fi fr gl gu he hi hr hu hy id is it ja ka kk km kn ko lt lv mk ml mn mr ms my ne nl no pa pl ps pt ro ru si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh'.split(' ');
/** Languages the translating speech model goes between, always with English on one side. */
export const DIRECT = ['en', 'de', 'es', 'fr'];

/**
 * Works out which models are needed to get from what is spoken to what should be shown.
 * spoken: a code or 'auto'. show: 'original' or a code. both: also show what is spoken.
 */
export function captionPlan({ spoken = 'auto', show = 'original', both = false, quality = 'tiny', translator = false }) {
  const steps = []; const whisper = (slot, task = 'transcribe', model = quality) => steps.push({ slot, kind: 'whisper', model, task, language: spoken === 'auto' ? '' : spoken });
  const direct = (slot, to) => steps.push({ slot, kind: 'canary', model: 'canary', from: spoken, to }); const known = DIRECT.includes(spoken);
  if (show === 'original' || show === spoken) { whisper('main'); return { steps, models: [quality] }; }
  if (known && DIRECT.includes(show) && (spoken === 'en' || show === 'en')) { direct('main', show); if (both) quality === 'turbo' ? whisper('second') : direct('second', spoken); }
  else if (show === 'en') { whisper('main', 'translate', quality === 'turbo' ? 'base' : quality); if (both) whisper('second'); }
  else if (translator) { whisper('second'); steps.push({ slot: 'main', kind: 'text', from: spoken, to: show, hideSource: !both }); }
  else return { steps: [], models: [], problem: DIRECT.includes(show) ? (spoken === 'auto' ? 'choose-spoken' : 'needs-translator') : 'needs-translator' };
  return { steps, models: [...new Set(steps.filter((s) => s.model).map((s) => s.model))] };
}
