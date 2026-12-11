import test from 'node:test';
import assert from 'node:assert/strict';
import { tierOf } from '../src/modelTiers.js';
import { isLocalProvider } from '../server/lib/providers.js';

test('nível de inteligência estimado pelo nome', () => {
  const t = id => tierOf({ id, name: id });
  assert.equal(t('claude-opus-4'), 'top');
  assert.equal(t('gpt-4o-mini'), 'fast');
  assert.equal(t('gemini-2.5-flash'), 'fast');
  assert.equal(t('gemini-2.5-pro'), 'top');
  assert.equal(t('llama-3.1-8b-instant'), 'fast');
  assert.equal(t('llama-3.3-70b-versatile'), 'balanced');
  assert.equal(t('gemma3:4b'), 'fast');
  assert.equal(t('deepseek-reasoner'), 'top');
  assert.equal(t('qwen3-32b'), 'balanced');
  assert.equal(tierOf({ id: 'x-model', name: 'x', effort: { levels: ['low', 'xhigh'], default: 'low' } }), 'top');
  assert.equal(tierOf({ id: 'x-model', name: 'x', effort: { levels: ['low'], default: 'low' } }), 'balanced');
});

test('servidor local x remoto', () => {
  assert.equal(isLocalProvider({ baseURL: 'http://127.0.0.1:11434/v1' }), true);
  assert.equal(isLocalProvider({ baseURL: 'http://localhost:31415/v1' }), true);
  assert.equal(isLocalProvider({ baseURL: 'http://192.168.0.20:8080/v1' }), true);
  assert.equal(isLocalProvider({ baseURL: 'https://api.groq.com/openai/v1' }), false);
  assert.equal(isLocalProvider({ type: 'chatgpt', baseURL: '' }), false);
});
