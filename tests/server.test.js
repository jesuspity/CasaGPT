// Teste de ponta a ponta: sobe o servidor de verdade (dados temporários) com um provedor de IA falso.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tempEnv } from './helpers.js';

const dir = tempEnv('server');
const data = process.env.CASA_DATA_DIR;
fs.mkdirSync(data, { recursive: true });
const PORT = 3400 + Math.floor(Math.random() * 400);
const API = `http://127.0.0.1:${PORT}/api`;
let calls = 0;

// Provedor falso (formato OpenAI): devolve o texto do "system" que recebeu, para conferirmos o que chegou ao modelo.
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/audio/speech')) { res.setHeader('Content-Type', 'audio/mpeg'); return res.end(Buffer.from('ID3-fake-audio-' + JSON.parse(body).voice + (JSON.parse(body).instructions ? '-instr' : ''))); }
    if (req.url.endsWith('/images/generations')) return res.end(JSON.stringify({ data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' }] }));
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'fake-1' }, { id: 'fake-2' }] }));
    calls += 1;
    const payload = JSON.parse(body || '{}');
    const system = payload.messages.find(m => m.role === 'system')?.content || '';
    const user = payload.messages.filter(m => m.role === 'user').at(-1)?.content || '';
    if (String(user).includes('FAZ-ARTEFATO')) return res.end(JSON.stringify({ model: payload.model, choices: [{ message: { content: 'Pronto.\n\n```artefato\ntipo: html\nid: pagina\ntitulo: Página teste\n---\n<!doctype html><p>versao-ia</p>\n```' } }] }));
    res.end(JSON.stringify({ model: payload.model, choices: [{ message: { content: `[${calls}] SYSTEM<<${system}>> USER<<${typeof user === 'string' ? user : ''}>>` } }] }));
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const fakePort = fake.address().port;

fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
  apisFile: path.join(dir, 'nao-existe.json'), chatgptAdded: true, systemPrompt: 'Base.', imageProviderId: 'fake', imageModel: 'img-1', ttsProviderId: 'fake', ttsModel: 'gpt-4o-mini-tts', ttsVoice: 'coral',
  providers: [{ id: 'fake', name: 'Fake', baseURL: `http://127.0.0.1:${fakePort}/v1`, apiKey: 'k', enabled: true }]
}));
fs.writeFileSync(process.env.CASA_USERS_FILE, JSON.stringify({ usuarios: [
  { usuario: 'admin', senha: 'Admin#2026x', nome: 'Admin', admin: true },
  { usuario: 'ana', senha: 'ana-senha-1', nome: 'Ana' },
  { usuario: 'bia', senha: 'bia-senha-1', nome: 'Bia' }
] }));

const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), CASA_TUNNEL: '0' }, stdio: 'ignore' });
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${API}/ping`)).ok) break; } catch { /* aguardando */ }
  await new Promise(r => setTimeout(r, 250));
}

async function login(username, password) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  return (await r.json()).token;
}
const client = token => async (method, route, json) => {
  const r = await fetch(API + route, { method, headers: { Authorization: `Bearer ${token}`, ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
async function send(token, chatId, fields) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const r = await fetch(`${API}/chats/${chatId}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await r.text();
  const events = text.split('\n\n').map(b => b.split('\n').find(l => l.startsWith('data:'))).filter(Boolean).map(l => JSON.parse(l.slice(5)));
  return events.find(e => e.type === 'done')?.message;
}

const tokens = { admin: await login('admin', 'Admin#2026x'), ana: await login('ana', 'ana-senha-1'), bia: await login('bia', 'bia-senha-1') };
const admin = client(tokens.admin);
const ana = client(tokens.ana);
const bia = client(tokens.bia);
const state = {};

test('o provedor falso aparece como modelo', async () => {
  const { body } = await ana('GET', '/status');
  assert.ok(body.models.some(m => m.key === 'fake::fake-1'));
});

