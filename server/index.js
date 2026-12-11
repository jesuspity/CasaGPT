import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ROOT, UPLOADS_DIR, listChats, listTags, getChat, saveChat, createChat, deleteChat, newId, uploadPath, saveUpload } from './lib/storage.js';
import { getSettings, saveSettings, publicSettings, resolveKey } from './lib/settings.js';
import { listAllModels, listProviderModels, clearModelCache, streamChat } from './lib/providers.js';
import { normalizeEffort } from './lib/effort.js';
import { WEB_PROMPT } from './lib/web.js';
import { FORMAT_PROMPT } from './lib/formatPrompt.js';
import { sanitizeEdits, userEditNotes } from '../src/artifacts.js';
import { runResearch } from './lib/research.js';
import { generateImage, imageConfig } from './lib/images.js';
import { usageReport } from './lib/usage.js';
import { healthMap, recordHealth, startTest, testJob } from './lib/health.js';
import { withRecovery, errorHint, failureKind } from './lib/recovery.js';
import { logError, readErrors, summarizeErrors, clearErrors, ERROR_LOG } from './lib/errorlog.js';
import { synthesize, ttsConfig } from './lib/tts.js';
import { INTERNAL_SECRET, listSchedules, createSchedule, updateSchedule, deleteSchedule, runNow, startScheduler } from './lib/schedules.js';
import { listConnectors, createConnector, updateConnector, deleteConnector, testConnector, enabledConnectors, CONNECTOR_PRESETS } from './lib/connectors.js';
import { listSkills, createSkill, updateSkill, deleteSkill, importSkills, listAssistants, getAssistant, createAssistant, updateAssistant, deleteAssistant, listTemplates, installTemplate, buildSkillContext } from './lib/skills.js';
import { processUploads, toProviderMessage, MAX_FILES, MAX_FILE_SIZE } from './lib/attachments.js';
import { loginStatus, startLogin, cancelLogin, getLoginState } from './lib/chatgpt.js';
import { extractCodeBlocks, collectProjectFiles } from '../src/codefiles.js';
import { workspaceDir, removeWorkspace, resolvePath, listTree, zipWorkspace, relativePath } from './lib/workspace.js';
import { sandboxAvailable } from './lib/sandbox.js';
import { AGENT_PROMPT } from './lib/agentTools.js';
import { runAgent } from './lib/agent.js';
import { streamChatGPT } from './lib/chatgpt.js';
import { login, logout, authenticate, tokenFrom, loadUsers, USERS_FILE, listUsersAdmin, createUser, updateUser, deleteUser, changeOwnPassword, startSession, publicUser } from './lib/auth.js';
import { listProjects, getProject, createProject, updateProject, deleteProject, addProjectFiles, removeProjectFile, getPrefs, setPrefs, listMemories, addMemory, updateMemory, deleteMemory, buildUserContext } from './lib/projects.js';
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
  // O agendador chama a própria API pelo endereço local, com um segredo que só existe neste processo.
  const internal = req.headers['x-casa-internal'];
  if (typeof internal === 'string' && Buffer.byteLength(internal) === Buffer.byteLength(INTERNAL_SECRET) && !req.headers['cf-connecting-ip'] && crypto.timingSafeEqual(Buffer.from(String(internal)), Buffer.from(INTERNAL_SECRET)) && req.socket.remoteAddress?.endsWith('127.0.0.1')) {
    const found = loadUsers().find(u => u.username === req.headers['x-casa-user']);
    if (found) { req.user = publicUser(found); return next(); }
  }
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

