import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { captionPlan } from '../src/shared/languages.js';
import { DEFAULTS, clean } from '../src/shared/settings.js';

const say = (o) => { const p = captionPlan(o); return p.problem ?? p.steps.map((s) => `${s.slot}:${s.kind}${s.model ? `(${s.model})` : ''}${s.to ? `>${s.to}` : s.task === 'translate' ? '>en' : ''}`).join(' '); };
test('the shortest way from what is spoken to what is shown', () => {
  assert.equal(say({}), 'main:whisper(tiny)'); assert.equal(say({ spoken: 'de', show: 'de', quality: 'turbo' }), 'main:whisper(turbo)');
  assert.equal(say({ spoken: 'en', show: 'de' }), 'main:canary(canary)>de'); assert.equal(say({ spoken: 'en', show: 'de', both: true }), 'main:canary(canary)>de second:canary(canary)>en'); assert.equal(say({ spoken: 'en', show: 'de', both: true, quality: 'turbo' }), 'main:canary(canary)>de second:whisper(turbo)');
  assert.equal(say({ spoken: 'fr', show: 'en' }), 'main:canary(canary)>en'); assert.equal(say({ spoken: 'ja', show: 'en', quality: 'turbo' }), 'main:whisper(base)>en'); assert.equal(say({ spoken: 'auto', show: 'en' }), 'main:whisper(tiny)>en');
  assert.equal(say({ spoken: 'auto', show: 'de' }), 'choose-spoken'); assert.equal(say({ spoken: 'de', show: 'fr' }), 'needs-translator'); assert.equal(say({ spoken: 'en', show: 'bn' }), 'needs-translator'); assert.equal(say({ spoken: 'en', show: 'bn', translator: true }), 'second:whisper(tiny) main:text>bn');
});
test('DeepL: formatting survives, errors are clear', async () => {
  let got; const s = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; if (q.headers.authorization !== 'DeepL-Auth-Key ok:fx') return r.writeHead(403).end(); if (q.url.startsWith('/v2/languages')) return r.end('[{"language":"DE","name":"German"}]'); got = JSON.parse(b); r.end(JSON.stringify({ translations: got.text.map((t) => ({ text: `X ${t}` })) })); }); await new Promise((k) => s.listen(0, '127.0.0.1', k)); process.env.VESPEREEL_DEEPL = `http://127.0.0.1:${s.address().port}`;
  const { translateLines, targets } = await import('../src/main/translate.js'); assert.deepEqual(await targets('ok:fx'), [{ code: 'de', name: 'German' }]); assert.deepEqual(await translateLines(['<i>a</i> & b\nc', 'd < e'], { key: 'ok:fx', to: 'de', from: 'en', context: 'before' }), ['X <i>a</i> & b\nc', 'X d ‹ e']); assert.equal(got.target_lang, 'DE'); assert.equal(got.context, 'before'); await assert.rejects(translateLines(['a'], { key: 'no', to: 'de' }), /did not accept/); s.close();
});
test('settings only take values they can hold', () => { assert.equal(clean('capModel', 'huge'), 'tiny'); assert.equal(clean('webHeight', 2160), 2160); assert.ok('deeplKey' in DEFAULTS); });
