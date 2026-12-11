// Recuperação de falhas dos provedores: ajusta a conversa ao tamanho do modelo,
// tenta de novo em falhas passageiras e explica o erro em português.

const CHARS_PER_TOKEN = 3.2;
const IMAGE_TOKENS = 900;
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(Object.assign(new Error('Interrompido.'), { name: 'AbortError' })); }, { once: true });
});

function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(p => (p.type === 'text' ? p.text || '' : '')).join('\n');
  return '';
}
function imageCount(content) {
  return Array.isArray(content) ? content.filter(p => p.type === 'image_url').length : 0;
}

/** Estimativa simples de tokens (sem tokenizador): ~3,2 caracteres por token, imagens à parte. */
export function estimateTokens(messages) {
  let total = 0;
  for (const m of messages || []) {
    total += 4 + Math.ceil(contentText(m.content).length / CHARS_PER_TOKEN) + imageCount(m.content) * IMAGE_TOKENS;
    if (m.tool_calls) total += Math.ceil(JSON.stringify(m.tool_calls).length / CHARS_PER_TOKEN);
  }
  return total;
}

function cut(text, max) {
  const value = String(text || '');
  if (value.length <= max) return value;
  const head = Math.floor(max * 0.7);
  return `${value.slice(0, head)}\n\n[… trecho omitido para caber no limite do modelo …]\n\n${value.slice(value.length - (max - head))}`;
}
function cutContent(content, max, { dropImages = false } = {}) {
  if (typeof content === 'string') return cut(content, max);
  if (!Array.isArray(content)) return content;
  const parts = [];
  for (const part of content) {
    if (part.type === 'text') parts.push({ ...part, text: cut(part.text, max) });
    else if (!dropImages) parts.push(part);
  }
  return parts.length ? parts : '';
}

/**
 * Encolhe a conversa até caber em `budget` tokens. Ordem: corta mensagens antigas longas,
 * descarta as mais antigas, troca as instruções pela versão curta e, por fim, corta a última pergunta.
 * `liteSystem` é o texto curto usado no lugar das instruções completas.
 */
export function fitMessages(messages, budget, { liteSystem = '', force = 0 } = {}) {
  let system = messages[0]?.role === 'system' ? messages[0] : null;
  let rest = system ? messages.slice(1) : [...messages];
  const steps = [];
  const total = () => estimateTokens(system ? [system, ...rest] : rest);
  if (force <= 0 && total() <= budget) return { messages, steps };

  // 1) Mensagens antigas (todas menos a última) ficam com no máximo 1.500 caracteres.
  rest = rest.map((m, i) => (i < rest.length - 1 ? { ...m, content: cutContent(m.content, 1500, { dropImages: true }) } : m));
  steps.push('trechos antigos resumidos');
  // A última mensagem não pode ocupar mais que 60% do espaço (senão o histórico inteiro some por causa dela).
  const lastMsg = rest[rest.length - 1];
  const capChars = Math.floor(budget * 0.6 * CHARS_PER_TOKEN);
  if (lastMsg && contentText(lastMsg.content).length > capChars) {
    rest[rest.length - 1] = { ...lastMsg, content: cutContent(lastMsg.content, capChars) };
    steps.push('mensagem cortada');
  }
  // 2) Descarta as mais antigas (mantém sempre a última mensagem).
  while (total() > budget && rest.length > 1) {
    rest.shift();
    while (rest.length > 1 && rest[0].role !== 'user') rest.shift(); // começa sempre por uma pergunta
    if (!steps.includes('histórico encurtado')) steps.push('histórico encurtado');
  }
  // 3) Instruções curtas.
  if ((total() > budget || force >= 2) && system && liteSystem) {
    system = { role: 'system', content: liteSystem };
    steps.push('instruções reduzidas');
  }
  // 4) Instruções ainda grandes: corta o texto delas.
  if (total() > budget && system) {
    const others = estimateTokens(rest);
    const room = Math.max(600, Math.floor((budget - others) * 0.5 * CHARS_PER_TOKEN));
    if (contentText(system.content).length > room) { system = { role: 'system', content: cut(contentText(system.content), room) }; steps.push('instruções cortadas'); }
  }
  // 5) Corta a última mensagem para caber.
  if (total() > budget && rest.length) {
    const last = rest[rest.length - 1];
    const others = estimateTokens(system ? [system, ...rest.slice(0, -1)] : rest.slice(0, -1));
    const room = Math.max(400, Math.floor((budget - others - 50) * CHARS_PER_TOKEN));
    rest[rest.length - 1] = { ...last, content: cutContent(last.content, room) };
    if (!steps.includes('mensagem cortada')) steps.push('mensagem cortada');
  }
  return { messages: system ? [system, ...rest] : rest, steps };
}

/** Quanto do contexto do modelo pode ir para a pergunta (o resto fica para a resposta). */
export function promptBudget(context) {
  const ctx = Number(context) || 0;
  if (!ctx) return 0;
  const reserve = Math.min(4096, Math.max(512, Math.floor(ctx * 0.25)));
  return Math.max(800, ctx - reserve);
}

