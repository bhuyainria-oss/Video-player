// Runs apart from the app, so recognising speech never makes playback stutter.
const path = require('node:path');
const port = process.parentPort;
let vad, recs = [], heard = 0, lastSay = 0;

port.on('message', ({ data }) => {
  try {
    if (data.init) return init(data.init);
    if (data.pcm) { feed(data.pcm); port.postMessage({ credit: 1 }); }
    if (data.end) { vad.flush(); drain(); port.postMessage({ done: true }); }
  } catch (err) { port.postMessage({ error: String(err?.message ?? err) }); }
});
function init({ steps, vad: vadFile }) {
  const sherpa = require('sherpa-onnx-node');
  const numThreads = Math.max(1, Math.min(6, Math.floor(require('node:os').cpus().length / 2)));
  const make = (step) => {
    const at = (f) => path.join(step.dir, f); const model = step.kind === 'canary'
      ? { canary: { encoder: at('encoder.int8.onnx'), decoder: at('decoder.int8.onnx'), srcLang: step.from, tgtLang: step.to, usePnc: 1 }, tokens: at('tokens.txt') }
      : { whisper: { encoder: at(`${step.model}-encoder.int8.onnx`), decoder: at(`${step.model}-decoder.int8.onnx`), language: step.language, task: step.task, tailPaddings: -1 }, tokens: at(`${step.model}-tokens.txt`) };
    return { slot: step.slot, lang: step.kind === 'canary' ? step.to : step.task === 'translate' ? 'en' : step.language, rec: new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { ...model, numThreads, provider: 'cpu', debug: 0 } }) };
  };
  recs = steps.map(make);
  vad = new sherpa.Vad({ sileroVad: { model: vadFile, threshold: 0.5, minSpeechDuration: 0.25, minSilenceDuration: 0.35, maxSpeechDuration: 7, windowSize: 512 }, sampleRate: 16000, numThreads: 1, debug: 0 }, 60);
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
    for (const { slot, lang, rec } of recs) {
      const s = rec.createStream(); s.acceptWaveform({ samples: seg.samples, sampleRate: 16000 }); rec.decode(s);
      const r = rec.getResult(s); const text = r.text.trim();
      // The models describe noises in brackets and repeat themselves on music; neither helps a viewer.
      if (text && !/^[\[(♪].*[\])♪]$/.test(text) && !/^(.{1,12}?)\1{4,}/.test(text)) for (const cue of split(text, seg.start / 16000, seg.samples.length / 16000)) port.postMessage({ cue: { ...cue, slot, lang: lang || (r.lang ?? '').replace(/[^a-z]/g, '') } });
    }
  }
}
/** Long sentences become several cues of at most two short lines. */
function split(text, start, length) {
  const parts = []; let cur = ''; const spaced = /\s/.test(text) || text.length < 24; // Chinese, Japanese and Thai are written without spaces
  const push = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
  for (const w of spaced ? text.split(/\s+/) : text) {
    if (cur && cur.length + w.length + 1 > (spaced ? 80 : 30)) push();
    cur += spaced && cur ? ` ${w}` : w;
    // End a line where a sentence ends, or at a comma once it is long enough.
    if ((/[.!?…。！？]["”»']?$/.test(w) && cur.length > 12) || (/[,;:،、，]$/.test(w) && cur.length > (spaced ? 48 : 18))) push();
  }
  push();
  const total = parts.reduce((a, p) => a + p.length, 0); let t = start;
  return parts.map((p) => { const d = (length * p.length) / total; const c = { s: t, e: t + d + 0.15, t: wrap(p) }; t += d; return c; });
}
function wrap(p) { if (p.length <= 42) return p; const mid = p.length / 2; let best = -1; for (let i = p.indexOf(' '); i > 0; i = p.indexOf(' ', i + 1)) if (best < 0 || Math.abs(i - mid) < Math.abs(best - mid)) best = i; return best > 0 ? `${p.slice(0, best)}\n${p.slice(best + 1)}` : p; }
