import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, listChats, getChat, saveChat, createChat, deleteChat, newId, uploadPath } from './lib/storage.js';
import { getSettings, saveSettings, publicSettings } from './lib/settings.js';
import { listAllModels, listProviderModels, clearModelCache, streamChat } from './lib/providers.js';
import { processUploads, toProviderMessage } from './lib/attachments.js';
import { login, logout, authenticate, tokenFrom, loadUsers, USERS_FILE } from './lib/auth.js';
import { startTunnel, stopTunnel, tunnelState } from './lib/tunnel.js';

const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3210);
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.disable('x-powered-by');

// ---------- Segurança: quem pode falar com o programa local ----------
// O site público (GitHub Pages) conversa com este servidor pelo navegador. Só origens
// da lista podem usar a API; qualquer outro site recebe 403, mesmo em POSTs simples.
const BUILTIN_ORIGINS = [
  'https://jesuspity.github.io',
  `http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`,
  'http://127.0.0.1:5173', 'http://localhost:5173'
];
function allowedOrigins() {
  const extra = [...(getSettings().allowedOrigins || []), ...String(process.env.CASA_ALLOWED_ORIGINS || '').split(',')];
  return new Set([...BUILTIN_ORIGINS, ...extra].map(o => String(o).trim().replace(/\/+$/, '')).filter(Boolean));
}
const LOCAL_HOSTS = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const LOOPBACK = /^(::ffff:)?127\.|^::1$/;

/** IP real e se o pedido veio de fora (pelo túnel). Só confia nos cabeçalhos do proxy quando a conexão é local. */
function clientInfo(req) {
  const fromLoopback = LOOPBACK.test(req.socket.remoteAddress || '');
  const forwarded = fromLoopback ? (req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) : '';
  const remote = Boolean(forwarded) || !fromLoopback || !LOCAL_HOSTS.test(req.headers.host || '');
  return { ip: forwarded || req.socket.remoteAddress || '', remote };
}

function tunnelHost() {
  const { url } = tunnelState();
  return url ? new URL(url).host : '';
}

