// Voz neural: síntese de fala por um provedor compatível com a API da OpenAI (POST /audio/speech).
// Escolha provedor, modelo e voz em Configurações → Geral. Precisa de chave de API do provedor.
import { getSettings, resolveKey } from './settings.js';

export const MAX_TTS_CHARS = 3500;

export function ttsConfig() {
  const settings = getSettings();
  const provider = settings.providers.find(p => p.id === settings.ttsProviderId);
  const model = String(settings.ttsModel || '').trim();
  if (!provider || !model) return { ready: false, reason: 'Escolha um provedor e um modelo de voz em Configurações → Geral → Voz neural.' };
  if (provider.type === 'chatgpt') return { ready: false, reason: 'O ChatGPT pela conta não gera voz aqui; escolha um provedor com chave de API (OpenAI, Groq…).' };
  const key = resolveKey(provider, settings);
  if (!key && !provider.noKey) return { ready: false, reason: `O provedor ${provider.name} não tem chave de API configurada.` };
  return { ready: true, provider, model, key, voice: String(settings.ttsVoice || 'nova').trim() || 'nova' };
}

export async function synthesize(text, { signal } = {}) {
  const config = ttsConfig();
  if (!config.ready) throw Object.assign(new Error(config.reason), { status: 409 });
  const input = String(text || '').trim().slice(0, MAX_TTS_CHARS);
  if (!input) throw Object.assign(new Error('Nada para falar.'), { status: 400 });
  const body = { model: config.model, input, voice: config.voice, response_format: 'mp3' };
  // O gpt-4o-mini-tts aceita instruções de tom: deixa a fala natural e em português do Brasil.
  if (/gpt-4o.*tts/i.test(config.model)) body.instructions = 'Fale em português do Brasil, com voz natural, calorosa e ritmo de conversa, sem soar como leitura de robô.';
  const headers = { 'Content-Type': 'application/json', ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}), ...(config.provider.headers || {}) };
  const timeout = AbortSignal.timeout(60000);
  const response = await fetch(`${config.provider.baseURL}/audio/speech`, { method: 'POST', headers, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) {
    let reason = `HTTP ${response.status}`;
    try { const j = JSON.parse(await response.text()); reason = j?.error?.message || j?.error || j?.message || reason; } catch { /* sem detalhe */ }
    throw Object.assign(new Error(`${config.provider.name}: ${reason}`.slice(0, 300)), { status: 502 });
  }
  return { buffer: Buffer.from(await response.arrayBuffer()), mime: response.headers.get('content-type') || 'audio/mpeg' };
}