// Cada pessoa troca a própria senha; a troca encerra as outras sessões e devolve uma sessão nova para esta.
app.post('/api/auth/password', (req, res) => {
  try {
    changeOwnPassword(req.user.username, req.body?.current, req.body?.next);
    res.json(startSession(req.user.username));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ---------- Usuários (administradores) ----------
const userRoute = fn => (req, res) => {
  try { res.json(fn(req)); } catch (error) { res.status(error.status || 500).json({ error: error.message }); }
};
app.get('/api/users', requireAdmin, userRoute(() => ({ users: listUsersAdmin() })));
app.post('/api/users', requireAdmin, userRoute(req => ({ user: createUser(req.body || {}) })));
app.patch('/api/users/:username', requireAdmin, userRoute(req => ({ user: updateUser(req.params.username, req.body || {}, { actor: req.user.username }) })));
app.delete('/api/users/:username', requireAdmin, userRoute(req => ({ ok: deleteUser(req.params.username, { actor: req.user.username }) })));

// ---------- Memória e instruções personalizadas ----------
app.get('/api/memory', userRoute(req => ({ memories: listMemories(req.user.username), prefs: getPrefs(req.user.username) })));
app.post('/api/memory', userRoute(req => ({ memory: addMemory(req.user.username, req.body?.text) })));
app.patch('/api/memory/:id', userRoute(req => ({ memory: updateMemory(req.user.username, req.params.id, req.body || {}) })));
app.delete('/api/memory/:id', userRoute(req => ({ ok: deleteMemory(req.user.username, req.params.id) })));
app.put('/api/prefs', userRoute(req => ({ prefs: setPrefs(req.user.username, req.body || {}) })));

app.get('/api/images/config', userRoute(() => { const c = imageConfig(); return { ready: c.ready, reason: c.reason || '', provider: c.provider?.name || '', model: c.model || '' }; }));

// ---------- Voz neural (síntese de fala) ----------
app.get('/api/tts/config', userRoute(() => { const c = ttsConfig(); return { ready: c.ready, reason: c.reason || '', provider: c.provider?.name || '', model: c.model || '', voice: c.voice || '' }; }));
app.post('/api/tts', async (req, res) => {
  try {
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    const { buffer, mime } = await synthesize(req.body?.text, { signal: controller.signal });
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  } catch (error) { if (!res.headersSent) res.status(error.status || 500).json({ error: error.message }); }
});

// ---------- Uso e custo ----------
app.get('/api/usage', userRoute(req => usageReport(req.user, { days: req.query.days, all: req.query.all === '1' })));
app.put('/api/usage/prices', requireAdmin, userRoute(req => {
  const prices = {};
  for (const [key, value] of Object.entries(req.body?.prices || {})) {
    const input = Number(value?.in), output = Number(value?.out);
    if (/^[^:]*::.+/.test(key) && (input > 0 || output > 0) && input >= 0 && output >= 0 && input < 1e5 && output < 1e5) prices[key] = { in: input || 0, out: output || 0 };
  }
  saveSettings({ modelPrices: prices });
  return { ok: true };
}));

// ---------- Tarefas agendadas ----------
const scheduleRoute = fn => async (req, res) => { try { res.json(await fn(req)); } catch (error) { res.status(error.status || 500).json({ error: error.message }); } };
app.get('/api/schedules', scheduleRoute(req => ({ schedules: listSchedules(req.user.username) })));
app.post('/api/schedules', scheduleRoute(req => ({ schedule: createSchedule(req.user.username, req.body || {}) })));
app.put('/api/schedules/:id', scheduleRoute(req => { const s = updateSchedule(req.user.username, req.params.id, req.body || {}); if (!s) throw Object.assign(new Error('Tarefa não encontrada.'), { status: 404 }); return { schedule: s }; }));
app.delete('/api/schedules/:id', scheduleRoute(req => { if (!deleteSchedule(req.user.username, req.params.id)) throw Object.assign(new Error('Tarefa não encontrada.'), { status: 404 }); return { ok: true }; }));
app.post('/api/schedules/:id/run', scheduleRoute(async req => { const r = await runNow(req.user.username, req.params.id, PORT); if (!r) throw Object.assign(new Error('Tarefa não encontrada.'), { status: 404 }); return r; }));

// ---------- Conectores MCP (só administradores) ----------
app.get('/api/connectors', requireAdmin, userRoute(() => ({ connectors: listConnectors(), presets: CONNECTOR_PRESETS })));
app.post('/api/connectors', requireAdmin, userRoute(req => ({ connector: createConnector(req.body || {}) })));
app.put('/api/connectors/:id', requireAdmin, userRoute(req => ({ connector: updateConnector(req.params.id, req.body || {}) })));
app.delete('/api/connectors/:id', requireAdmin, userRoute(req => ({ ok: deleteConnector(req.params.id) })));
app.post('/api/connectors/:id/test', requireAdmin, (req, res) => { testConnector(req.params.id).then(r => res.json(r)).catch(e => res.status(e.status || 500).json({ error: e.message })); });

// ---------- Skills, assistentes e modelos prontos ----------
app.get('/api/library', userRoute(req => ({ skills: listSkills(req.user.username), assistants: listAssistants(req.user.username), templates: listTemplates(req.user.username) })));
app.post('/api/skills', userRoute(req => ({ skill: createSkill(req.user.username, req.body || {}) })));
app.put('/api/skills/:id', userRoute(req => ({ skill: updateSkill(req.user.username, req.params.id, req.body || {}) })));
app.delete('/api/skills/:id', userRoute(req => ({ ok: deleteSkill(req.user.username, req.params.id) })));
app.post('/api/skills-import', (req, res) => {
  upload.array('files', 20)(req, res, async error => {
    try {
      if (error) throw Object.assign(new Error(error.message), { status: 400 });
      res.json(await importSkills(req.user.username, req.files || []));
    } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
  });
});
app.post('/api/assistants', userRoute(req => ({ assistant: createAssistant(req.user.username, req.body || {}) })));
app.put('/api/assistants/:id', userRoute(req => ({ assistant: updateAssistant(req.user.username, req.params.id, req.body || {}) })));
app.delete('/api/assistants/:id', userRoute(req => ({ ok: deleteAssistant(req.user.username, req.params.id) })));
app.post('/api/library/install', userRoute(req => installTemplate(req.user.username, req.body?.kind === 'assistant' ? 'assistant' : 'skill', String(req.body?.id || ''))));

// ---------- Projetos ----------
app.get('/api/projects', userRoute(req => ({ projects: listProjects(req.user.username) })));
app.post('/api/projects', userRoute(req => ({ project: createProject(req.user.username, req.body || {}) })));
app.get('/api/projects/:id', userRoute(req => {
  const project = getProject(req.user.username, req.params.id);
  if (!project) throw Object.assign(new Error('Projeto não encontrado.'), { status: 404 });
  return { project };
}));
app.patch('/api/projects/:id', userRoute(req => ({ project: updateProject(req.user.username, req.params.id, req.body || {}) })));
app.delete('/api/projects/:id', userRoute(req => ({ ok: deleteProject(req.user.username, req.params.id) })));
app.post('/api/projects/:id/files', (req, res, next) => uploadFiles(req, res, next), async (req, res) => {
  try {
    res.json({ project: await addProjectFiles(req.user.username, req.params.id, req.files || []) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});
app.delete('/api/projects/:id/files/:stored', userRoute(req => ({ project: removeProjectFile(req.user.username, req.params.id, req.params.stored) })));

// Cada usuário só acessa as próprias conversas; conversas antigas sem dono ficam com os administradores.
function ownChat(req, id = req.params.id) {
  const chat = getChat(id);
  if (!chat) return null;
  const mine = chat.owner ? chat.owner === req.user.username : req.user.admin;
  return mine ? chat : null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  // O navegador envia os nomes em UTF-8 (sem isso, acentos viram "Ã§").
  defParamCharset: 'utf8'
});

const CODE_MODE_PROMPT = `MODO PROGRAMADOR ATIVO. Atue como engenheiro de software sênior.
- Entregue código completo e funcional, pronto para rodar: nunca omita trechos com "...", "resto igual" ou "implemente aqui".
- Em projetos com vários arquivos, escreva cada arquivo em um bloco de código separado e, na linha imediatamente anterior a cada bloco, escreva o caminho do arquivo em negrito com crases, por exemplo: **\`src/main.py\`**. O usuário baixa os arquivos com esses nomes (e o projeto inteiro em .zip).
- Inclua README.md com requisitos, instalação e como executar, e os arquivos de dependências (package.json, requirements.txt etc.) quando houver.
- Prefira soluções robustas: tratamento de erros, validação de entrada e comentários onde ajudarem.
- Ao alterar um arquivo já entregue, reenvie o arquivo inteiro com o mesmo caminho.`;

const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(error => {
  console.error(error);
  if (!error.status || error.status >= 500) logError({ kind: 'servidor', user: req.user?.username, message: error.message, stack: error.stack, route: `${req.method} ${req.route?.path || req.path}` });
  if (!res.headersSent) res.status(error.status || 500).json({ error: error.message || 'Erro interno.' });
  else {
    // Fluxo de eventos já aberto: avisa a interface em vez de encerrar mudo.
    if (String(res.getHeader('Content-Type') || '').startsWith('text/event-stream') && !res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'done', message: { id: `err-${Date.now()}`, role: 'assistant', text: '', error: error.message || 'Erro interno.', createdAt: Date.now() } })}\n\n`);
    }
    res.end();
  }
});

// Login da conta do ChatGPT (via Codex oficial), só para administradores.
app.get('/api/chatgpt', requireAdmin, wrap(async (req, res) => {
  res.json({ status: await loginStatus({ force: req.query.force === '1' }), login: getLoginState() });
}));
app.post('/api/chatgpt/login', requireAdmin, wrap(async (req, res) => {
  clearModelCache();
  res.json({ login: startLogin({ method: req.body?.method === 'browser' ? 'browser' : 'device' }) });
}));
app.post('/api/chatgpt/cancel', requireAdmin, (_req, res) => res.json({ login: cancelLogin() }));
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
  const health = healthMap();
  res.json({ version: VERSION, builtinOrigins: BUILTIN_ORIGINS, models: models.map(m => (health[m.key] ? { ...m, health: health[m.key] } : m)), providers, defaultModel: settings.defaultModel, favorites: settings.favorites || [] });
}));

// Teste de todos os modelos (exceto ChatGPT) em segundo plano; o resultado entra no registro de saúde.
// Registro de erros: o administrador consulta, baixa e limpa; qualquer usuário logado envia erros da interface.
app.get('/api/errors', requireAdmin, (req, res) => {
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 300));
  res.json({ ...readErrors({ limit, kind: String(req.query.kind || ''), q: String(req.query.q || '').slice(0, 100) }), summary: summarizeErrors(), file: path.relative(ROOT, ERROR_LOG).startsWith('..') ? ERROR_LOG : path.relative(ROOT, ERROR_LOG) });
});
app.get('/api/errors/download', requireAdmin, (_req, res) => {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="casa-gpt-erros.jsonl"');
  res.send(readErrors({ limit: 100000 }).errors.reverse().map(r => JSON.stringify(r)).join('\n'));
});
app.delete('/api/errors', requireAdmin, (_req, res) => { clearErrors(); res.json({ ok: true }); });
const clientErrorBudget = new Map();
app.post('/api/errors/client', (req, res) => {
  const user = req.user?.username || '?';
  const now = Date.now();
  const recent = (clientErrorBudget.get(user) || []).filter(t => now - t < 60000);
  if (recent.length >= 15) return res.status(429).json({ error: 'Muitos erros em pouco tempo.' });
  clientErrorBudget.set(user, [...recent, now]);
  const body = req.body || {};
  logError({ kind: 'interface', user, message: body.message, stack: body.stack, page: body.page, agent: String(req.headers['user-agent'] || '') });
  res.json({ ok: true });
});
app.post('/api/models/test', requireAdmin, wrap(async (_req, res) => { const { models } = await listAllModels({}); res.json(startTest(models)); }));
app.get('/api/models/test', (_req, res) => res.json(testJob() || { running: false }));

app.get('/api/settings', requireAdmin, (_req, res) => res.json(publicSettings()));

app.put('/api/settings', wrap(async (req, res) => {
  // Favoritos podem ser alterados por qualquer usuário; o resto só por administradores.
  if (!req.user.admin) {
    if (Object.keys(req.body || {}).some(key => key !== 'favorites')) return res.status(403).json({ error: 'Apenas administradores podem alterar as configurações.' });
    saveSettings({ favorites: Array.isArray(req.body.favorites) ? req.body.favorites.map(String) : [] });
    return res.json({ ok: true });
  }
  const allowed = ['apisFile', 'systemPrompt', 'temperature', 'maxTokens', 'historyLimit', 'defaultModel', 'favorites', 'providers', 'allowedOrigins', 'agentCommands', 'agentNetwork', 'imageProviderId', 'imageModel', 'ttsProviderId', 'ttsModel', 'ttsVoice'];
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([key]) => allowed.includes(key)));
  for (const key of ['imageProviderId', 'imageModel', 'ttsProviderId', 'ttsModel', 'ttsVoice']) if (patch[key] !== undefined) patch[key] = String(patch[key] || '').trim().slice(0, 200);
  if (patch.apisFile) patch.apisFile = path.resolve(String(patch.apisFile).trim());
  for (const key of ['agentCommands', 'agentNetwork']) if (patch[key] !== undefined) patch[key] = Boolean(patch[key]);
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

app.get('/api/chats', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  res.json({
    chats: listChats(req.user, {
      archived: req.query.archived === '1',
      projectId: typeof req.query.project === 'string' ? req.query.project : undefined,
      tag: typeof req.query.tag === 'string' && req.query.tag ? req.query.tag : undefined,
      q: q || undefined
    }),
    tags: listTags(req.user)
  });
});

app.post('/api/chats', (req, res) => {
  const projectId = String(req.body?.projectId || '');
  if (projectId && !getProject(req.user.username, projectId)) return res.status(400).json({ error: 'Projeto não encontrado.' });
  const assistantId = String(req.body?.assistantId || '');
  if (assistantId && !getAssistant(req.user.username, assistantId)) return res.status(400).json({ error: 'Assistente não encontrado.' });
  const chat = createChat(String(req.body?.title || 'Nova conversa').slice(0, 100), req.user.username, { ...(projectId ? { projectId } : {}), ...(assistantId ? { assistantId } : {}) });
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
  if (typeof req.body?.archived === 'boolean') chat.archived = req.body.archived;
  if (typeof req.body?.projectId === 'string') {
    if (req.body.projectId && !getProject(req.user.username, req.body.projectId)) return res.status(400).json({ error: 'Projeto não encontrado.' });
    chat.projectId = req.body.projectId;
  }
  if (typeof req.body?.assistantId === 'string') {
    if (req.body.assistantId && !getAssistant(req.user.username, req.body.assistantId)) return res.status(400).json({ error: 'Assistente não encontrado.' });
    chat.assistantId = req.body.assistantId;
  }
  if (Array.isArray(req.body?.tags)) {
    chat.tags = [...new Set(req.body.tags.map(t => String(t).trim().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))].slice(0, 10);
  }
  if (req.body?.artifactEdits && typeof req.body.artifactEdits === 'object') chat.artifactEdits = sanitizeEdits(req.body.artifactEdits);
  // Fixar, arquivar, etiquetar e mover para projeto não mudam a ordem por data.
  saveChat(chat, { touch: typeof req.body?.title === 'string' });
  res.json({ ok: true, chat: { id: chat.id, title: chat.title, pinned: Boolean(chat.pinned), archived: Boolean(chat.archived), projectId: chat.projectId || '', tags: chat.tags || [], assistantId: chat.assistantId || '' } });
});

// Ramifica: nova conversa com as mensagens até a indicada (inclusive), para seguir por outro caminho.
app.post('/api/chats/:id/branch', wrap(async (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const index = chat.messages.findIndex(m => m.id === req.body?.messageId);
  if (index < 0) return res.status(404).json({ error: 'Mensagem não encontrada.' });
  const title = `${chat.title.replace(/ \(ramificação\)$/, '')} (ramificação)`.slice(0, 100);
  const copy = createChat(title, req.user.username, {
    projectId: chat.projectId || '', assistantId: chat.assistantId || '', tags: chat.tags || [], mode: chat.mode === 'agent' ? 'chat' : (chat.mode || 'chat'), model: chat.model || '',
    messages: structuredClone(chat.messages.slice(0, index + 1)),
    artifactEdits: structuredClone(chat.artifactEdits || {})
  });
  // Anexos da conversa original também ficam disponíveis na cópia.
  const source = path.join(UPLOADS_DIR, chat.id);
  if (fs.existsSync(source)) fs.cpSync(source, path.join(UPLOADS_DIR, copy.id), { recursive: true });
  res.json({ chat: { id: copy.id, title: copy.title } });
}));

// Define qual versão de uma resposta refeita fica valendo (as outras continuam guardadas).
app.post('/api/chats/:id/messages/:messageId/version', (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const message = chat.messages.find(m => m.id === req.params.messageId);
  const versions = message?.versions;
  const index = Number(req.body?.index);
  if (!message || !Array.isArray(versions) || !Number.isInteger(index) || !versions[index]) return res.status(404).json({ error: 'Versão não encontrada.' });
  const { versions: _own, ...current } = message;
  const chosen = versions[index];
  const rest = versions.filter((_, i) => i !== index);
  const swapped = { ...chosen, versions: [...rest, current] };
  chat.messages[chat.messages.indexOf(message)] = swapped;
  saveChat(chat, { touch: false });
  res.json({ message: swapped });
});

app.delete('/api/chats/:id', (req, res) => {
  if (!ownChat(req)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  deleteChat(req.params.id);
  removeWorkspace(req.params.id);
  res.json({ ok: true });
});

// ---------- Pasta de trabalho (modo Agente) ----------
function ownWorkspace(req, res) {
  const chat = ownChat(req);
  if (!chat) { res.status(404).json({ error: 'Conversa não encontrada.' }); return null; }
  if (!req.user.agent) { res.status(403).json({ error: 'Seu usuário não tem o modo Agente liberado (peça ao administrador: "agente": true no users.json).' }); return null; }
  return workspaceDir(chat.id);
}

app.get('/api/chats/:id/workspace', (req, res) => {
  const root = ownWorkspace(req, res);
  if (!root) return;
  const tree = listTree(root, '.', { depth: 8, limit: 3000 });
  res.json({ ...tree, sandbox: sandboxAvailable(), commands: getSettings().agentCommands !== false, network: getSettings().agentNetwork !== false });
});

app.get('/api/chats/:id/workspace/file', (req, res) => {
  const root = ownWorkspace(req, res);
  if (!root) return;
  try {
    const file = resolvePath(root, req.query.path);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`);
    } else if (req.query.preview === '1') {
      const size = fs.statSync(file).size;
      const buffer = fs.readFileSync(file).subarray(0, 400_000);
      return res.json({ path: relativePath(root, file), size, binary: buffer.includes(0), text: buffer.includes(0) ? '' : buffer.toString('utf8'), truncated: size > 400_000 });
    }
    // Arquivos do agente nunca rodam como página do Casa GPT (HTML/SVG viram texto ou download).
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    // A pasta fica dentro de ~/.casagpt; o caminho já foi validado por resolvePath.
    res.sendFile(file, { dotfiles: 'allow' });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete('/api/chats/:id/workspace/file', (req, res) => {
  const root = ownWorkspace(req, res);
  if (!root) return;
  try {
    const target = resolvePath(root, req.query.path);
    if (target === root) return res.status(400).json({ error: 'Não é possível apagar a pasta inteira.' });
    fs.rmSync(target, { recursive: true, force: true });
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/chats/:id/workspace/zip', wrap(async (req, res) => {
  const root = ownWorkspace(req, res);
  if (!root) return;
  const chat = getChat(req.params.id);
  const body = await zipWorkspace(root, req.query.path || '.');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`${safeName(chat.title, 'pasta')} - arquivos.zip`)}`);
  res.send(body);
}));


app.get('/api/chats/:id/files/:stored', (req, res) => {
  if (!ownChat(req)) return res.status(404).end();
  const file = uploadPath(req.params.id, req.params.stored);
  if (!file || !fs.existsSync(file)) return res.status(404).end();
  // Anexos nunca rodam como página do Casa GPT: imagens e PDF abrem; o resto (HTML, SVG…) vira download.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ext = path.extname(file).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf'].includes(ext)) res.setHeader('Content-Disposition', 'attachment');
  if (ext !== '.pdf') res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
  res.sendFile(file);
});

// ---------- Ditado por voz (reserva para navegadores sem reconhecimento de voz próprio) ----------
// Usa o Whisper da Groq com a chave já configurada; o áudio não é guardado no computador.
function transcriber() {
  const settings = getSettings();
  const groq = (settings.providers || []).find(p => p.id === 'groq');
  const key = groq ? resolveKey(groq, settings) : '';
  return key ? { url: `${String(groq.baseURL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '')}/audio/transcriptions`, key } : null;
}
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } }).single('audio');
app.get('/api/transcribe', (_req, res) => res.json({ available: Boolean(transcriber()) }));
app.post('/api/transcribe', (req, res, next) => audioUpload(req, res, error => (error ? res.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Gravação longa demais (máx. 25 MB).' : error.message }) : next())), wrap(async (req, res) => {
  const service = transcriber();
  if (!service) return res.status(503).json({ error: 'Ditado pelo servidor indisponível: falta a chave da Groq nas Configurações.' });
  if (!req.file?.buffer?.length) return res.status(400).json({ error: 'Nenhum áudio recebido.' });
  const mime = String(req.file.mimetype || 'audio/webm');
  const ext = mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([req.file.buffer], { type: mime }), `ditado.${ext}`);
  form.append('model', 'whisper-large-v3');
  form.append('language', /^[a-z]{2}$/.test(String(req.body?.lang || '')) ? req.body.lang : 'pt');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const response = await fetch(service.url, { method: 'POST', headers: { Authorization: `Bearer ${service.key}` }, body: form, signal: AbortSignal.timeout(90_000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return res.status(502).json({ error: `Transcrição (Groq): ${data.error?.message || `HTTP ${response.status}`}` });
  res.json({ text: String(data.text || '').trim() });
}));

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

// Baixa uma resposta (ou a conversa) como Word, LibreOffice, PDF, planilha, apresentação ou os códigos em .zip.
const DOWNLOAD_TYPES = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation',
  md: 'text/markdown; charset=utf-8',
  zip: 'application/zip'
};
function safeName(text, fallback) {
  return String(text || '').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;
}
app.get('/api/chats/:id/download', wrap(async (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const format = String(req.query.format || 'md').toLowerCase();
  if (!DOWNLOAD_TYPES[format]) return res.status(400).json({ error: 'Formato não suportado.' });
  const single = req.query.message ? chat.messages.find(m => m.id === req.query.message) : null;
  if (req.query.message && !single) return res.status(404).json({ error: 'Mensagem não encontrada.' });
  const base = `${safeName(chat.title, 'conversa')}${single ? ' - resposta' : ''}`;
  let body;
  let filename = `${base}.${format}`;

  if (format === 'zip') {
    const { default: JSZip } = await import('jszip');
    const texts = (single ? [single] : chat.messages.filter(m => m.role === 'assistant')).map(m => m.text || '');
    const files = single ? extractCodeBlocks(texts[0]).filter(b => b.code.trim()).map(b => ({ name: b.filename, code: b.code })) : collectProjectFiles(texts);
    if (!files.length) return res.status(404).json({ error: 'Não há blocos de código para baixar.' });
    const zip = new JSZip();
    // Pasta sem acentos: alguns descompactadores antigos (Windows) estragam nomes com acento.
    const folder = zip.folder(safeName(chat.title.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), 'projeto').replace(/ /g, '-'));
    for (const file of files) folder.file(file.name, file.code.endsWith('\n') ? file.code : `${file.code}\n`, { unixPermissions: /\.(sh|command|py)$/.test(file.name) ? 0o755 : 0o644 });
    body = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' });
    filename = `${safeName(chat.title, 'projeto')} - codigos.zip`;
  } else {
    let markdown;
    if (single) markdown = single.text || '';
    else {
      const lines = [`# ${chat.title}`, '', `_Exportado do Casa GPT em ${new Date().toLocaleString('pt-BR')}_`, ''];
      for (const m of chat.messages) {
        lines.push(`## ${m.role === 'user' ? 'Você' : `Casa GPT${m.model ? ` (${m.model})` : ''}`}`, '');
        if (m.files?.length) lines.push(`Anexos: ${m.files.map(f => f.name).join(', ')}`, '');
        lines.push(m.text || '', '');
      }
      markdown = lines.join('\n');
    }
    if (format === 'md') body = Buffer.from(markdown, 'utf8');
    else {
      const { OfficeParser } = await import('officeparser');
      const ast = await OfficeParser.parseOffice(Buffer.from(markdown || ' ', 'utf8'), { fileType: 'md' });
      const { value } = await ast.to(format, format === 'pdf' ? { pdfConfig: { engine: 'native' } } : undefined);
      body = Buffer.from(value);
    }
  }
  res.setHeader('Content-Type', DOWNLOAD_TYPES[format]);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(body);
}));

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
app.post('/api/chats/:id/workspace/upload', (req, res, next) => uploadFiles(req, res, next), (req, res) => {
  const root = ownWorkspace(req, res);
  if (!root) return;
  try {
    const dir = resolvePath(root, req.body?.dir || '.');
    fs.mkdirSync(dir, { recursive: true });
    const saved = (req.files || []).map(file => {
      const target = resolvePath(root, path.join(relativePath(root, dir), path.basename(file.originalname)));
      fs.writeFileSync(target, file.buffer);
      return relativePath(root, target);
    });
    res.json({ ok: true, saved });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

const uploadFiles = (req, res, next) => upload.array('files', MAX_FILES)(req, res, error => {
  if (!error) return next();
  const message = error.code === 'LIMIT_FILE_SIZE' ? `Arquivo maior que ${MAX_FILE_SIZE / 1024 / 1024} MB.`
    : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE' ? `Máximo de ${MAX_FILES} arquivos por mensagem.` : error.message;
  res.status(400).json({ error: message });
});

app.post('/api/chats/:id/messages', uploadFiles, wrap(async (req, res) => {
  const chat = ownChat(req);
  if (!chat) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const { providerID, modelID } = parseModelKey(req.body?.model);
  if (!providerID || !modelID) return res.status(400).json({ error: 'Selecione um modelo.' });
  const provider = findProvider(providerID);
  const regenerate = req.body?.regenerate === '1';
  const effort = normalizeEffort(req.body?.effort);
  const web = req.body?.web === '1';
  const research = req.body?.research === '1';
  const connectorsWanted = req.body?.connectors === '1' && req.user.admin;
  const connectors = connectorsWanted ? enabledConnectors() : [];
  const text = String(req.body?.text || '').trim();
  if (req.body?.mode !== undefined) chat.mode = ['code', 'agent'].includes(req.body.mode) ? req.body.mode : 'chat';
  if (chat.mode === 'agent' && !req.user.agent) return res.status(403).json({ error: 'Seu usuário não tem o modo Agente liberado (peça ao administrador: "agente": true no users.json).' });

  let previousAnswer = null;
  if (regenerate) {
    while (chat.messages.length && chat.messages.at(-1).role === 'assistant') { const popped = chat.messages.pop(); previousAnswer ||= popped; }
    if (!chat.messages.length) return res.status(400).json({ error: 'Não há mensagem para refazer.' });
  } else if (!text && !(req.files || []).length) {
    return res.status(400).json({ error: 'Escreva uma mensagem ou anexe um arquivo.' });
  }

  // A partir daqui a resposta é um fluxo de eventos (o OCR de arquivos grandes pode demorar).
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = payload => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`); };
  // Criados já aqui para que fechar a aba durante o OCR também interrompa a geração.
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableFinished) controller.abort(); });
  const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);
  res.on('close', () => clearInterval(heartbeat));

  if (connectorsWanted && provider.type !== 'chatgpt') send({ type: 'connectors', unsupported: true });
  const agentMode = chat.mode === 'agent';
  const root = agentMode ? workspaceDir(chat.id) : null;
  if (!regenerate) {
    // No modo Agente, os anexos também vão para a pasta de trabalho, para o agente manipulá-los.
    if (agentMode) {
      for (const file of req.files || []) fs.writeFileSync(resolvePath(root, path.basename(file.originalname)), file.buffer);
      if ((req.files || []).length) send({ type: 'files' });
    }
    const files = await processUploads(chat.id, req.files || [], { onStatus: status => send({ type: 'status', status }) });
    chat.messages.push({ id: newId('m'), role: 'user', text, files, createdAt: Date.now() });
    if (!chat.title || chat.title === 'Nova conversa') chat.title = makeTitle(text, files);
    send({ type: 'status', status: '' });
  }
  chat.model = req.body.model;
  if (controller.signal.aborted && !regenerate) { saveChat(chat); return res.end(); }
  saveChat(chat);
  send({ type: 'chat', chat: { id: chat.id, title: chat.title, mode: chat.mode, messages: chat.messages } });

  const settings = getSettings();
  const history = chat.messages.slice(-settings.historyLimit);
  const lastUserIndex = history.map(m => m.role).lastIndexOf('user');
  let workspaceNote = '';
  if (agentMode) {
    const { files: tree } = listTree(root, '.', { depth: 3, limit: 300 });
    const lines = tree.map(f => (f.type === 'dir' ? `${f.path}/` : f.path));
    workspaceNote = `Conteúdo atual da pasta de trabalho${lines.length >= 300 ? ' (parcial)' : ''}:\n${lines.length ? lines.join('\n') : '(vazia)'}\nExecução de comandos: ${!sandboxAvailable() ? 'indisponível neste sistema' : settings.agentCommands === false ? 'desativada' : 'ativada'}. Internet: ${settings.agentNetwork === false ? 'desativada' : 'ativada'}.`;
  }
  // Internet: o ChatGPT usa a busca da própria OpenAI; os demais, as ferramentas web_search e read_url do Casa GPT.
  const webTools = web && provider.type !== 'chatgpt' && (!agentMode || settings.agentNetwork !== false);
  const historyMessages = history.map((m, i) => toProviderMessage(chat.id, m, { includeImages: i >= lastUserIndex - 2 }));
  const userContext = [
    buildUserContext(req.user.username, chat.projectId || ''),
    buildSkillContext(req.user.username, { assistantId: chat.assistantId || '', lastUserText: history.filter(m => m.role === 'user').at(-1)?.text || '' })
  ].filter(Boolean).join('\n\n');
  const buildMessages = withWeb => {
    const systemPrompt = [
      settings.systemPrompt?.trim(),
      userContext,
      FORMAT_PROMPT({ agent: agentMode }),
      agentMode ? '' : userEditNotes(history, chat.artifactEdits),
      chat.mode === 'code' ? CODE_MODE_PROMPT : '',
      agentMode ? AGENT_PROMPT : '',
      withWeb ? WEB_PROMPT() : '',
      workspaceNote
    ].filter(Boolean).join('\n\n');
    return [...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []), ...historyMessages];
  };
  const messages = buildMessages(webTools);

  const assistant = { id: newId('m'), role: 'assistant', text: '', reasoning: '', model: modelID, providerID, providerName: provider.name, ...(effort ? { effort } : {}), ...(web ? { web: true } : {}), createdAt: Date.now() };
  const started = Date.now();
  const onEvent = event => {
    if (event.type === 'text') assistant.text += event.delta;
    if (event.type === 'reasoning') assistant.reasoning += event.delta;
    if (event.type === 'usage') assistant.usage = event.usage;
    if (event.type === 'model' && event.model && event.model !== modelID) assistant.servedBy = event.model;
    if (event.type === 'effort') { delete assistant.effort; assistant.effortIgnored = event.ignored; }
    if (event.type === 'web' && event.unsupported) { delete assistant.web; assistant.webIgnored = true; }
    if (event.type === 'tool') {
      assistant.steps ||= [];
      const index = assistant.steps.findIndex(s => s.id === event.step.id);
      if (index >= 0) assistant.steps[index] = event.step; else assistant.steps.push(event.step);
    }
    send(event);
  };
  // Contexto do modelo (quando o provedor informa): usado para ajustar o tamanho da conversa.
  let modelContext = 0;
  try { modelContext = Number((await listProviderModels(provider)).models.find(m => m.id === modelID)?.context) || 0; } catch { /* sem listagem */ }
  const liteSystem = [
    settings.systemPrompt?.trim(),
    'Responda em português do Brasil, de forma clara. Use Markdown simples.',
    agentMode ? AGENT_PROMPT : ''
  ].filter(Boolean).join('\n\n');
  let produced = false;
  const watched = event => {
    if (['text', 'reasoning', 'tool'].includes(event.type)) produced = true;
    onEvent(event);
  };
  const recover = (base, run) => withRecovery({
    messages: base, context: modelContext, liteSystem, signal: controller.signal,
    hasOutput: () => produced,
    onStatus: status => { if (/conversa/i.test(status)) assistant.adjusted = status; send({ type: 'status', status }); },
    attempt: async msgs => { const out = await run(msgs); send({ type: 'status', status: '' }); return out; }
  });
  let recoveryLog = [];
  try {
    const imageCommand = !regenerate && !agentMode && /^\/imagem(?:\s+([\s\S]*))?$/i.exec(text);
    if (imageCommand) {
      const prompt = (imageCommand[1] || '').trim();
      if (!prompt) onEvent({ type: 'text', delta: 'Escreva o que você quer ver depois do comando, por exemplo: `/imagem um farol ao entardecer, estilo aquarela`.' });
      else {
        const config = imageConfig();
        if (!config.ready) onEvent({ type: 'text', delta: `Ainda não dá para gerar imagens: ${config.reason}` });
        else {
          onEvent({ type: 'status', status: `Gerando a imagem com ${config.model}…` });
          try {
            const { buffer, mime } = await generateImage(prompt, { signal: controller.signal });
            const stored = saveUpload(chat.id, { originalname: `imagem.${mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png'}`, buffer });
            onEvent({ type: 'status', status: '' });
            onEvent({ type: 'text', delta: `![${prompt.replace(/[\[\]\n]/g, ' ').slice(0, 120)}](__imagens__/${stored})\n\n*Gerada por ${config.model} (${config.provider.name}).*` });
          } catch (error) {
            if (controller.signal.aborted) throw error;
            onEvent({ type: 'text', delta: `Não consegui gerar a imagem: ${error.message}` });
          }
        }
      }
    } else if (research && !agentMode) {
      await recover(messages, msgs => runResearch({ provider, model: modelID, messages: msgs, signal: controller.signal, onEvent: watched, effort }));
    } else if (agentMode) {
      const ctx = { root, network: settings.agentNetwork !== false, allowCommands: settings.agentCommands !== false };
      if (provider.type === 'chatgpt') await recover(messages, msgs => streamChatGPT({ model: modelID, messages: msgs, signal: controller.signal, onEvent: watched, agent: ctx, reasoningEffort: effort, web, connectors }));
      else await recover(messages, msgs => runAgent({ provider, model: modelID, messages: msgs, ctx, signal: controller.signal, onEvent: watched, effort, toolset: { files: true, web: webTools } }));
    } else if ((web || connectors.length) && provider.type === 'chatgpt') {
      await recover(messages, msgs => streamChatGPT({ model: modelID, messages: msgs, signal: controller.signal, onEvent: watched, reasoningEffort: effort, web, connectors }));
    } else if (web) {
      try {
        await recover(messages, msgs => runAgent({
          provider, model: modelID, messages: msgs, signal: controller.signal, onEvent: watched, effort,
          ctx: { root: null, network: true, allowCommands: false }, toolset: { files: false, web: true }, maxSteps: 25
        }));
      } catch (error) {
        // Modelo sem suporte a ferramentas: responde sem internet e avisa.
        if (!error.noTools || controller.signal.aborted) throw error;
        onEvent({ type: 'web', unsupported: true });
        await recover(buildMessages(false), msgs => streamChat({ provider, model: modelID, messages: msgs, signal: controller.signal, onEvent: watched, effort }));
      }
    } else {
      await recover(messages, msgs => streamChat({ provider, model: modelID, messages: msgs, signal: controller.signal, onEvent: watched, effort }));
    }
    if (!assistant.text && !assistant.reasoning && !assistant.steps?.length) assistant.error = 'O modelo não retornou conteúdo.';
  } catch (error) {
    if (controller.signal.aborted) assistant.stopped = true;
    else {
      assistant.error = error.message || 'Falha ao gerar a resposta.';
      const hint = errorHint(assistant.error);
      if (hint) assistant.errorHint = hint;
      recoveryLog = error.recoveryLog || [];
    }
  } finally {
    clearInterval(heartbeat);
  }
  if (assistant.error) {
    // Sugere um modelo que respondeu bem recentemente (mesmo provedor primeiro).
    try {
      const health = healthMap();
      const okKeys = Object.entries(health).filter(([k, h]) => h.status === 'ok' && k !== `${providerID}::${modelID}`).sort((a, b) => b[1].at - a[1].at).map(([k]) => k);
      const sameProvider = okKeys.find(k => k.startsWith(`${providerID}::`));
      const suggestion = sameProvider || okKeys.find(k => k.startsWith('chatgpt::')) || okKeys[0];
      if (suggestion && suggestion !== `${providerID}::${modelID}`) assistant.suggest = suggestion;
    } catch { /* sem sugestão */ }
    logError({
      kind: 'modelo', user: req.user.username, message: assistant.error, hint: assistant.errorHint, category: failureKind(assistant.error),
      provider: provider.name, model: modelID, mode: research ? 'pesquisa' : agentMode ? 'agente' : web ? 'internet' : chat.mode || 'chat',
      chatId: chat.id, adjust: assistant.adjusted, attempts: recoveryLog, promptChars: JSON.stringify(messages).length
    });
  }
  if (!assistant.stopped && !/^\/imagem/i.test(text)) { try { recordHealth(`${providerID}::${modelID}`, assistant.error || ''); } catch { /* registro é só informativo */ } }
  assistant.steps?.forEach(step => { if (step.status === 'running') step.status = 'stopped'; });
  assistant.text = assistant.text.trim();
  assistant.durationMs = Date.now() - started;
  // Refazer guarda a resposta anterior como outra versão (dá para voltar a ela ou comparar).
  if (previousAnswer) {
    const { versions: older = [], ...rest } = previousAnswer;
    assistant.versions = [...older, rest].slice(-8);
  }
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
  startScheduler(PORT);
  console.log(`\nCasa GPT ${VERSION} rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if ((getSettings().remoteAccess && process.env.CASA_TUNNEL !== '0') || process.env.CASA_TUNNEL === '1') {
    console.log('Acesso de qualquer lugar: iniciando túnel Cloudflare…');
    startTunnel(PORT);
  }
  const enabled = getSettings().providers.filter(p => p.enabled).map(p => p.name);
  console.log(`Site: https://jesuspity.github.io/CasaGPT/ (conecta neste programa)`);
  console.log(`Usuários: ${loadUsers().map(u => u.username).join(', ') || 'NENHUM'} — edite ${USERS_FILE}`);
  console.log(`Provedores ativos: ${enabled.join(', ') || 'nenhum (configure em ⚙ Configurações)'}\n`);
});