app.use((req, res, next) => {
  const host = req.headers.host || '';
  // Bloqueia DNS rebinding: só responde como localhost ou pelo endereço do túnel ativo.
  if (HOST === '127.0.0.1' && !LOCAL_HOSTS.test(host) && host !== tunnelHost()) return res.status(403).json({ error: 'Host não permitido.' });
  const origin = req.headers.origin;
  if (origin) {
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).host === host; } catch { /* origem inválida */ }
    if (!sameOrigin && !allowedOrigins().has(origin)) return res.status(403).json({ error: `Origem não autorizada: ${origin}. Adicione-a em Configurações → Geral.` });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

app.use(express.json({ limit: '4mb' }));

app.get('/api/ping', (_req, res) => res.json({ app: 'casa-gpt', version: VERSION }));

// ---------- Login ----------
app.post('/api/auth/login', (req, res) => {
  try {
    const { ip, remote } = clientInfo(req);
    res.json(login(req.body?.username, req.body?.password, ip, { remote }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Daqui em diante, toda rota /api exige um usuário autenticado.
app.use('/api', (req, res, next) => {
  const user = authenticate(tokenFrom(req));
  if (!user) return res.status(401).json({ error: 'Faça login para continuar.', auth: true });
  req.user = user;
  next();
});

const requireAdmin = (req, res, next) => req.user?.admin ? next() : res.status(403).json({ error: 'Apenas administradores podem alterar as configurações.' });

app.get('/api/auth/me', (req, res) => res.json({ user: req.user }));

// ---------- Acesso de qualquer lugar (túnel Cloudflare) ----------
app.get('/api/remote', requireAdmin, (_req, res) => res.json(tunnelState()));
app.post('/api/remote', requireAdmin, (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  saveSettings({ remoteAccess: enabled });
  res.json(enabled ? startTunnel(PORT) : stopTunnel());
});
app.post('/api/auth/logout', (req, res) => { logout(tokenFrom(req)); res.json({ ok: true }); });

// Cada usuário só acessa as próprias conversas; conversas antigas sem dono ficam com os administradores.
function ownChat(req, id = req.params.id) {
  const chat = getChat(id);
  if (!chat) return null;
  const mine = chat.owner ? chat.owner === req.user.username : req.user.admin;
  return mine ? chat : null;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 8 } });

const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(error => {
  console.error(error);
  if (!res.headersSent) res.status(error.status || 500).json({ error: error.message || 'Erro interno.' });
  else res.end();
});

function parseModelKey(value) {
  const [providerID, ...rest] = String(value || '').split('::');
  return { providerID, modelID: rest.join('::') };
}

function findProvider(providerID) {
  const provider = getSettings().providers.find(p => p.id === providerID);
  if (!provider) throw Object.assign(new Error(`Provedor “${providerID}” não está configurado.`), { status: 400 });
  if (!provider.enabled) throw Object.assign(new Error(`O provedor “${provider.name}” está desativado nas configurações.`), { status: 400 });
  return provider;
}

function makeTitle(text, files) {
  const base = String(text || '').replace(/\s+/g, ' ').trim() || (files[0] ? `Arquivo: ${files[0].name}` : 'Nova conversa');
  return base.length > 60 ? `${base.slice(0, 57)}…` : base;
}

// ---------- Status, modelos e configurações ----------

app.get('/api/status', wrap(async (req, res) => {
  const { models, providers } = await listAllModels({ force: req.query.force === '1' });
  const settings = getSettings();
  res.json({ version: VERSION, builtinOrigins: BUILTIN_ORIGINS, models, providers, defaultModel: settings.defaultModel, favorites: settings.favorites || [] });
}));

app.get('/api/settings', requireAdmin, (_req, res) => res.json(publicSettings()));

app.put('/api/settings', wrap(async (req, res) => {
  // Favoritos podem ser alterados por qualquer usuário; o resto só por administradores.
  if (!req.user.admin) {
    if (Object.keys(req.body || {}).some(key => key !== 'favorites')) return res.status(403).json({ error: 'Apenas administradores podem alterar as configurações.' });
    saveSettings({ favorites: Array.isArray(req.body.favorites) ? req.body.favorites.map(String) : [] });
    return res.json({ ok: true });
  }
  const allowed = ['apisFile', 'systemPrompt', 'temperature', 'maxTokens', 'historyLimit', 'defaultModel', 'favorites', 'providers', 'allowedOrigins'];
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([key]) => allowed.includes(key)));
  if (patch.apisFile) patch.apisFile = path.resolve(String(patch.apisFile).trim());
  if (patch.allowedOrigins !== undefined) {
    patch.allowedOrigins = (Array.isArray(patch.allowedOrigins) ? patch.allowedOrigins : String(patch.allowedOrigins).split(/[\s,]+/))
      .map(o => String(o).trim().replace(/\/+$/, '')).filter(o => /^https?:\/\/[^/]+$/.test(o));
  }
  saveSettings(patch);
  if (patch.providers || patch.apisFile) clearModelCache();
  res.json(publicSettings());
}));

app.post('/api/providers/test', requireAdmin, wrap(async (req, res) => {
  const draft = req.body || {};
  const saved = getSettings().providers.find(p => p.id === draft.id) || {};
  const provider = { ...saved, ...draft, apiKey: !draft.apiKey || draft.apiKey === '__keep__' ? saved.apiKey || '' : draft.apiKey };
  provider.baseURL = String(provider.baseURL || '').replace(/\/+$/, '');
  const result = await listProviderModels(provider, { force: true });
  clearModelCache();
  res.json({ ok: result.ok, error: result.error, count: result.models.length, ms: result.ms, sample: result.models.slice(0, 8).map(m => m.id) });
}));

// ---------- Conversas ----------

app.get('/api/chats', (req, res) => res.json({ chats: listChats(req.user) }));

app.post('/api/chats', (req, res) => {
  const chat = createChat(String(req.body?.title || 'Nova conversa').slice(0, 100), req.user.username);
  res.json({ chat });
});

app.get('/api/chats/:id', (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  res.json({ chat });
});

app.patch('/api/chats/:id', (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  if (typeof req.body?.title === 'string') {
    const title = req.body.title.trim().slice(0, 100);
    if (!title) return res.status(400).json({ error: 'O título não pode ficar vazio.' });
    chat.title = title;
  }
  if (typeof req.body?.pinned === 'boolean') chat.pinned = req.body.pinned;
  saveChat(chat);
  res.json({ ok: true });
});

app.delete('/api/chats/:id', (req, res) => {
  if (!ownChat(req)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  deleteChat(req.params.id);
  res.json({ ok: true });
});

app.get('/api/chats/:id/files/:stored', (req, res) => {
  if (!ownChat(req)) return res.status(404).end();
  const file = uploadPath(req.params.id, req.params.stored);
  if (!file || !fs.existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});

app.get('/api/chats/:id/export', (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const lines = [`# ${chat.title}`, '', `_Exportado do Casa GPT em ${new Date().toLocaleString('pt-BR')}_`, ''];
  for (const m of chat.messages) {
    lines.push(`## ${m.role === 'user' ? 'Você' : `Casa GPT${m.model ? ` (${m.model})` : ''}`}`, '');
    if (m.files?.length) lines.push(`Anexos: ${m.files.map(f => f.name).join(', ')}`, '');
    lines.push(m.text || '', '');
  }
  const name = chat.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'conversa';
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}.md`);
  res.send(lines.join('\n'));
});

// Remove a mensagem indicada e todas as posteriores (usado para editar/refazer).
app.post('/api/chats/:id/truncate', (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const index = chat.messages.findIndex(m => m.id === req.body?.messageId);
  if (index >= 0) chat.messages = chat.messages.slice(0, index);
  saveChat(chat);
  res.json({ chat });
});

/**
 * Envia uma mensagem e devolve a resposta em streaming (text/event-stream).
 * Campos multipart: text, model ("provedor::modelo"), regenerate ("1" para refazer a última resposta), files[].
 */
app.post('/api/chats/:id/messages', upload.array('files', 8), wrap(async (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const { providerID, modelID } = parseModelKey(req.body?.model);
  if (!providerID || !modelID) return res.status(400).json({ error: 'Selecione um modelo.' });
  const provider = findProvider(providerID);
  const regenerate = req.body?.regenerate === '1';
  const text = String(req.body?.text || '').trim();

  if (regenerate) {
    while (chat.messages.length && chat.messages.at(-1).role === 'assistant') chat.messages.pop();
    if (!chat.messages.length) return res.status(400).json({ error: 'Não há mensagem para refazer.' });
  } else {
    const files = await processUploads(chat.id, req.files || []);
    if (!text && !files.length) return res.status(400).json({ error: 'Escreva uma mensagem ou anexe um arquivo.' });
    chat.messages.push({ id: newId('m'), role: 'user', text, files, createdAt: Date.now() });
    if (!chat.title || chat.title === 'Nova conversa') chat.title = makeTitle(text, files);
  }
  chat.model = req.body.model;
  saveChat(chat);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = payload => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`); };
  send({ type: 'chat', chat: { id: chat.id, title: chat.title, messages: chat.messages } });

  const settings = getSettings();
  const history = chat.messages.slice(-settings.historyLimit);
  const lastUserIndex = history.map(m => m.role).lastIndexOf('user');
  const messages = [
    ...(settings.systemPrompt?.trim() ? [{ role: 'system', content: settings.systemPrompt.trim() }] : []),
    ...history.map((m, i) => toProviderMessage(chat.id, m, { includeImages: i >= lastUserIndex - 2 }))
  ];

  const controller = new AbortController();
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);

  const assistant = { id: newId('m'), role: 'assistant', text: '', reasoning: '', model: modelID, providerID, providerName: provider.name, createdAt: Date.now() };
  const started = Date.now();
  try {
    await streamChat({
      provider, model: modelID, messages, signal: controller.signal,
      onEvent: event => {
        if (event.type === 'text') assistant.text += event.delta;
        if (event.type === 'reasoning') assistant.reasoning += event.delta;
        if (event.type === 'usage') assistant.usage = event.usage;
        if (event.type === 'model' && event.model && event.model !== modelID) assistant.servedBy = event.model;
        send(event);
      }
    });
    if (!assistant.text && !assistant.reasoning) assistant.error = 'O modelo não retornou conteúdo.';
  } catch (error) {
    if (controller.signal.aborted) assistant.stopped = true;
    else assistant.error = error.message || 'Falha ao gerar a resposta.';
  } finally {
    clearInterval(heartbeat);
  }
  assistant.durationMs = Date.now() - started;
  if (!assistant.reasoning) delete assistant.reasoning;
  const fresh = getChat(chat.id);
  if (fresh) {
    fresh.messages = chat.messages.concat(assistant);
    fresh.model = chat.model;
    fresh.title = fresh.title === 'Nova conversa' ? chat.title : fresh.title;
    saveChat(fresh);
  }
  send({ type: 'done', message: assistant });
  res.end();
}));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// Em produção, o mesmo servidor entrega a interface compilada.
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
} else {
  app.get('/', (_req, res) => res.type('text').send('Interface não compilada. Rode "npm run build" ou use "npm run dev".'));
}

app.listen(PORT, HOST, () => {
  console.log(`\nCasa GPT ${VERSION} rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (getSettings().remoteAccess || process.env.CASA_TUNNEL === '1') {
    console.log('Acesso de qualquer lugar: iniciando túnel Cloudflare…');
    startTunnel(PORT);
  }
  const enabled = getSettings().providers.filter(p => p.enabled).map(p => p.name);
  console.log(`Site: https://jesuspity.github.io/CasaGPT/ (conecta neste programa)`);
  console.log(`Usuários: ${loadUsers().map(u => u.username).join(', ') || 'NENHUM'} — edite ${USERS_FILE}`);
  console.log(`Provedores ativos: ${enabled.join(', ') || 'nenhum (configure em ⚙ Configurações)'}\n`);
});
