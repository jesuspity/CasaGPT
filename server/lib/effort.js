// Esforço de raciocínio ("reasoning effort") por modelo.
// ChatGPT: os níveis vêm do próprio Codex (exatos por modelo).
// OpenRouter: modelos que anunciam o parâmetro "reasoning".
// Demais provedores compatíveis com OpenAI: pelo nome do modelo; se o provedor recusar
// o nível escolhido, a resposta é refeita no padrão do modelo (ver providers.js).

export const EFFORT_VALUES = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/** Só aceita valores conhecidos (o valor vai para a linha de comando do Codex e para as APIs). */
export const normalizeEffort = value => (EFFORT_VALUES.includes(String(value || '')) ? String(value) : '');

const THREE = ['low', 'medium', 'high'];

export const isOpenRouter = provider => provider?.id === 'openrouter' || /openrouter\.ai/i.test(provider?.baseURL || '');

/** Níveis aceitos por um modelo de API compatível com OpenAI; null = modelo sem ajuste de esforço. */
export function effortLevels(provider, id, raw = {}) {
  const params = Array.isArray(raw?.supported_parameters) ? raw.supported_parameters : null;
  if (isOpenRouter(provider)) {
    if (!params) return guess(id);
    return params.includes('reasoning') || params.includes('reasoning_effort') ? { levels: THREE } : null;
  }
  return guess(id);
}

function guess(id) {
  const m = String(id || '').toLowerCase();
  if (/(embed|tts|audio|image|live|vision-only)/.test(m)) return null;
  if (/gpt-oss/.test(m)) return { levels: THREE };
  if (/gemini-(2\.5|[3-9])|gemini-(pro|flash|flash-lite)-latest/.test(m)) return { levels: ['minimal', ...THREE] };
  if (/(qwen3|deepseek-r|reason|think|magistral|nemotron|glm-[4-9]|(^|[/-])o[1-9](-mini|-pro)?($|[-:])|gpt-[5-9]|grok-[3-9]|claude-(opus|sonnet|haiku)-[4-9]|kimi-k2)/.test(m)) {
    return { levels: ['none', ...THREE] };
  }
  return null;
}

/** Coloca o esforço no corpo do pedido, no formato de cada provedor. */
export function applyEffort(provider, body, effort) {
  if (!effort) return body;
  if (isOpenRouter(provider)) body.reasoning = effort === 'none' ? { enabled: false } : { effort };
  else body.reasoning_effort = effort;
  return body;
}

/** O provedor recusou o esforço (modelo sem raciocínio ou nível não aceito por ele). */
export const isEffortError = (status, text) => status === 400 && /(reasoning|thinking|effort)/i.test(String(text || ''));
