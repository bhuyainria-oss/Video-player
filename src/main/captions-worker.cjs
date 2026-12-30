// Runs apart from the app, so recognising speech never makes playback stutter.
const path = require('node:path');
const port = process.parentPort;
let shared; const ready = import('../shared/languages.js').then((m) => { shared = m; });
let vad, recs = [], heard = 0, lastSay = 0;

port.on('message', async ({ data }) => {
  try {
    if (!shared) await ready;
    if (data.init) return init(data.init);
    if (data.pcm) { feed(data.pcm); port.postMessage({ credit: 1 }); }
    if (data.end) { vad.flush(); drain(); port.postMessage({ done: true }); }
  } catch (err) { port.postMessage({ error: String(err?.message ?? err) }); }
});
function init({ steps, vad: vadFile }) {
  const sherpa = require('sherpa-onnx-node');
  const numThreads = Math.max(1, Math.min(6, Math.floor(require('node:os').cpus().length / 2)));
  const make = (step) => {
    const at = (f) => path.join(step.dir, f); const config = (language) => ({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { ...(step.model === 'east' ? { senseVoice: { model: at('model.int8.onnx'), language: 'auto', useInverseTextNormalization: 1 }, tokens: at('tokens.txt') } : { whisper: { encoder: at(`${step.model}-encoder.int8.onnx`), decoder: at(`${step.model}-decoder.int8.onnx`), language, task: step.task, tailPaddings: -1 }, tokens: at(`${step.model}-tokens.txt`) }), numThreads, provider: 'cpu', debug: 0 } });
    return { slot: step.slot, model: step.model, lang: step.language, config, rec: new sherpa.OfflineRecognizer(config(step.language)) };
  };
  recs = steps.map(make);
  vad = new sherpa.Vad({ sileroVad: { model: vadFile, threshold: 0.5, minSpeechDuration: 0.25, minSilenceDuration: 0.6, maxSpeechDuration: 16, windowSize: 512 }, sampleRate: 16000, numThreads: 1, debug: 0 }, 60);
  port.postMessage({ ready: true, credit: 4 });
}
let left = new Float32Array(0);
function feed(bytes) {
  const n = bytes.byteLength >> 1; const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  const all = new Float32Array(left.length + n); all.set(left);
  for (let i = 0; i < n; i++) all[left.length + i] = view.getInt16(i * 2, true) / 32768;
  let i = 0; for (; i + 512 <= all.length; i += 512) { vad.acceptWaveform(all.subarray(i, i + 512)); heard += 512; if (!vad.isEmpty()) drain(); }
  left = all.slice(i);
  if (heard - lastSay > 16000) { lastSay = heard; port.postMessage({ upTo: heard / 16000 }); }
}
function drain() {
  while (!vad.isEmpty()) {
    const seg = vad.front(false); vad.pop(); // copies, because this process may not share native memory
    for (const one of recs) {
      const { slot, rec } = one; const s = rec.createStream(); if (one.model !== 'east') s.setOption('max_tokens_per_second', '12'); // fast Japanese or Hindi needs more than the usual 6
      s.acceptWaveform({ samples: seg.samples, sampleRate: 16000 }); rec.decode(s); const r = rec.getResult(s); const text = shared.heard(r.text); if (!text) continue;
      const seconds = seg.samples.length / 16000; const lang = one.lang || settle(one, shared.languageOf(text, (r.lang ?? '').replace(/[^a-z]/g, '')), seconds);
      split(text, seg.start / 16000, seconds, lang, r).forEach((cue, i, all) => port.postMessage({ cue: { ...cue, slot, lang, more: i < all.length - 1 } }));
    }
  }
}
/**
 * Whisper guesses the language of every sentence anew, and short or noisy ones come out wrong. The guesses are
 * weighed by length, and once one language is clearly ahead it is used for the rest of the film.
 */
const votes = {}; let weighed = 0;
function settle(one, guess, seconds) {
  if (guess) { votes[guess] = (votes[guess] ?? 0) + seconds; weighed += seconds; } const [best, share] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0] ?? [guess, 0];
  if (weighed >= (['ja', 'ko', 'th', 'bn', 'he', 'el'].includes(best) ? 4 : 12) && share / weighed >= 0.7) { one.lang = best; try { if (one.model !== 'east') one.rec.setConfig(one.config(best)); } catch { /* the guess per sentence still works */ } port.postMessage({ language: best }); }
  return best;
}
const SPACELESS = new Set(['ja', 'zh', 'th', 'km', 'my']);
/** Long sentences become several cues of at most two short lines, broken between words and best at a comma. */
function split(text, start, length, lang, result) {
  const spaceless = SPACELESS.has(lang) || (!/\s/.test(text) && text.length > 24); const most = spaceless ? (lang === 'th' ? 60 : 32) : 80;
  const words = spaceless ? [...new Intl.Segmenter(lang || 'ja', { granularity: 'word' }).segment(text)].map((x) => x.segment) : text.split(/\s+/); const parts = []; let cur = '';
  const push = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
  for (const w of words) {
    if (cur && cur.length + w.length + 1 > most && !/^[、。，！？,.!?]/.test(w)) push(); cur += spaceless || !cur ? w : ` ${w}`;
    if ((/[.!?…。！？।؟]["”»'」』]?$/.test(w) && cur.length > (spaceless ? 5 : 12)) || (/[,;:،、，]$/.test(w) && cur.length > most * 0.55)) push();
  }
  push(); const last = parts.at(-1); if (parts.length > 1 && last.length < most * 0.12 && parts.at(-2).length + last.length < most * 1.25) { parts.pop(); parts[parts.length - 1] += (spaceless ? '' : ' ') + last; }
  // Some models say when each word was spoken; otherwise time is shared out by length.
  const total = parts.reduce((a, p) => a + p.length, 0); const at = clockOf(result, length); let done = 0;
  return parts.map((p) => { const a = at(done / total); done += p.length; const b = at(done / total); return { s: start + a, e: start + Math.max(b, a + 0.6) + (done === total ? 0.25 : 0), t: shared.wrap(p, lang) }; });
}
function clockOf(r, length) {
  const t = r?.timestamps; const k = r?.tokens; if (!t?.length || t.length !== k?.length) return (x) => x * length; const sizes = k.map((x) => x.replace(/<\|[^|]*\|>|[\s\u2581]/g, '').length); const all = sizes.reduce((a, b) => a + b, 0) || 1;
  return (x) => { if (x >= 0.999) return length; let n = 0; for (let i = 0; i < k.length; i++) { if (n >= x * all - 0.01 && sizes[i]) return Math.min(length, t[i]); n += sizes[i]; } return length; };
}
