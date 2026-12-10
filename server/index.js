import express from 'express';
import multer from 'multer';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const OPENCODE_PORT = Number(process.env.OPENCODE_PORT || 4097);
const OPENCODE_URL = process.env.OPENCODE_URL || `http://127.0.0.1:${OPENCODE_PORT}`;
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 5 }
});

let opencodeProcess = null;
let opencodeSpawnError = null;
let ownsOpenCode = false;
let startingPromise = null;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function probeOpenCode() {
  try {
    const response = await fetch(`${OPENCODE_URL}/api/info`, {
      signal: AbortSignal.timeout(1800)
    });
    if (response.ok) {
      const info = await response.json();
      return { ...info, healthy: true, apiV2: true };
    }
    // Distingue um servidor OpenCode 1.x de um servidor ainda indisponível.
    const legacy = await fetch(`${OPENCODE_URL}/global/health`, { signal: AbortSignal.timeout(900) }).catch(() => null);
    if (legacy?.ok) {
      const health = await legacy.json().catch(() => ({}));
      return { ...health, healthy: true, apiV2: false };
    }
    return null;
  } catch {
    return null;
  }
}

async function ensureOpenCode() {
  const current = await probeOpenCode();
  if (current?.healthy && current.apiV2) return current;
  if (current?.healthy && !current.apiV2) {
    throw new Error('Esta instalação parece ser OpenCode 1.x. O Casa GPT requer OpenCode 2.x (API V2). Atualize a CLI e tente novamente.');
  }
  if (startingPromise) return startingPromise;

  startingPromise = (async () => {
    opencodeSpawnError = null;
    const command = process.env.OPENCODE_BIN || 'opencode';
    try {
      opencodeProcess = spawn(command, ['serve', '--hostname', '127.0.0.1', '--port', String(OPENCODE_PORT)], {
        cwd: ROOT,
        env: { ...process.env },
        shell: process.platform === 'win32',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      ownsOpenCode = true;
      opencodeProcess.stdout?.on('data', chunk => process.stdout.write(`[OpenCode] ${chunk}`));
      opencodeProcess.stderr?.on('data', chunk => process.stderr.write(`[OpenCode] ${chunk}`));
      opencodeProcess.on('error', error => {
        opencodeSpawnError = error.message;
        console.error('Não foi possível iniciar o OpenCode:', error.message);
      });
      opencodeProcess.on('exit', (code) => {
        if (code && code !== 0) console.error(`OpenCode encerrou com código ${code}`);
        opencodeProcess = null;
        ownsOpenCode = false;
      });

      for (let attempt = 0; attempt < 24; attempt += 1) {
        await sleep(500);
        const health = await probeOpenCode();
        if (health?.healthy && health.apiV2) return health;
        if (health?.healthy && !health.apiV2) {
          if (ownsOpenCode && opencodeProcess) {
            opencodeProcess.kill();
            opencodeProcess = null;
            ownsOpenCode = false;
          }
          throw new Error('A CLI encontrada é OpenCode 1.x. Instale/atualize para OpenCode 2.x com: npm install -g @opencode/cli');
        }
        if (opencodeSpawnError) break;
      }
      throw new Error(opencodeSpawnError || 'O servidor OpenCode não respondeu na porta configurada.');
    } catch (error) {
      opencodeSpawnError = error.message;
      throw error;
    } finally {
      startingPromise = null;
    }
  })();
  return startingPromise;
}

async function ocRequest(route, options = {}) {
  const health = await ensureOpenCode();
  if (!health?.healthy) throw new Error('Servidor OpenCode indisponível.');
  const response = await fetch(`${OPENCODE_URL}${route}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    },
    signal: options.signal
  });
  const raw = await response.text();
  let payload = null;
  if (raw) {
    try { payload = JSON.parse(raw); }
    catch { payload = { message: raw }; }
  }
  if (!response.ok) {
    const message = payload?.message || payload?.error?.message || payload?._tag || `OpenCode respondeu HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.details = payload;
    throw error;
  }
  return payload;
}

function unwrap(value) {
  if (value && typeof value === 'object' && 'data' in value && Object.keys(value).length <= 3) return value.data;
  return value;
}

function toArray(value, candidateKeys = ['data', 'models', 'all', 'items', 'sessions']) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  for (const key of candidateKeys) {
    if (Array.isArray(value[key])) return value[key];
  }
  if (value.data && typeof value.data === 'object') {
    for (const key of candidateKeys) {
      if (Array.isArray(value.data[key])) return value.data[key];
    }
  }
  return [];
}

function normalizeModel(model, providerNames = {}) {
  const rawID = model.id || model.modelID || model.modelId || '';
  const providerID = model.providerID || model.provider?.id || model.providerId ||
    (typeof rawID === 'string' && rawID.includes('/') ? rawID.split('/')[0] : '');
  const id = typeof rawID === 'string' && providerID && rawID.startsWith(`${providerID}/`)
    ? rawID.slice(providerID.length + 1)
    : rawID;
  return {
    providerID,
    providerName: model.provider?.name || model.providerName || providerNames[providerID] || providerID,
    id,
    name: model.name || model.label || id,
    family: model.family || '',
    releaseDate: model.releaseDate || null,
    capabilities: model.capabilities || {},
    limit: model.limit || null
  };
}

function extractModels(payload, providerNames = {}) {
  const direct = toArray(payload, ['data', 'models', 'items']);
  let models = direct;
  if (!models.length) {
    const candidate = payload?.models || payload?.data || payload;
    const flatten = (value, providerHint = '') => {
      if (Array.isArray(value)) return value.flatMap(item => flatten(item, providerHint));
      if (!value || typeof value !== 'object') return [];
      const providerID = value.providerID || value.providerId || (value.models ? value.id : '') || providerHint;
      if (value.models) return flatten(value.models, providerID);
      if (value.modelID || value.modelId || (value.id && (providerID || String(value.id).includes('/')))) {
        return [{ ...value, providerID: value.providerID || value.providerId || providerID }];
      }
      return Object.entries(value).flatMap(([key, child]) => {
        if (child && typeof child === 'object' && !Array.isArray(child) &&
            !child.id && !child.modelID && !child.modelId && !child.models) {
          return flatten({ ...child, id: key }, providerHint);
        }
        return flatten(child, providerHint || key);
      });
    };
    models = flatten(candidate);
  }
  return models.map(model => normalizeModel(model, providerNames)).filter(model => model.providerID && model.id);
}

function extractConnectedProviders(providers) {
  const raw = providers?.connected || providers?.connectedProviders || [];
  if (Array.isArray(raw)) {
    return raw.map(item => typeof item === 'string' ? item : item?.id || item?.providerID).filter(Boolean);
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw)
      .filter(([, value]) => value === true || value?.connected === true)
      .map(([key]) => key);
  }
  return [];
}

