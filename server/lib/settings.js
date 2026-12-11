import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ROOT, writeJSON, readJSON } from './storage.js';

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

// Catálogo de provedores conhecidos. Todos usam o formato OpenAI (/v1/chat/completions),
// que é suportado nativamente ou por camada de compatibilidade em cada serviço.
export const PROVIDER_PRESETS = [
  {
    id: 'chatgpt', name: 'ChatGPT (sua conta)', baseURL: 'chatgpt://conta', type: 'chatgpt', noKey: true, keyRef: '',
    docs: 'https://chatgpt.com', note: 'Usa o login da sua assinatura do ChatGPT (Plus/Pro/Business), sem chave de API. Ferramentas desligadas: só texto.'
  },
  {
    id: 'freellmapi', name: 'FreeLLM API', baseURL: 'http://127.0.0.1:31415/v1',
    keyRef: 'freellmapi.api_key', docs: 'https://github.com/tashfeenahmed/freellmapi',
    note: 'Roteador local gratuito (FreeLLMAPI). O app precisa estar aberto no computador.'
  },
  {
    id: 'openrouter', name: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1',
    keyRef: 'openrouter.api_key', docs: 'https://openrouter.ai/keys', freeOnly: true,
    headers: { 'HTTP-Referer': 'http://localhost', 'X-Title': 'Casa GPT' },
    note: 'Centenas de modelos. Ative “somente gratuitos” para listar só os modelos :free.'
  },
  {
    id: 'groq', name: 'Groq', baseURL: 'https://api.groq.com/openai/v1',
    keyRef: 'groq.api_key', docs: 'https://console.groq.com/keys',
    note: 'Inferência muito rápida em modelos abertos.'
  },
  {
    id: 'google', name: 'Google AI Studio (Gemini)', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyRef: 'google_ai_studio.api_key', docs: 'https://aistudio.google.com/apikey',
    note: 'Modelos Gemini e Gemma pela camada compatível com OpenAI.'
  },
  {
    id: 'freemodel', name: 'FreeModel', baseURL: 'https://api.freemodel.dev/v1',
    keyRef: 'freemodel.api_key', docs: ''
  },
  {
    id: 'ollama', name: 'Ollama (local)', baseURL: 'http://127.0.0.1:11434/v1',
    keyRef: '', docs: 'https://ollama.com', noKey: true,
    note: 'Modelos rodando no seu computador, sem internet.'
  },
  { id: 'openai', name: 'OpenAI', baseURL: 'https://api.openai.com/v1', keyRef: 'openai.api_key', docs: 'https://platform.openai.com/api-keys' },
  { id: 'anthropic', name: 'Anthropic (Claude)', baseURL: 'https://api.anthropic.com/v1', keyRef: 'anthropic.api_key', docs: 'https://console.anthropic.com/settings/keys' },
  { id: 'deepseek', name: 'DeepSeek', baseURL: 'https://api.deepseek.com/v1', keyRef: 'deepseek.api_key', docs: 'https://platform.deepseek.com/api_keys' },
  { id: 'mistral', name: 'Mistral', baseURL: 'https://api.mistral.ai/v1', keyRef: 'mistral.api_key', docs: 'https://console.mistral.ai/api-keys' },
  { id: 'cerebras', name: 'Cerebras', baseURL: 'https://api.cerebras.ai/v1', keyRef: 'cerebras.api_key', docs: 'https://cloud.cerebras.ai' },
  { id: 'together', name: 'Together AI', baseURL: 'https://api.together.xyz/v1', keyRef: 'together.api_key', docs: 'https://api.together.ai/settings/api-keys' },
  { id: 'xai', name: 'xAI (Grok)', baseURL: 'https://api.x.ai/v1', keyRef: 'xai.api_key', docs: 'https://console.x.ai' }
];

const DEFAULT_SYSTEM_PROMPT = 'Você é o Casa GPT, um assistente útil, claro e cuidadoso. Responda no idioma usado pelo usuário, salvo pedido em contrário. Use Markdown quando ajudar a leitura (listas, tabelas, blocos de código, fórmulas em LaTeX). Analise os arquivos anexados quando houver. Não afirme ter acessado a internet ou sistemas externos se isso não ocorreu.';

function presetToProvider(preset, enabled) {
  return {
    id: preset.id,
    name: preset.name,
    baseURL: preset.baseURL,
    apiKey: '',
    keyRef: preset.keyRef || '',
    enabled,
    ...(preset.type ? { type: preset.type } : {}),
    freeOnly: Boolean(preset.freeOnly),
    modelFilter: '',
    extraModels: '',
    headers: preset.headers || {}
  };
}

