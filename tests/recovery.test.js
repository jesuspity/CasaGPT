import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failureKind, fitMessages, estimateTokens, withRecovery, errorHint, promptBudget } from '../server/lib/recovery.js';

test('classifica as falhas relatadas', () => {
  assert.equal(failureKind('Groq: Please reduce the length of the messages or completion.'), 'context');
  assert.equal(failureKind("FreeLLM API: The request is too large for every available candidate's context/token window."), 'context');
  assert.equal(failureKind('OpenRouter: Provider returned error (x:free is temporarily rate-limited upstream. Please retry shortly)'), 'transient');
  assert.equal(failureKind('FreeLLM API: AI Horde API error 503: No worker is currently serving the model'), 'transient');
  assert.equal(failureKind('OpenRouter: Provider returned error ({"error":{"message":"content safety screening is temporarily unavailable"}})'), 'transient');
  assert.equal(failureKind('FreeLLM API: All 1 attempted provider key(s) failed authentication. FreeModel API error 401'), 'auth');
  assert.match(errorHint('content safety screening is temporarily unavailable'), /filtro de segurança/);
});

test('encolhe a conversa para caber no contexto', () => {
  const long = 'palavra '.repeat(4000);
  const messages = [{ role: 'system', content: 'S'.repeat(4000) }, ...Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: long })), { role: 'user', content: 'pergunta final' }];
  const budget = promptBudget(4096);
  const { messages: out, steps } = fitMessages(messages, budget, { liteSystem: 'curto' });
  assert.ok(estimateTokens(out) <= budget, `${estimateTokens(out)} > ${budget}`);
  assert.equal(out.at(-1).content, 'pergunta final');
  assert.ok(steps.length > 0);
});

test('tenta de novo com a conversa menor e após falha passageira', async () => {
  let calls = 0;
  const messages = [{ role: 'system', content: 'x'.repeat(20000) }, { role: 'user', content: 'oi' }];
  const out = await withRecovery({
    messages, waits: [1],
    attempt: async msgs => {
      calls += 1;
      if (calls === 1) throw new Error('Please reduce the length of the messages');
      if (calls === 2) throw new Error('temporarily rate-limited upstream');
      return estimateTokens(msgs);
    }
  });
  assert.equal(calls, 3);
  assert.ok(out.result < estimateTokens(messages));
});

test('não repete se a resposta já começou', async () => {
  let calls = 0;
  await assert.rejects(withRecovery({ messages: [{ role: 'user', content: 'oi' }], hasOutput: () => true, attempt: async () => { calls += 1; throw new Error('rate limit'); } }));
  assert.equal(calls, 1);
});