function extractProviderNames(providers) {
  const list = providers?.all || providers?.providers || [];
  const names = {};
  if (Array.isArray(list)) {
    for (const provider of list) {
      if (provider?.id) names[provider.id] = provider.name || provider.id;
    }
  }
  return names;
}

function normalizeDefaultModel(value, providerID = '') {
  if (!value) return null;
  if (typeof value === 'string') return value.includes('/') || !providerID ? value : `${providerID}/${value}`;
  if (value.providerID && (value.id || value.modelID)) return `${value.providerID}/${value.id || value.modelID}`;
  return null;
}

function normalizeMessage(item) {
  const info = item?.info || item || {};
  const type = info.type || info.role || 'assistant';
  const role = type === 'user' || type === 'synthetic' ? 'user' : (type === 'assistant' ? 'assistant' : 'system');
  const parts = item?.parts || info.content || info.parts || [];
  let text = info.text || '';
  if (!text && Array.isArray(parts)) {
    text = parts
      .filter(part => part && (part.type === 'text' || part.type === 'output_text' || typeof part.text === 'string'))
      .map(part => part.text || part.content || '')
      .join('');
  }
  const files = (info.files || item?.files || []).map(file => ({
    name: file.name || file.filename || 'Arquivo anexado',
    mime: file.mime || file.mimeType || file.type || ''
  }));
  return {
    id: info.id || `${role}-${info.time?.created || Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role,
    text,
    files,
    createdAt: info.time?.created || info.time?.updated || info.createdAt || null,
    model: info.model || null,
    error: info.error?.message || null
  };
}

function extractSessions(payload) {
  const sessions = toArray(payload, ['data', 'sessions', 'items']);
  return sessions.map(session => ({
    id: session.id,
    title: session.title || 'Nova conversa',
    updatedAt: session.time?.updated || session.time?.created || session.updatedAt || 0,
    createdAt: session.time?.created || session.createdAt || 0,
    model: session.model || null
  })).filter(session => session.id);
}

app.get('/api/status', async (_req, res) => {
  try {
    const health = await ensureOpenCode();
    const [providersResult, modelsResult] = await Promise.allSettled([
      ocRequest('/api/provider'),
      ocRequest('/api/model')
    ]);

    const providerError = providersResult.status === 'rejected' ? providersResult.reason?.message : null;
    const modelError = modelsResult.status === 'rejected' ? modelsResult.reason?.message : null;
    if (providersResult.status === 'rejected' && modelsResult.status === 'rejected') {
      throw new Error(`OpenCode está ativo, mas não foi possível consultar provedores nem modelos. Provedores: ${providerError}. Modelos: ${modelError}.`);
    }

    const providersRaw = providersResult.status === 'fulfilled' ? providersResult.value : {};
    const modelsRaw = modelsResult.status === 'fulfilled' ? modelsResult.value : {};
    const providers = providersRaw?.data || providersRaw || {};
    const connected = extractConnectedProviders(providers);
    const providerNames = extractProviderNames(providers);
    const catalogModels = extractModels(modelsRaw, providerNames);
    // Mostra todos os modelos quando o servidor não fornece a lista de conexão;
    // quando fornece, limita a lista aos provedores realmente conectados.
    const models = connected.length
      ? catalogModels.filter(model => connected.includes(model.providerID))
      : catalogModels;
    const explicitConnected = Object.entries(providers || {}).some(([key, value]) =>
      key !== 'connected' && value && typeof value === 'object' && value.connected === true
    );
    const detectedProviders = connected.length
      ? connected
      : [...new Set(models.map(model => model.providerID))];
    const authenticated = detectedProviders.length > 0 || explicitConnected;
    const defaultValue = providers.default?.[connected[0]] || providers.defaultModel || null;
    const defaultModel = normalizeDefaultModel(defaultValue, connected[0] || '');

    let message;
    if (authenticated && models.length) {
      message = `Provedor(es) disponível(is): ${detectedProviders.map(id => providerNames[id] || id).join(', ') || 'OpenCode'}.`;
    } else if (authenticated) {
      message = 'Provedor autenticado, mas o OpenCode não retornou modelos disponíveis para este projeto.';
    } else if (providerError || modelError) {
      message = `Não foi possível verificar completamente a conexão. ${providerError || modelError}`;
    } else {
      message = 'OpenCode respondeu, mas não identificou nenhum provedor autenticado. Conecte um provedor e atualize a conexão.';
    }

    res.json({
      ok: true,
      opencode: { healthy: true, version: health.version || 'desconhecida', api: 'v2' },
      authenticated,
      connectedProviders: detectedProviders,
      models,
      defaultModel,
      message,
      diagnostics: {
        providerEndpoint: providerError ? `erro: ${providerError}` : 'ok',
        modelEndpoint: modelError ? `erro: ${modelError}` : 'ok',
        catalogModelCount: catalogModels.length,
        connectedProviderCount: detectedProviders.length
      }
    });
  } catch (error) {
    res.status(200).json({
      ok: false,
      opencode: { healthy: false },
      authenticated: false,
      connectedProviders: [],
      models: [],
      message: error.message || 'Não foi possível iniciar ou consultar o OpenCode.',
      setup: 'Verifique `opencode --version` e confirme que a CLI instalada é compatível com a API V2.'
    });
  }
});

app.get('/api/models', async (_req, res) => {
  try {
    const [modelsRaw, providersRaw] = await Promise.all([
      ocRequest('/api/model'),
      ocRequest('/api/provider')
    ]);
    const providers = providersRaw?.data || providersRaw || {};
    const connected = extractConnectedProviders(providers);
    const providerNames = extractProviderNames(providers);
    const catalogModels = extractModels(modelsRaw, providerNames);
    const models = connected.length
      ? catalogModels.filter(model => connected.includes(model.providerID))
      : catalogModels;
    res.json({ models, connected, authenticated: connected.length > 0 });
  } catch (error) {
    res.status(error.status || 503).json({ error: error.message });
  }
});

app.get('/api/chats', async (_req, res) => {
  try {
    const payload = await ocRequest('/api/session?limit=100&order=desc&parentID=null');
    res.json({ chats: extractSessions(payload) });
  } catch (error) {
    res.status(error.status || 503).json({ error: error.message });
  }
});

app.post('/api/chats', async (req, res) => {
  try {
    const title = String(req.body?.title || 'Nova conversa').slice(0, 100);
    const payload = await ocRequest('/api/session', {
      method: 'POST',
      body: JSON.stringify({ title })
    });
    const session = unwrap(payload);
    res.json({ chat: { id: session?.id, title: session?.title || title, createdAt: session?.time?.created || Date.now() } });
  } catch (error) {
    res.status(error.status || 503).json({ error: error.message });
  }
});

app.get('/api/chats/:id/messages', async (req, res) => {
  try {
    const payload = await ocRequest(`/api/session/${encodeURIComponent(req.params.id)}/message?order=asc&limit=300`);
    const messages = toArray(payload, ['data', 'messages', 'items']).map(normalizeMessage).filter(message => message.role !== 'system' || message.text);
    res.json({ messages });
  } catch (error) {
    res.status(error.status || 503).json({ error: error.message });
  }
});

app.post('/api/chats/:id/messages', upload.array('files', 5), async (req, res) => {
  try {
    const sessionID = req.params.id;
    const text = String(req.body?.text || '').trim();
    const providerID = String(req.body?.providerID || 'openai');
    const modelID = String(req.body?.modelID || '').trim();
    const files = (req.files || []).map(file => ({
      uri: `data:${file.mimetype || 'application/octet-stream'};base64,${file.buffer.toString('base64')}`,
      name: file.originalname,
      description: `Arquivo enviado pelo usuário: ${file.originalname}`
    }));
    if (!text && files.length === 0) return res.status(400).json({ error: 'Escreva uma mensagem ou anexe um arquivo.' });

    if (modelID) {
      await ocRequest(`/api/session/${encodeURIComponent(sessionID)}/model`, {
        method: 'POST',
        body: JSON.stringify({ model: { providerID, id: modelID } })
      });
    }
    const body = {
      text: text || 'Analise o(s) arquivo(s) anexado(s) e explique o conteúdo.',
      files
    };

    const payload = await ocRequest(`/api/session/${encodeURIComponent(sessionID)}/prompt`, {
      method: 'POST',
      body: JSON.stringify(body)
    });

    // Nomeia automaticamente a conversa com base na primeira mensagem.
    if (text) {
      const current = await ocRequest(`/api/session/${encodeURIComponent(sessionID)}`).catch(() => null);
      const currentTitle = current?.title || current?.data?.title || '';
      if (!currentTitle || currentTitle === 'Nova conversa') {
        await ocRequest(`/api/session/${encodeURIComponent(sessionID)}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: text.replace(/\s+/g, ' ').slice(0, 54) })
        }).catch(() => {});
      }
    }
    res.json({ queued: true, result: payload || null });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message, details: error.details || null });
  }
});

