// Geração de imagens por um provedor compatível com a API da OpenAI (POST /images/generations).
// Escolha o provedor e o modelo em Configurações → Geral. Precisa de chave de API do provedor.
import { getSettings, resolveKey } from './settings.js';
import { fetchPublic } from './web.js';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const SIZES = new Set(['1024x1024', '1536x1024', '1024x1536', '1792x1024', '1024x1792', '512x512', 'auto']);

export function imageConfig() {
  const settings = getSettings();
  const provider = settings.providers.find(p => p.id === settings.imageProviderId);
  const model = String(settings.imageModel || '').trim();
  if (!provider || !model) return { ready: false, reason: 'Escolha um provedor e um modelo de imagem em Configurações → Geral → Geração de imagens.' };
  if (provider.type === 'chatgpt') return { ready: false, reason: 'O ChatGPT pela conta não gera imagens aqui; escolha um provedor com chave de API (OpenAI, Together, Google…).' };
  const key = resolveKey(provider, settings);
  if (!key && !provider.noKey) return { ready: false, reason: `O provedor ${provider.name} não tem chave de API configurada.` };
  return { ready: true, provider, model, key, settings };
}

/** Pede a imagem e devolve { buffer, mime }. */
export async function generateImage(prompt, { size = '1024x1024', signal } = {}) {
  const config = imageConfig();
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });
  const text = String(prompt || '').trim();
  if (!text) throw new Error('Descreva a imagem que você quer.');
  const body = { model: config.model, prompt: text.slice(0, 4000), n: 1, size: SIZES.has(size) ? size : '1024x1024' };
  const headers = { 'Content-Type': 'application/json', ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}), ...(config.provider.headers || {}) };
  const response = await fetch(`${config.provider.baseURL}/images/generations`, { method: 'POST', headers, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(180000)]) : AbortSignal.timeout(180000) });
  const raw = await response.text();
  let json = null;
  try { json = JSON.parse(raw); } catch { /* não era JSON */ }
  if (!response.ok) throw new Error(`${config.provider.name}: ${json?.error?.message || json?.error || json?.message || `HTTP ${response.status}`}`.slice(0, 300));
  const item = json?.data?.[0];
  if (item?.b64_json) return { buffer: Buffer.from(item.b64_json, 'base64'), mime: 'image/png' };
  if (item?.url) {
    const { response: image } = await fetchPublic(item.url, { signal });
    if (!image.ok) throw new Error(`Não consegui baixar a imagem gerada (HTTP ${image.status}).`);
    const buffer = Buffer.from(await image.arrayBuffer());
    if (buffer.length > MAX_IMAGE_BYTES) throw new Error('A imagem gerada é grande demais.');
    return { buffer, mime: image.headers.get('content-type') || 'image/png' };
  }
  throw new Error(`${config.provider.name} não devolveu uma imagem.`);
}
