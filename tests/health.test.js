import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempEnv } from './helpers.js';

const dir = tempEnv('health');
const { classify, recordHealth, healthMap } = await import('../server/lib/health.js');

test('classifica falhas permanentes e temporárias', () => {
  assert.equal(classify('Google: This model models/gemini-2.5-flash is no longer available to new users.'), 'broken');
  assert.equal(classify('Google: This model only supports Interactions API.'), 'broken');
  assert.equal(classify('FreeModel: Insufficient balance'), 'broken');
  assert.equal(classify('FreeLLM API: Every routed provider reports the model as not found or removed upstream'), 'broken');
  assert.equal(classify("OpenRouter: The toolcall model requires a non-empty 'tools' array"), 'broken');
  assert.equal(classify('Google: You exceeded your current quota, please check your plan'), 'limited');
  assert.equal(classify('OpenRouter: temporarily rate-limited upstream'), 'limited');
  assert.equal(classify('The operation was aborted due to timeout'), 'limited');
  assert.equal(classify(''), 'ok');
});

test('registro: sucesso limpa a falha', () => {
  recordHealth('p::m', 'Insufficient balance');
  assert.equal(healthMap()['p::m'].status, 'broken');
  recordHealth('p::m', '');
  assert.equal(healthMap()['p::m'].status, 'ok');
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
