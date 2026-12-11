// Servidor MCP mínimo (stdio) só para testes: expõe a ferramenta "eco".
import readline from 'node:readline';
const send = m => process.stdout.write(`${JSON.stringify(m)}\n`);
readline.createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line);
  if (m.id !== undefined && !['initialize', 'tools/list', 'tools/call'].includes(m.method)) send(m.method === 'ping' ? { jsonrpc: '2.0', id: m.id, result: {} } : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'eco', version: '1' } } });
  if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'eco', description: 'devolve o texto', inputSchema: { type: 'object', properties: { texto: { type: 'string' } } } }, { name: process.env.EXTRA_TOOL || 'segunda', description: 'x', inputSchema: { type: 'object' } }] } });
  if (m.method === 'tools/call') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: `ECO-OK: ${m.params?.arguments?.texto ?? ''} (segredo: ${process.env.SEGREDO_X || 'nenhum'})` }], isError: false } });
});