test('instruções pessoais, memória e instruções do projeto chegam ao modelo', async () => {
  await ana('PUT', '/prefs', { about: 'Sou engenheira', style: 'Seja breve' });
  await ana('POST', '/memory', { text: 'Uso a norma NBR 5410' });
  const { body: { project } } = await ana('POST', '/projects', { name: 'Obra X', instructions: 'Termine com ZULU.' });
  const { body: { chat } } = await ana('POST', '/chats', { projectId: project.id });
  state.chat = chat.id;
  const answer = await send(tokens.ana, chat.id, { text: 'Olá', model: 'fake::fake-1' });
  assert.match(answer.text, /Sou engenheira/);
  assert.match(answer.text, /Seja breve/);
  assert.match(answer.text, /NBR 5410/);
  assert.match(answer.text, /PROJETO "Obra X"/);
  assert.match(answer.text, /Termine com ZULU\./);
  assert.match(answer.text, /Base\./);
});

test('refazer guarda a resposta anterior como versão e dá para trocar', async () => {
  const again = await send(tokens.ana, state.chat, { model: 'fake::fake-2', regenerate: '1' });
  assert.equal(again.versions.length, 1);
  assert.match(again.versions[0].text, /^\[1\]/);
  assert.match(again.text, /^\[2\]/);
  const { body: { chat } } = await ana('GET', `/chats/${state.chat}`);
  assert.equal(chat.messages.length, 2);
  const swap = await ana('POST', `/chats/${state.chat}/messages/${again.id}/version`, { index: 0 });
  assert.match(swap.body.message.text, /^\[1\]/);
  assert.equal(swap.body.message.versions.length, 1);
  assert.match(swap.body.message.versions[0].text, /^\[2\]/);
});

test('ramificar copia as mensagens até a escolhida', async () => {
  const { body: { chat } } = await ana('GET', `/chats/${state.chat}`);
  const { body: branch } = await ana('POST', `/chats/${state.chat}/branch`, { messageId: chat.messages[0].id });
  const copy = (await ana('GET', `/chats/${branch.chat.id}`)).body.chat;
  assert.equal(copy.messages.length, 1);
  assert.match(copy.title, /\(ramificação\)$/);
  assert.equal(copy.projectId, chat.projectId);
  assert.equal((await ana('GET', `/chats/${state.chat}`)).body.chat.messages.length, 2);
});

test('arquivar e etiquetar via API', async () => {
  await ana('PATCH', `/chats/${state.chat}`, { tags: ['a', ' a ', 'b'], archived: true });
  assert.equal((await ana('GET', '/chats')).body.chats.some(c => c.id === state.chat), false);
  const archived = (await ana('GET', '/chats?archived=1&tag=b')).body.chats;
  assert.deepEqual(archived.map(c => c.id), [state.chat]);
});

test('isolamento: outro usuário não vê conversa, projeto nem memória', async () => {
  assert.equal((await bia('GET', `/chats/${state.chat}`)).status, 404);
  assert.equal((await bia('GET', '/projects')).body.projects.length, 0);
  assert.equal((await bia('GET', '/memory')).body.memories.length, 0);
  assert.equal((await admin('GET', `/chats/${state.chat}`)).status, 404);
});

