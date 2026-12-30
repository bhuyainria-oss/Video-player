import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { captionPlan, heard, languageOf, sentences, spread, wrap } from '../src/shared/languages.js';
import { DEFAULTS, clean } from '../src/shared/settings.js';

const say = (o) => { const p = captionPlan(o); return p.problem ?? p.steps.map((s) => `${s.slot}:${s.kind}${s.model ? `(${s.model})` : ''}${s.to ? `>${s.to}` : s.task === 'translate' ? '>en' : ''}`).join(' '); };
test('from what is spoken to what is shown', () => {
  assert.equal(say({}), 'main:whisper(base)'); assert.equal(say({ spoken: 'de', show: 'de', quality: 'turbo' }), 'main:whisper(turbo)'); assert.equal(say({ spoken: 'en', show: 'bn' }), 'second:whisper(base) main:text>bn'); assert.equal(say({ spoken: 'auto', show: 'de', quality: 'tiny' }), 'second:whisper(tiny) main:text>de');
  assert.deepEqual(captionPlan({ spoken: 'en', show: 'de' }).models, ['base', 'translate']); assert.deepEqual(captionPlan({ spoken: 'en', show: 'sv', translator: 'deepl' }).models, ['base']); assert.equal(say({ spoken: 'en', show: 'sv' }), 'show-unknown'); assert.equal(say({ spoken: 'sv', show: 'en' }), 'spoken-unknown');
});
test('sentences are translated whole and put back into their subtitles', () => {
  const lines = ['We will have to search', 'the whole harbour\nbefore the morning.', '<i>Good night.</i>', '- Who is there?\n- Nobody.', '']; const g = sentences(lines);
  assert.deepEqual(g.map((x) => x.text), ['We will have to search the whole harbour before the morning.', 'Good night.', 'Who is there?', 'Nobody.']);
  const back = spread(lines.length, g, ['Wir müssen vor dem Morgen den ganzen Hafen absuchen.', 'Gute Nacht.', 'Wer ist da?', 'Niemand.'], 'de'); assert.equal(back[2], '<i>Gute Nacht.</i>'); assert.equal(back[3], '- Wer ist da?\n- Niemand.'); assert.equal(back[4], ''); assert.equal(`${back[0]} ${back[1]}`.replace(/\n/g, ' '), 'Wir müssen vor dem Morgen den ganzen Hafen absuchen.'); assert.ok(back[0].length > 10 && back[1].length > 10);
  assert.equal(wrap('In the storm we will have to search the whole harbour before the morning.', 'en').split('\n').length, 2); assert.equal(spread(2, sentences(['a b', 'c d']), ['一二三四五六'], 'zh').join('|'), '一二三|四五六');
});
test('what was heard: the right language, without repeats', () => {
  assert.equal(languageOf('早くおじいさんに', 'ko'), 'ja'); assert.equal(languageOf('気象庁', 'ja'), 'ja'); assert.equal(languageOf('开饭时间', 'yue'), 'zh'); assert.equal(languageOf('Guten Abend', 'de'), 'de'); assert.equal(languageOf('Hello', 'ja'), ''); assert.equal(languageOf('привіт', 'uk'), 'uk'); assert.equal(languageOf('سلام', 'fa'), 'fa');
  assert.equal(heard('1.9.2.1.9.1.9.5.5.5.5.5.5.5.5.5.5.5.5.5.5.5'), ''); assert.equal(heard('雪崩や屋根からの落雪にも十分注意するよう、などややややややや'), '雪崩や屋根からの落雪にも十分注意するよう、などや'); assert.equal(heard('<|ja|>持ち主 と はぐれ た 傘'), '持ち主とはぐれた傘'); assert.equal(heard('(音楽)'), ''); assert.equal(heard('No, no, no!'), 'No, no, no!'); assert.equal(heard('I am 18 years old.'), 'I am 18 years old.');
  assert.deepEqual(captionPlan({ spoken: 'ja', show: 'en' }).models, ['east', 'translate']); assert.deepEqual(captionPlan({ spoken: 'ja', show: 'en', quality: 'turbo' }).models, ['turbo', 'translate']);
});
test('DeepL: formatting survives, errors are clear', async () => {
  let got; const s = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; if (q.headers.authorization !== 'DeepL-Auth-Key ok:fx') return r.writeHead(403).end(); if (q.url.startsWith('/v2/languages')) return r.end('[{"language":"DE","name":"German"}]'); got = JSON.parse(b); r.end(JSON.stringify({ translations: got.text.map((t) => ({ text: `X ${t}` })) })); }); await new Promise((k) => s.listen(0, '127.0.0.1', k)); process.env.VESPEREEL_DEEPL = `http://127.0.0.1:${s.address().port}`;
  const { translateLines, targets } = await import('../src/main/translate.js'); assert.deepEqual(await targets('ok:fx'), [{ code: 'de', name: 'German' }]); assert.deepEqual(await translateLines(['<i>a</i> & b\nc', 'd < e'], { key: 'ok:fx', to: 'de', from: 'en', context: 'before' }), ['X <i>a</i> & b\nc', 'X d ‹ e']); assert.equal(got.target_lang, 'DE'); assert.equal(got.context, 'before'); await assert.rejects(translateLines(['a'], { key: 'no', to: 'de' }), /did not accept/); s.close();
});
test('settings only take values they can hold', () => { assert.equal(clean('capModel', 'huge'), 'base'); assert.equal(clean('webHeight', 2160), 2160); assert.ok('deeplKey' in DEFAULTS); });
