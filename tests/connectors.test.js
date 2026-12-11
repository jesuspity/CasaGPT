import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempEnv } from './helpers.js';

const dir = tempEnv('connectors');
const c = await import('../server/lib/connectors.js');
const echo = fileURLToPath(new URL('./fixtures/echo-mcp.js', import.meta.url));

test('criar conector: segredos não voltam ao navegador e o arquivo fica restrito', () => {
  const made = c.createConnector({ name: 'Eco', type: 'stdio', command: process.execPath, args: echo, env: { EXTRA_TOOL: 'terceira', SEGREDO_X: 'valor-secreto' }, enabled: true });
  assert.deepEqual(made.args, [echo]);
  assert.ok(!JSON.stringify(made).includes('valor-secreto'));
  assert.deepEqual(made.envSet, { EXTRA_TOOL: true, SEGREDO_X: true });
  const file = path.join(process.env.CASA_DATA_DIR, 'connectors.json');
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  assert.ok(!JSON.stringify(c.listConnectors()).includes('valor-secreto'));
});

test('editar mantém o segredo quando vem __keep__; nomes de variável inválidos são recusados', () => {
  const [item] = c.listConnectors();
  c.updateConnector(item.id, { name: 'Eco 2', type: 'stdio', command: process.execPath, args: [echo], env: { EXTRA_TOOL: '__keep__', SEGREDO_X: '__keep__' } });
  const stored = JSON.parse(fs.readFileSync(path.join(process.env.CASA_DATA_DIR, 'connectors.json'), 'utf8')).connectors[0];
  assert.equal(stored.env.SEGREDO_X, 'valor-secreto');
  assert.throws(() => c.createConnector({ name: 'x', type: 'stdio', command: 'a', env: { 'minuscula': '1' } }), /inválido/);
  assert.throws(() => c.createConnector({ name: 'x', type: 'http', url: 'http://inseguro.exemplo' }), /https/);
  assert.throws(() => c.createConnector({ name: '', type: 'stdio', command: 'a' }), /nome/);
});

test('argumentos do Codex: segredos vão por variável de ambiente, nunca na linha de comando', () => {
  const list = c.enabledConnectors();
  const { args, env } = c.codexConnectorArgs([...list, { id: 'kremoto', type: 'http', url: 'https://x.exemplo/mcp', token: 'tok-secreto', name: 'R' }]);
  const joined = args.join(' ');
  assert.match(joined, /mcp_servers\.[a-z0-9_]+\.command=/);
  assert.match(joined, /env_vars=\["EXTRA_TOOL","SEGREDO_X"\]/);
  assert.ok(!joined.includes('valor-secreto') && !joined.includes('tok-secreto'));
  assert.equal(env.SEGREDO_X, 'valor-secreto');
  assert.match(joined, /bearer_token_env_var="CASA_CONN_KREMOTO_TOKEN"/);
  assert.equal(env.CASA_CONN_KREMOTO_TOKEN, 'tok-secreto');
  assert.match(c.connectorPrompt(list), /confirmação/);
});

test('testar conexão lista as ferramentas do servidor MCP (e usa as variáveis do conector)', async () => {
  const [item] = c.listConnectors();
  const result = await c.testConnector(item.id);
  assert.deepEqual(result.tools, ['eco', 'terceira']);
  c.updateConnector(item.id, { name: 'Quebrado', type: 'stdio', command: '/nao/existe/programa', args: [] });
  await assert.rejects(c.testConnector(item.id), /Não consegui iniciar|encerrou/);
  assert.equal(c.deleteConnector(item.id), true);
  assert.equal(c.listConnectors().length, 0);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
