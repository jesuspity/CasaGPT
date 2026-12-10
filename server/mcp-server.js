#!/usr/bin/env node
// Servidor MCP (stdio) com as ferramentas do modo Agente do Casa GPT. O Codex
// (ChatGPT pela sua conta) usa estas ferramentas em vez das dele, para trabalhar
// só na pasta de trabalho da conversa e executar comandos no sandbox.
// Uso: node server/mcp-server.js <pasta-de-trabalho> <internet:0|1> <comandos:0|1>
import fs from 'node:fs';
import readline from 'node:readline';
import { TOOL_DEFINITIONS, runTool } from './lib/agentTools.js';

const [root, network = '1', commands = '1'] = process.argv.slice(2);
if (!root || !fs.existsSync(root)) {
  process.stderr.write('Pasta de trabalho inválida.\n');
  process.exit(1);
}
const ctx = { root: fs.realpathSync(root), network: network === '1', allowCommands: commands === '1' };

const send = message => process.stdout.write(`${JSON.stringify(message)}\n`);
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(message) {
  const { id, method, params = {} } = message;
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: params.protocolVersion || '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'casa-gpt-workspace', version: '1.0.0' },
      instructions: 'Ferramentas para trabalhar na pasta de trabalho desta conversa do Casa GPT.'
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') {
    return reply(id, { tools: TOOL_DEFINITIONS.map(t => ({ name: t.name, description: t.description, inputSchema: t.parameters })) });
  }
  if (method === 'tools/call') {
    try {
      const result = await runTool(params.name, params.arguments || {}, ctx);
      return reply(id, { content: [{ type: 'text', text: String(result.output) }], isError: false, structuredContent: { summary: result.summary, changed: result.changed || [] } });
    } catch (error) {
      return reply(id, { content: [{ type: 'text', text: `ERRO: ${error.message}` }], isError: true });
    }
  }
  if (id === undefined) return undefined; // notificações (ex.: notifications/initialized)
  return fail(id, -32601, `Método não suportado: ${method}`);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); } catch { return; }
  handle(message).catch(error => message.id !== undefined && fail(message.id, -32603, error.message));
});
