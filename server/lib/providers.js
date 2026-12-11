import { getSettings, resolveKey } from './settings.js';
import { loginStatus, listModels as listChatGPTModels, streamChatGPT } from './chatgpt.js';
import { applyEffort, effortLevels, isEffortError } from './effort.js';

const MODEL_CACHE_MS = 10 * 60 * 1000;
const modelCache = new Map();

// Modelos que não são de conversa (áudio, imagem, embeddings etc.).
const NON_CHAT = /(embed|whisper|tts|orpheus|playai|transcribe|audio|imagen|veo|image-generation|-image|dall-e|moderation|guard|rerank|lyria|\baqa\b|computer-use|native-audio|-live|realtime|robotics|banana|sora|search-preview)/i;

function headersFor(provider, settings) {
  const key = resolveKey(provider, settings);
  return {
    'Content-Type': 'application/json',
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
    ...(provider.id === 'anthropic' && key ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : {}),
    ...(provider.headers || {})
  };
}

function isFree(model) {
  if (String(model.id).endsWith(':free')) return true;
  const pricing = model.pricing;
  return Boolean(pricing && Number(pricing.prompt) === 0 && Number(pricing.completion) === 0);
}

function normalizeModels(provider, payload) {
  const list = Array.isArray(payload) ? payload : (payload?.data || payload?.models || []);
  const filters = String(provider.modelFilter || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  let models = list
    .map(m => ({
      raw: m,
      id: String(m.id || m.name || '').replace(/^models\//, ''),
      name: m.name || m.display_name || m.displayName || m.id,
      context: m.context_length || m.context_window || m.inputTokenLimit || null,
      available: m.available !== false,
      vision: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities.includes('image') : undefined
    }))
    .map(m => ({ ...m, effort: effortLevels(provider, m.id, m.raw) || undefined }))
    .filter(m => m.id && m.available && !NON_CHAT.test(m.id));
  if (provider.freeOnly) models = models.filter(m => isFree(m.raw));
  if (filters.length) models = models.filter(m => filters.some(f => m.id.toLowerCase().includes(f) || String(m.name).toLowerCase().includes(f)));
  const extra = String(provider.extraModels || '').split(/[\n,]/).map(s => s.trim()).filter(Boolean);
  for (const id of extra) if (!models.some(m => m.id === id)) models.push({ id, name: id, context: null, manual: true, effort: effortLevels(provider, id) || undefined });
  return models
    .map(({ raw, ...rest }) => ({
      ...rest,
      name: String(rest.name || rest.id).replace(/^models\//, ''),
      providerID: provider.id,
      providerName: provider.name,
      key: `${provider.id}::${rest.id}`,
      free: provider.id === 'openrouter' ? isFree(raw || {}) : undefined
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listProviderModels(provider, { force = false } = {}) {
  const settings = getSettings();
  const cacheKey = JSON.stringify([provider.id, provider.baseURL, provider.freeOnly, provider.modelFilter, provider.extraModels, Boolean(resolveKey(provider, settings))]);
  const cached = modelCache.get(provider.id);
  if (!force && cached && cached.key === cacheKey && Date.now() - cached.at < MODEL_CACHE_MS) return cached.value;

  const started = Date.now();
  let value;
  if (provider.type === 'chatgpt') {
    try {
      const status = await loginStatus({ force });
      if (!status.installed) throw new Error('Codex não instalado (rode npm install).');
      if (!status.loggedIn) throw new Error('Entre com sua conta do ChatGPT nas Configurações.');
      const filters = String(provider.modelFilter || '').split(',').map(f => f.trim().toLowerCase()).filter(Boolean);
      const list = (await listChatGPTModels()).filter(m => !filters.length || filters.some(f => m.id.toLowerCase().includes(f) || m.name.toLowerCase().includes(f)));
      const models = list.map(m => ({ ...m, providerID: provider.id, providerName: provider.name, key: `${provider.id}::${m.id}` }));
      value = { ok: true, models, ms: Date.now() - started };
    } catch (error) {
      value = { ok: false, error: error.message, models: [], ms: Date.now() - started };
    }
    modelCache.set(provider.id, { key: cacheKey, at: Date.now(), value });
    return value;
  }
  try {
    const needsKey = !/127\.0\.0\.1|localhost/.test(provider.baseURL);
    if (needsKey && !resolveKey(provider, settings)) throw new Error('Sem chave de API configurada.');
    const response = await fetch(`${provider.baseURL}/models`, { headers: headersFor(provider, settings), signal: AbortSignal.timeout(12000) });
    const text = await response.text();
    if (!response.ok) throw new Error(extractError(text) || `HTTP ${response.status}`);
    value = { ok: true, models: normalizeModels(provider, JSON.parse(text)), ms: Date.now() - started };
  } catch (error) {
    const reason = error.cause?.code === 'ECONNREFUSED' ? 'Serviço não está rodando neste endereço.' : (error.name === 'TimeoutError' ? 'Tempo de resposta esgotado.' : error.message);
    // Mesmo sem listagem, os modelos manuais continuam disponíveis.
    const manual = normalizeModels(provider, []);
    value = { ok: false, error: reason, models: manual, ms: Date.now() - started };
  }
  modelCache.set(provider.id, { key: cacheKey, at: Date.now(), value });
  return value;
}

export function clearModelCache() {
  modelCache.clear();
}

/** Servidor local: roda neste computador ou na rede de casa (endereço local/privado). O ChatGPT pela conta é remoto. */
export function isLocalProvider(provider) {
  if (!provider || provider.type === 'chatgpt') return false;
  let host = '';
  try { host = new URL(provider.baseURL).hostname.toLowerCase(); } catch { return false; }
  return host === 'localhost' || host.endsWith('.local') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host === '::1' || host === '[::1]';
}

export async function listAllModels({ force = false } = {}) {
  const settings = getSettings();
  const enabled = settings.providers.filter(p => p.enabled);
  const results = await Promise.all(enabled.map(async provider => ({ provider, result: await listProviderModels(provider, { force }) })));
  return {
    models: results.flatMap(r => r.result.models.map(m => ({ ...m, local: isLocalProvider(r.provider) }))),
    providers: results.map(({ provider, result }) => ({
      id: provider.id, name: provider.name, local: isLocalProvider(provider), ok: result.ok, error: result.error || null, count: result.models.length, ms: result.ms
    }))
  };
}

function extractError(text) {
  try {
    const json = JSON.parse(text);
    const err = Array.isArray(json) ? json[0]?.error : json.error;
    const message = typeof err === 'string' ? err : (err?.message || json.message || '');
    const raw = err?.metadata?.raw ? ` (${String(err.metadata.raw).slice(0, 300)})` : '';
    return message ? `${message}${raw}` : text.slice(0, 400);
  } catch {
    return String(text || '').slice(0, 400);
  }
}

/**
 * Envia a conversa ao provedor com streaming e chama onEvent para cada trecho.
 * Eventos: { type: 'text' | 'reasoning', delta } e { type: 'usage', usage }.
 */
/**
 * Envia o pedido ao provedor com o esforço escolhido. Se o provedor recusar o esforço
 * (modelo sem raciocínio ou nível não aceito), avisa com { type: 'effort' } e refaz no padrão.
 */
async function postChat(provider, settings, body, { signal, effort, onEvent }) {
  const send = payload => fetch(`${provider.baseURL}/chat/completions`, {
    method: 'POST', headers: headersFor(provider, settings), body: JSON.stringify(payload), signal
  });
  const response = await send(applyEffort(provider, { ...body }, effort));
  if (response.ok || !effort) return { response };
  const errorText = await response.text().catch(() => '');
  if (!isEffortError(response.status, errorText)) return { response, errorText };
  onEvent?.({ type: 'effort', ignored: effort, detail: extractError(errorText) });
  return { response: await send(body) };
}

export async function streamChat({ provider, model, messages, signal, onEvent, effort = '' }) {
  if (provider.type === 'chatgpt') return streamChatGPT({ model, messages, signal, onEvent, reasoningEffort: effort });
  const settings = getSettings();
  const body = { model, messages, stream: true };
  if (settings.temperature !== undefined && settings.temperature !== null) body.temperature = Number(settings.temperature);
  if (settings.maxTokens > 0) body.max_tokens = settings.maxTokens;

  const { response, errorText } = await postChat(provider, settings, body, { signal, effort, onEvent });
  if (!response.ok || !response.body) {
    const text = errorText ?? await response.text().catch(() => '');
    const error = new Error(`${provider.name}: ${extractError(text) || `HTTP ${response.status}`}`);
    error.status = response.status;
    error.retryAfter = Number(response.headers.get('retry-after')) || 0;
    throw error;
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    // Alguns servidores ignoram stream:true e devolvem a resposta completa.
    const json = await response.json();
    const msg = json.choices?.[0]?.message || {};
    if (msg.reasoning || msg.reasoning_content) onEvent({ type: 'reasoning', delta: msg.reasoning || msg.reasoning_content });
    if (msg.content) onEvent({ type: 'text', delta: msg.content });
    if (json.usage) onEvent({ type: 'usage', usage: json.usage });
    if (json.model) onEvent({ type: 'model', model: json.model });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let reportedModel = false;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let chunk;
      try { chunk = JSON.parse(data); } catch { continue; }
      if (chunk.error) throw new Error(`${provider.name}: ${chunk.error.message || JSON.stringify(chunk.error)}`);
      if (!reportedModel && chunk.model) { onEvent({ type: 'model', model: chunk.model }); reportedModel = true; }
      const delta = chunk.choices?.[0]?.delta || {};
      const reasoning = delta.reasoning || delta.reasoning_content || delta.thinking;
      if (typeof reasoning === 'string' && reasoning) onEvent({ type: 'reasoning', delta: reasoning });
      if (typeof delta.content === 'string' && delta.content) onEvent({ type: 'text', delta: delta.content });
      if (chunk.usage) onEvent({ type: 'usage', usage: chunk.usage });
    }
  }
}

/**
 * Como streamChat, mas oferecendo ferramentas (function calling). Repassa texto e
 * raciocínio em tempo real e devolve { text, toolCalls, finishReason }.
 */
export async function streamChatWithTools({ provider, model, messages, tools, signal, onEvent, effort = '' }) {
  const settings = getSettings();
  const body = { model, messages, stream: true, tools, tool_choice: 'auto' };
  if (settings.temperature !== undefined && settings.temperature !== null) body.temperature = Math.min(Number(settings.temperature), 1);
  const { response, errorText } = await postChat(provider, settings, body, { signal, effort, onEvent });
  if (!response.ok || !response.body) {
    const text = errorText ?? await response.text().catch(() => '');
    const message = extractError(text) || `HTTP ${response.status}`;
    const noTools = /tool|function/i.test(message) && /support|not available|unsupported|invalid/i.test(message);
    const error = new Error(noTools ? `${provider.name}: este modelo não aceita ferramentas (modo Agente). Escolha outro, por exemplo Groq · GPT OSS 120B ou Gemini. Detalhe: ${message}` : `${provider.name}: ${message}`);
    error.status = response.status;
    error.retryAfter = Number(response.headers.get('retry-after')) || 0;
    error.noTools = noTools;
    throw error;
  }
  const calls = [];
  let text = '';
  let finishReason = '';
  const addCalls = list => {
    for (const call of list || []) {
      // Sem "index" (alguns provedores): mesmo id = mesma chamada; id novo = nova chamada.
      let index = call.index;
      if (!Number.isInteger(index)) {
        const known = call.id ? calls.findIndex(c => c && c.id === call.id) : -1;
        index = known >= 0 ? known : (call.id || !calls.length ? calls.length : calls.length - 1);
      }
      const slot = calls[index] || (calls[index] = { id: '', name: '', arguments: '' });
      if (call.id) slot.id = call.id;
      // Gemini: a "thought_signature" precisa voltar junto com a chamada na próxima rodada.
      if (call.extra_content) slot.extra_content = { ...(slot.extra_content || {}), ...call.extra_content };
      if (call.function?.name) slot.name += call.function.name;
      if (call.function?.arguments) slot.arguments += typeof call.function.arguments === 'string' ? call.function.arguments : JSON.stringify(call.function.arguments);
    }
  };
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await response.json();
    const msg = json.choices?.[0]?.message || {};
    if (msg.reasoning || msg.reasoning_content) onEvent({ type: 'reasoning', delta: msg.reasoning || msg.reasoning_content });
    if (msg.content) { text = msg.content; onEvent({ type: 'text', delta: msg.content }); }
    addCalls(msg.tool_calls);
    finishReason = json.choices?.[0]?.finish_reason || '';
    if (json.usage) onEvent({ type: 'usage', usage: json.usage });
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let reportedModel = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let chunk;
        try { chunk = JSON.parse(data); } catch { continue; }
        if (chunk.error) throw new Error(`${provider.name}: ${chunk.error.message || JSON.stringify(chunk.error)}`);
        if (!reportedModel && chunk.model) { onEvent({ type: 'model', model: chunk.model }); reportedModel = true; }
        const choice = chunk.choices?.[0] || {};
        const delta = choice.delta || {};
        const reasoning = delta.reasoning || delta.reasoning_content || delta.thinking;
        if (typeof reasoning === 'string' && reasoning) onEvent({ type: 'reasoning', delta: reasoning });
        if (typeof delta.content === 'string' && delta.content) { text += delta.content; onEvent({ type: 'text', delta: delta.content }); }
        if (delta.tool_calls) addCalls(delta.tool_calls);
        if (choice.finish_reason) finishReason = choice.finish_reason;
        if (chunk.usage) onEvent({ type: 'usage', usage: chunk.usage });
      }
    }
  }
  const toolCalls = calls.filter(c => c && c.name).map((c, i) => ({ ...c, id: c.id || `call_${Date.now().toString(36)}_${i}` }));
  return { text, toolCalls, finishReason };
}
