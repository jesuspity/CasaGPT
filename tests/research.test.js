import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { tempEnv } from './helpers.js';

const dir = tempEnv('research');
const { runResearch } = await import('../server/lib/research.js');

const prompts = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const payload = JSON.parse(body);
    const system = payload.messages[0].content;
    prompts.push(system);
    let content = '';
    if (/planeja pesquisas/.test(system)) content = '```json\n{"consultas":["norma nbr 5410 queda de tensão","voltage drop limit"],"foco":"x"}\n```';
    else if (/revisa uma pesquisa/.test(system)) content = '{"consultas":["limite em circuitos terminais"]}';
    else content = `Segue o relatório.\n\n~~~~artefato\ntipo: documento\nid: pesquisa\ntitulo: Queda de tensão\n---\n# Resumo\nA queda máxima é 4% [1].\n\n## Fontes\n[1] ${payload.messages[1].content.match(/\[1\] (.*)/)?.[1]}\n~~~~`;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ model: 'f', choices: [{ message: { content } }] }));
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const provider = { id: 'fake', name: 'Fake', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'k', enabled: true };

test('pesquisa profunda: planeja, pesquisa, lê, aprofunda e escreve o relatório com fontes', async () => {
  const searched = []; const read = [];
  const deps = {
    webSearch: async q => { searched.push(q); return { results: [1, 2, 3].map(i => ({ title: `T${i} ${q}`, url: `https://site${i}.exemplo/${encodeURIComponent(q)}`, snippet: 's' })), output: '' }; },
    readUrl: async url => { read.push(url); if (url.includes('site3')) throw new Error('bloqueado'); return { url, title: `Título de ${url.slice(8, 20)}`, output: `Conteúdo de ${url}` }; }
  };
  const events = [];
  const result = await runResearch({ provider, model: 'f', messages: [{ role: 'user', content: 'Qual o limite de queda de tensão?' }], onEvent: e => events.push(e), deps });
  assert.deepEqual(searched, ['norma nbr 5410 queda de tensão', 'voltage drop limit', 'limite em circuitos terminais']);
  assert.ok(read.length >= 4 && read.length <= 10);
  const text = events.filter(e => e.type === 'text').map(e => e.delta).join('');
  assert.match(text, /artefato/); assert.match(text, /\[1\]/);
  assert.ok(result.sources.length > 0 && result.sources.every(s => s.n > 0 && s.url.startsWith('https://')));
  assert.ok(events.some(e => e.type === 'tool' && e.step.name === 'read_url' && e.step.status === 'error'));
  assert.ok(events.some(e => e.type === 'status' && /Escrevendo o relatório/.test(e.status)));
  assert.ok(prompts.some(p => /SOMENTE as fontes numeradas/.test(p)));
});

test('sem nenhuma fonte legível, avisa em vez de inventar', async () => {
  const deps = { webSearch: async () => ({ results: [] }), readUrl: async () => { throw new Error('x'); } };
  const events = [];
  const result = await runResearch({ provider, model: 'f', messages: [{ role: 'user', content: 'tema' }], onEvent: e => events.push(e), deps });
  assert.deepEqual(result.sources, []);
  assert.match(events.filter(e => e.type === 'text').map(e => e.delta).join(''), /Não consegui ler nenhuma fonte/);
});

test.after(() => { fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });
