import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMath } from '../src/mathText.js';
import { parseChartSpec } from '../src/chartSpec.js';

test('fórmulas: \\( \\) e \\[ \\] viram $ e $$', () => {
  assert.equal(normalizeMath('A fórmula \\(x^2\\) vale.'), 'A fórmula $x^2$ vale.');
  assert.match(normalizeMath('\\[ x = 1 \\]'), /\$\$\n\s*x = 1\n\s*\$\$/);
});

test('dinheiro com R$ não vira fórmula', () => {
  const text = 'Custa R$ 10 e depois R$ 20.';
  assert.doesNotMatch(normalizeMath(text), /(^|[^\\])\$ 10/);
});

test('blocos de código não são alterados', () => {
  const code = '```js\nconst a = "\\\\(x\\\\)";\n```';
  assert.equal(normalizeMath(code), code);
});

test('gráfico: aceita nomes em português e JSON com vírgula sobrando', () => {
  const spec = parseChartSpec('{ "tipo": "barra", "rotulos": ["a","b"], "series": [{"nome": "S", "dados": [1,2],}], }');
  assert.equal(spec.type, 'bar');
  assert.deepEqual(spec.labels, ['a', 'b']);
  assert.deepEqual(spec.series[0].data, [1, 2]);
  assert.equal(spec.series[0].name, 'S');
});

test('gráfico: JSON inválido gera erro claro', () => {
  assert.throws(() => parseChartSpec('isso não é json'));
});