test('artefatos: edição do usuário é guardada, chega ao modelo e vai junto na ramificação', async () => {
  const { body: { chat } } = await ana('POST', '/chats', {});
  const made = await send(tokens.ana, chat.id, { text: 'FAZ-ARTEFATO', model: 'fake::fake-1' });
  assert.match(made.text, /```artefato/);
  const saved = await ana('PATCH', `/chats/${chat.id}`, { artifactEdits: { pagina: [{ content: '<p>EDITADO-PELA-ANA</p>', at: Date.now(), base: 1 }] } });
  assert.equal(saved.status, 200);
  assert.equal((await ana('GET', `/chats/${chat.id}`)).body.chat.artifactEdits.pagina[0].base, 1);
  const next = await send(tokens.ana, chat.id, { text: 'agora mude a cor', model: 'fake::fake-1' });
  assert.match(next.text, /editou à mão o artefato "Página teste"/);
  assert.match(next.text, /EDITADO-PELA-ANA/);
  const copy = await ana('POST', `/chats/${chat.id}/branch`, { messageId: (await ana('GET', `/chats/${chat.id}`)).body.chat.messages[1].id });
  assert.equal((await ana('GET', `/chats/${copy.body.chat.id}`)).body.chat.artifactEdits.pagina.length, 1);
  assert.equal((await bia('PATCH', `/chats/${chat.id}`, { artifactEdits: {} })).status, 404);
});

test('skills e assistentes: /comando e instruções do assistente chegam ao modelo', async () => {
  const sk = (await ana('POST', '/skills', { name: 'formal', description: 'tom formal', body: 'ESCREVA-EM-TOM-FORMAL' })).body.skill;
  const as = (await ana('POST', '/assistants', { name: 'Perito', instructions: 'AJA-COMO-PERITO', skillIds: [sk.id] })).body.assistant;
  assert.equal((await bia('GET', '/library')).body.skills.length, 0);
  const { body: { chat } } = await ana('POST', '/chats', { assistantId: as.id });
  assert.equal((await ana('POST', '/chats', { assistantId: 'nao-existe' })).status, 400);
  const first = await send(tokens.ana, chat.id, { text: 'olá', model: 'fake::fake-1' });
  assert.match(first.text, /AJA-COMO-PERITO/); assert.match(first.text, /ESCREVA-EM-TOM-FORMAL/);
  const plain = (await ana('POST', '/chats', {})).body.chat;
  const none = await send(tokens.ana, plain.id, { text: 'olá', model: 'fake::fake-1' });
  assert.doesNotMatch(none.text, /AJA-COMO-PERITO/); assert.doesNotMatch(none.text, /ESCREVA-EM-TOM-FORMAL/);
  const cmd = await send(tokens.ana, plain.id, { text: '/formal escreva um aviso', model: 'fake::fake-1' });
  assert.match(cmd.text, /ESCREVA-EM-TOM-FORMAL/); assert.match(cmd.text, /\/formal escreva um aviso/);
  const after = await send(tokens.ana, plain.id, { text: 'e agora?', model: 'fake::fake-1' });
  assert.doesNotMatch(after.text, /ESCREVA-EM-TOM-FORMAL/);
  assert.equal((await bia('PUT', `/skills/${sk.id}`, { name: 'x', body: 'y' })).status, 404);
  assert.equal((await ana('DELETE', `/assistants/${as.id}`)).status, 200);
  assert.equal((await ana('GET', `/chats/${chat.id}`)).body.chat.assistantId, '');
});

test('/imagem gera a imagem, guarda na conversa e serve só ao dono', async () => {
  assert.equal((await ana('GET', '/images/config')).body.ready, true);
  const { body: { chat } } = await ana('POST', '/chats', {});
  const made = await send(tokens.ana, chat.id, { text: '/imagem um gato de botas', model: 'fake::fake-1' });
  const match = /!\[um gato de botas\]\(__imagens__\/([\w.-]+)\)/.exec(made.text);
  assert.ok(match, made.text);
  assert.match(made.text, /img-1/);
  const file = await fetch(`${API}/chats/${chat.id}/files/${match[1]}`, { headers: { Authorization: `Bearer ${tokens.ana}` } });
  assert.equal(file.status, 200);
  assert.equal((await file.arrayBuffer()).byteLength > 20, true);
  assert.equal((await fetch(`${API}/chats/${chat.id}/files/${match[1]}`, { headers: { Authorization: `Bearer ${tokens.bia}` } })).status, 404);
  const empty = await send(tokens.ana, chat.id, { text: '/imagem', model: 'fake::fake-1' });
  assert.match(empty.text, /Escreva o que você quer ver/);
});

test('uso e custo: soma os tokens das respostas e aplica os preços do administrador', async () => {
  const { body: { chat } } = await ana('POST', '/chats', {});
  await send(tokens.ana, chat.id, { text: 'olá uso', model: 'fake::fake-1' });
  const report = (await ana('GET', '/usage?days=7')).body;
  assert.ok(report.total.messages >= 1);
  const row = report.models.find(m => m.model === 'fake-1');
  assert.ok(row && row.input + row.output > 0);
  assert.equal(row.cost, null);
  assert.equal((await ana('PUT', '/usage/prices', { prices: { [row.key]: { in: 1, out: 2 } } })).status, 403);
  assert.equal((await admin('PUT', '/usage/prices', { prices: { [row.key]: { in: 1, out: 2 } } })).status, 200);
  const priced = (await ana('GET', '/usage?days=7')).body.models.find(m => m.model === 'fake-1');
  assert.ok(priced.cost > 0);
});

test('tarefas agendadas: validação, execução manual e isolamento entre usuários', async () => {
  assert.equal((await ana('POST', '/schedules', { name: '', prompt: 'x', model: 'fake::fake-1' })).status, 400);
  assert.equal((await ana('POST', '/schedules', { name: 'x', prompt: 'x', model: 'fake::fake-1', kind: 'weekly', days: [] })).status, 400);
  const made = await ana('POST', '/schedules', { name: 'Resumo diário', prompt: 'Diga olá agendado', model: 'fake::fake-1', kind: 'daily', time: '07:30' });
  assert.equal(made.status, 200);
  const task = made.body.schedule;
  assert.ok(task.nextRunAt > Date.now());
  assert.equal((await bia('GET', '/schedules')).body.schedules.length, 0);
  assert.equal((await bia('POST', `/schedules/${task.id}/run`)).status, 404);
  const run = await ana('POST', `/schedules/${task.id}/run`);
  assert.equal(run.body.ok, true, JSON.stringify(run.body));
  const chat = (await ana('GET', `/chats/${run.body.chatId}`)).body.chat;
  assert.ok(chat.tags.includes('agendada'));
  assert.match(chat.title, /Resumo diário/);
  assert.equal(chat.messages.at(-1).role, 'assistant');
  assert.equal((await ana('GET', '/schedules')).body.schedules[0].lastStatus, 'ok');
  assert.equal((await ana('DELETE', `/schedules/${task.id}`)).status, 200);
  assert.equal((await fetch(`${API}/schedules`, { headers: { 'x-casa-internal': 'errado', 'x-casa-user': 'ana' } })).status, 401);
});

test('voz neural: sintetiza pelo provedor configurado e exige login', async () => {
  assert.equal((await ana('GET', '/tts/config')).body.ready, true);
  const ok = await fetch(`${API}/tts`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.ana}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Olá, tudo bem?' }) });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /audio/);
  assert.equal(Buffer.from(await ok.arrayBuffer()).toString(), 'ID3-fake-audio-coral-instr');
  assert.equal((await fetch(`${API}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"x"}' })).status, 401);
  const empty = await fetch(`${API}/tts`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.ana}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '   ' }) });
  assert.equal(empty.status, 400);
});