const CONTEXT_RE = /(reduce the length|context.?(length|window)|maximum context|too (large|long)|prompt is too long|request too large|too many tokens|token.?limit|exceeds? the (model|maximum)|input is too long|max_tokens|tokens? per minute|\bTPM\b|payload too large|\b413\b)/i;
const TRANSIENT_RE = /(rate.?limit|temporarily|try again|retry|overloaded|busy|capacity|unavailable|no worker|timeout|timed out|aborted|upstream_error|upstream error|\b5\d\d\b|bad gateway|service unavailable|econnreset|socket hang up|fetch failed|quota|resource.?exhausted|too many requests|\b429\b)/i;
const AUTH_RE = /(\b401\b|\b403\b|unauthori[sz]ed|forbidden|invalid.{0,20}(api )?key|api key|authentication|failed authentication|insufficient balance|billing|payment required|credits?)/i;

/** 'context' (pedido grande demais), 'transient' (passageiro), 'auth' (chave/saldo) ou 'other'. */
export function failureKind(message) {
  const text = String(message || '');
  if (CONTEXT_RE.test(text) && !/per day|daily/i.test(text)) return 'context';
  if (AUTH_RE.test(text) && !/rate.?limit|temporarily/i.test(text)) return 'auth';
  if (TRANSIENT_RE.test(text)) return 'transient';
  return 'other';
}

/** Explicação curta em português para mostrar abaixo do erro. */
export function errorHint(message) {
  const text = String(message || '');
  const kind = failureKind(text);
  if (/content safety|moderation/i.test(text) && /unavailable|temporar/i.test(text)) return 'O filtro de segurança do provedor está fora do ar agora. Não é problema da sua mensagem: tente de novo em instantes ou use outro modelo.';
  if (/no worker/i.test(text)) return 'Nenhum servidor voluntário está rodando esse modelo agora (AI Horde). Escolha outro modelo.';
  if (kind === 'context') return 'A conversa ficou grande demais para este modelo, mesmo depois de resumida. Comece uma conversa nova, anexe arquivos menores ou use um modelo com mais contexto (Gemini, GPT OSS, ChatGPT).';
  if (kind === 'auth') return /balance|credit|billing|payment/i.test(text)
    ? 'A conta deste provedor está sem saldo. Recarregue ou escolha outro modelo.'
    : 'A chave de API deste provedor (ou do provedor que ele usa por trás) foi recusada. Confira a chave nas Configurações ou no painel do serviço.';
  if (/rate.?limit|too many requests|429|quota|exhausted/i.test(text)) return 'O limite de uso grátis deste modelo acabou por enquanto. Tentei de novo sem sucesso: espere alguns minutos ou escolha outro modelo.';
  if (kind === 'transient') return 'O provedor falhou ou demorou demais agora. Tentei de novo sem sucesso: tente mais tarde ou escolha outro modelo.';
  return '';
}

/**
 * Roda `attempt(messages, n)` com recuperação:
 * - antes de enviar, ajusta a conversa ao contexto conhecido do modelo;
 * - erro de tamanho: encolhe a conversa e tenta de novo (até 2 vezes);
 * - erro passageiro: espera e tenta de novo (até 2 vezes);
 * Só tenta de novo se nada da resposta já tiver sido mostrado (`hasOutput()`).
 */
export async function withRecovery({ messages, context = 0, liteSystem = '', attempt, hasOutput, onStatus, signal, waits = [2500, 7000] }) {
  const budget = promptBudget(context);
  let current = budget ? fitMessages(messages, budget, { liteSystem }) : { messages, steps: [] };
  if (current.steps.length) onStatus?.(`Conversa ajustada ao tamanho do modelo (${current.steps.join(', ')}).`);
  const log = [];
  let shrink = 0;
  let transient = 0;
  for (;;) {
    const began = Date.now();
    try {
      const result = await attempt(current.messages, log.length);
      return { result, log, steps: current.steps };
    } catch (error) {
      if (signal?.aborted || hasOutput?.()) throw Object.assign(error, { recoveryLog: log });
      const message = error.message || String(error);
      const kind = failureKind(message);
      log.push({ kind, message: message.slice(0, 300) });
      if (kind === 'context' && shrink < 2) {
        shrink += 1;
        const used = estimateTokens(current.messages);
        const target = Math.max(700, Math.floor((budget || used) * (shrink === 1 ? 0.6 : 0.35)));
        current = fitMessages(current.messages, target, { liteSystem, force: shrink + 1 });
        onStatus?.('A conversa era grande demais para este modelo; resumindo e tentando de novo…');
        continue;
      }
      // Falha que já demorou muito (o provedor esgotou o próprio tempo): não faz o usuário esperar de novo.
      const slow = Date.now() - began > 40000;
      if (kind === 'transient' && transient < (slow ? 0 : waits.length)) {
        const retryAfter = Number(error.retryAfter) || 0;
        const wait = Math.min(15000, retryAfter ? retryAfter * 1000 : waits[transient]);
        transient += 1;
        onStatus?.(`O provedor está ocupado; tentando de novo em ${Math.round(wait / 1000)} s…`);
        await sleep(wait, signal);
        continue;
      }
      throw Object.assign(error, { recoveryLog: log });
    }
  }
}
