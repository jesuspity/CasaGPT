import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CASA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-errlog-'));
const { logError, readErrors, summarizeErrors, clearErrors } = await import('../server/lib/errorlog.js');

test('grava, mascara segredos, resume e apaga', () => {
  logError({ kind: 'modelo', user: 'ana', provider: 'Groq', model: 'x', message: 'falhou com Bearer abc123segredo e key=sk-1234567890abcdefghij', category: 'auth' });
  logError({ kind: 'interface', user: 'ana', message: 'TypeError: x is undefined' });
  const { errors, total } = readErrors();
  assert.equal(total, 2);
  assert.equal(errors[0].kind, 'interface');
  assert.ok(!JSON.stringify(errors).includes('abc123segredo'));
  assert.ok(!JSON.stringify(errors).includes('1234567890abcdefghij'));
  assert.equal(readErrors({ kind: 'modelo' }).errors.length, 1);
  assert.equal(summarizeErrors()[0].count, 1);
  clearErrors();
  assert.equal(readErrors().total, 0);
});
