import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { location: { hostname: '127.0.0.1', origin: 'http://127.0.0.1:3210', protocol: 'http:', host: '127.0.0.1:3210', search: '', hash: '' }, addEventListener() {}, dispatchEvent() {} };
const { cleanForSpeech, splitSpeech } = await import('../src/speech.js');

test('texto falado: sem código, links, símbolos e citações', () => {
  const out = cleanForSpeech('# Título\n\nVeja **isto** em https://exemplo.com e [o guia](https://x.y) [1].\n\n```js\nconst a = 1;\n```\n\n- item um\n- item dois');
  assert.ok(!/[*#`]|https?:|const a/.test(out), out);
  assert.match(out, /bloco de código omitido/);
  assert.match(out, /o guia/);
  assert.match(out, /item um/);
});

test('artefato vira aviso curto', () => {
  assert.match(cleanForSpeech('Pronto.\n\n~~~~artefato\ntipo: documento\ntitulo: Relatório X\n---\n# Texto longo\n~~~~'), /Criei um artefato: Relatório X/);
});

test('divisão em pedaços respeita o limite', () => {
  const parts = splitSpeech('Frase um. Frase dois. Frase três. '.repeat(30), 100);
  assert.ok(parts.length > 5 && parts.every(p => p.length <= 140));
});
