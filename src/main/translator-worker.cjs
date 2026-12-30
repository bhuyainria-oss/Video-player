// Translates text on this computer, in its own process so that films keep playing smoothly.
const ort = require('onnxruntime-node'); const { readFileSync } = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const port = process.parentPort ?? { on: (n, f) => process.on(n, (m) => f({ data: m })), postMessage: (m) => process.send(m) };
let tok, enc, dec; const START = 2; const END = 1; const MAX = 200; const SHAPE = [6, 1, 1, 512, 256]; const SIZE = 6 * 512 * 256;
const ints = (a, shape) => new ort.Tensor('int64', BigInt64Array.from(a, BigInt), shape);
async function load(dir) {
  const { Tokenizer } = await import('@huggingface/tokenizers'); const json = (f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')); tok = new Tokenizer(json('tokenizer.json'), json('tokenizer_config.json'));
  const o = { intraOpNumThreads: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))), executionProviders: ['cpu'], logSeverityLevel: 3 }; enc = await ort.InferenceSession.create(path.join(dir, 'encoder.onnx'), o); dec = await ort.InferenceSession.create(path.join(dir, 'decoder.onnx'), o);
}
async function one(text, from, to) {
  const ids = [START, tok.token_to_id(`<src=${from}>`), tok.token_to_id(`<tgt=${to}>`), ...tok.encode(text, { add_special_tokens: false }).ids.slice(0, 180), END]; const mask = ints(ids.map(() => 1), [1, ids.length]);
  const c = await enc.run({ tokens: ints(ids, [1, ids.length]), attention_mask: mask }); let k = new ort.Tensor('float32', new Float32Array(SIZE), SHAPE); let v = new ort.Tensor('float32', new Float32Array(SIZE), SHAPE); const out = []; let id = START; const limit = Math.min(MAX, ids.length * 3 + 12);
  for (let i = 0; i < limit; i++) {
    const r = await dec.run({ tokens: ints([id], [1, 1]), in_n_layer_self_k_cache: k, in_n_layer_self_v_cache: v, n_layer_cross_k: c.n_layer_cross_k, n_layer_cross_v: c.n_layer_cross_v, attention_mask: mask, offset: ints([i], [1]) });
    k = r.out_n_layer_self_k_cache; v = r.out_n_layer_self_v_cache; const l = r.logits.data; let m = 0; for (let j = 1; j < l.length; j++) if (l[j] > l[m]) m = j; if (m === END) break; out.push(m); id = m;
  }
  return tok.decode(out, { skip_special_tokens: true });
}
let line = Promise.resolve(); let ready = null;
port.on('message', ({ data: m }) => {
  if (m.dir) { ready = load(m.dir); ready.then(() => port.postMessage({ ready: true }), (e) => port.postMessage({ failed: e.message })); return; }
  line = line.then(async () => { try { await ready; const out = []; for (const t of m.texts) out.push(await one(t, m.from, m.to)); port.postMessage({ id: m.id, out }); } catch (e) { port.postMessage({ id: m.id, error: e.message }); } });
});