app.patch('/api/chats/:id', async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 100);
    if (!title) return res.status(400).json({ error: 'O título não pode ficar vazio.' });
    await ocRequest(`/api/session/${encodeURIComponent(req.params.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title })
    });
    res.json({ ok: true });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.delete('/api/chats/:id', async (req, res) => {
  try {
    await ocRequest(`/api/session/${encodeURIComponent(req.params.id)}`, { method: 'DELETE' });
    res.json({ ok: true });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.post('/api/chats/:id/stop', async (req, res) => {
  try {
    await ocRequest(`/api/session/${encodeURIComponent(req.params.id)}/interrupt`, { method: 'POST', body: JSON.stringify({}) });
    res.json({ ok: true });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.get('/api/chats/:id/active', async (req, res) => {
  try {
    const payload = await ocRequest('/api/session/active');
    const active = toArray(payload, ['data', 'sessions', 'items']).some(item => (item.id || item.sessionID) === req.params.id);
    res.json({ active });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Ponte SSE: encaminha eventos do OpenCode para o navegador, sem expor sua porta diretamente.
app.get('/api/events', async (_req, res) => {
  let upstream;
  try {
    await ensureOpenCode();
    upstream = await fetch(`${OPENCODE_URL}/api/event`, { signal: AbortSignal.timeout(24 * 60 * 60 * 1000) });
    if (!upstream.ok || !upstream.body) throw new Error(`Não foi possível abrir o fluxo de eventos (${upstream.status}).`);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);
    res.on('close', () => {
      clearInterval(heartbeat);
      reader.cancel().catch(() => {});
    });
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
        if (!data) continue;
        res.write(`data: ${data}\n\n`);
      }
    }
  } catch (error) {
    if (!res.headersSent) res.status(503).end(error.message);
    else res.end();
  }
});

// Em produção, o Express também entrega a interface compilada.
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

const server = app.listen(PORT, HOST, () => {
  console.log(`\nCasa GPT disponível em http://${HOST}:${PORT}`);
  console.log(`OpenCode será iniciado em ${OPENCODE_URL}`);
  ensureOpenCode().then(() => console.log('OpenCode pronto.')).catch(error => console.error(`OpenCode: ${error.message}`));
});

async function shutdown() {
  server.close();
  if (ownsOpenCode && opencodeProcess) opencodeProcess.kill();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