test('conectores: só administradores configuram e segredos não vazam', async () => {
  assert.equal((await ana('GET', '/connectors')).status, 403);
  assert.equal((await ana('POST', '/connectors', { name: 'x', type: 'stdio', command: 'a' })).status, 403);
  const made = await admin('POST', '/connectors', { name: 'Eco', type: 'stdio', command: process.execPath, args: ['x.js'], env: { TOKEN_X: 'segredo-123' }, enabled: true });
  assert.equal(made.status, 200);
  assert.ok(!JSON.stringify((await admin('GET', '/connectors')).body).includes('segredo-123'));
  assert.equal((await admin('DELETE', `/connectors/${made.body.connector.id}`)).status, 200);
});

test('só administradores gerenciam usuários; o admin cria e a pessoa entra', async () => {
  assert.equal((await ana('GET', '/users')).status, 403);
  assert.equal((await ana('POST', '/users', { username: 'x1', password: '123456' })).status, 403);
  assert.equal((await admin('POST', '/users', { username: 'caio', password: 'caio-123' })).status, 200);
  assert.ok(await login('caio', 'caio-123'));
  const list = (await admin('GET', '/users')).body.users;
  assert.ok(list.some(u => u.username === 'caio'));
  assert.ok(!JSON.stringify(list).includes('scrypt'));
});

test('trocar a própria senha devolve uma sessão nova', async () => {
  const r = await bia('POST', '/auth/password', { current: 'bia-senha-1', next: 'bia-nova-22' });
  assert.equal(r.status, 200);
  assert.ok(r.body.token);
  assert.equal((await bia('GET', '/projects')).status, 401);
  assert.ok(await login('bia', 'bia-nova-22'));
});

test.after(() => { server.kill(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });
