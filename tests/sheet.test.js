import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet, evaluateSheet, toCsv, excelFormula, toNumber } from '../src/sheet.js';

test('lê CSV e calcula fórmulas', () => {
  const rows = parseSheet('Item,Qtd,Preço,Total\nCafé,2,"10,50",=B2*C2\nPão,3,4,=B3*C3\nSoma,,,=SOMA(D2:D3)\nMédia,,,"=MEDIA(D2:D3)"\nSe,,,"=SE(D4>30;1;0)"');
  const v = evaluateSheet(rows);
  assert.equal(v[1][3], 21);
  assert.equal(v[3][3], 33);
  assert.equal(v[4][3], 16.5);
  assert.equal(v[5][3], 1);
  assert.equal(parseSheet(toCsv(rows))[1][2], '10,50');
});

test('tabela markdown, erros e Excel', () => {
  const rows = parseSheet('| a | b |\n|---|---|\n| 1 | =A2/0 |\n| =A3 | =FOO( |');
  const v = evaluateSheet(rows);
  assert.equal(v[1][1], '#DIV/0');
  assert.equal(v[2][0], '#CICLO');
  assert.equal(v[2][1], '#ERRO');
  assert.equal(excelFormula('=SOMA(B2:B3;1)'), 'SUM(B2:B3,1)');
  assert.equal(toNumber('1.234,5'), 1234.5);
  assert.equal(toNumber('12%'), 0.12);
});