function defaultSettings() {
  return {
    apisFile: path.join(ROOT, 'apis.json'),
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    temperature: 0.7,
    maxTokens: 0,
    historyLimit: 40,
    defaultModel: '',
    favorites: [],
    allowedOrigins: [],
    remoteAccess: false,
    agentCommands: true,
    agentNetwork: true,
    modelPrices: {},
    ttsProviderId: '',
    ttsModel: '',
    ttsVoice: 'nova',
    imageProviderId: '',
    imageModel: '',
    chatgptAdded: true,
    providers: []
  };
}

let cache = null;

export function readApisFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function lookup(obj, ref) {
  if (!obj || !ref) return '';
  const value = ref.split('.').reduce((acc, key) => (acc && typeof acc === 'object' ? acc[key] : undefined), obj);
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveKey(provider, settings = getSettings()) {
  if (provider.apiKey) return provider.apiKey.trim();
  if (provider.keyRef) return lookup(readApisFile(settings.apisFile), provider.keyRef);
  return '';
}

export function getSettings() {
  if (cache) return cache;
  const stored = readJSON(SETTINGS_FILE, null);
  if (stored) {
    cache = { ...defaultSettings(), ...stored };
    // v3.3: adiciona o ChatGPT (login da conta) uma única vez em instalações existentes.
    if (!stored.chatgptAdded) {
      if (!cache.providers.some(p => p.id === 'chatgpt')) cache.providers.unshift(presetToProvider(PROVIDER_PRESETS[0], true));
      cache.chatgptAdded = true;
      writeJSON(SETTINGS_FILE, cache);
    }
  } else {
    // Primeira execução: habilita automaticamente os provedores cujas chaves existem em apis.json.
    const base = defaultSettings();
    const apis = readApisFile(base.apisFile);
    base.providers = PROVIDER_PRESETS.map(preset => {
      const hasKey = preset.noKey ? true : Boolean(lookup(apis, preset.keyRef));
      return presetToProvider(preset, hasKey);
    });
    cache = base;
    writeJSON(SETTINGS_FILE, cache);
  }
  return cache;
}

export function saveSettings(next) {
  const current = getSettings();
  const merged = { ...current, ...next };
  if (Array.isArray(next.providers)) {
    merged.providers = next.providers.map(p => {
      const previous = current.providers.find(item => item.id === p.id) || {};
      const apiKey = p.apiKey === undefined || p.apiKey === '__keep__' ? previous.apiKey || '' : String(p.apiKey || '');
      return {
        id: String(p.id || '').trim(),
        name: String(p.name || p.id || '').trim(),
        baseURL: String(p.baseURL || '').trim().replace(/\/+$/, ''),
        apiKey,
        keyRef: String(p.keyRef || '').trim(),
        enabled: Boolean(p.enabled),
        ...((p.type || previous.type) ? { type: String(p.type || previous.type) } : {}),
        freeOnly: Boolean(p.freeOnly),
        modelFilter: String(p.modelFilter || ''),
        extraModels: String(p.extraModels || ''),
        headers: p.headers && typeof p.headers === 'object' ? p.headers : (previous.headers || {})
      };
    }).filter(p => p.id && p.baseURL);
  }
  merged.temperature = Math.min(2, Math.max(0, Number(merged.temperature ?? 0.7)));
  merged.maxTokens = Math.max(0, Math.floor(Number(merged.maxTokens || 0)));
  merged.historyLimit = Math.min(200, Math.max(2, Math.floor(Number(merged.historyLimit || 40))));
  cache = merged;
  writeJSON(SETTINGS_FILE, cache);
  return cache;
}

function mask(key) {
  if (!key) return '';
  return key.length <= 10 ? '••••' : `${key.slice(0, 6)}…${key.slice(-4)}`;
}

// Versão segura para o navegador: nunca envia chaves completas.
export function publicSettings() {
  const settings = getSettings();
  const apis = readApisFile(settings.apisFile);
  return {
    ...settings,
    apisFileFound: Boolean(apis),
    apisFileKeys: apis ? listKeyRefs(apis) : [],
    providers: settings.providers.map(p => {
      const key = resolveKey(p, settings);
      return {
        ...p,
        apiKey: p.apiKey ? '__keep__' : '',
        hasOwnKey: Boolean(p.apiKey),
        keySource: p.apiKey ? 'manual' : (key ? 'apis.json' : ''),
        keyPreview: mask(key)
      };
    }),
    presets: PROVIDER_PRESETS
  };
}

function listKeyRefs(obj, prefix = '') {
  const out = [];
  for (const [key, value] of Object.entries(obj || {})) {
    const ref = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.push(ref);
    else if (value && typeof value === 'object' && !Array.isArray(value)) out.push(...listKeyRefs(value, ref));
  }
  return out;
}
