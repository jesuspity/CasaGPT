// Ciclo do modo Agente para provedores compatíveis com OpenAI (Groq, Gemini,
// OpenRouter, FreeLLM API, Ollama…): o modelo pede ferramentas, o Casa GPT executa
// na pasta de trabalho e devolve o resultado, até o modelo responder sem pedir mais nada.
import { streamChatWithTools } from './providers.js';
import { openAITools, runTool } from './agentTools.js';

const MAX_STEPS = 60;
const MAX_TOOL_OUTPUT = 24_000;
const KEEP_FULL_RESULTS = 4; // resultados de ferramentas mais recentes enviados por inteiro
const OLD_RESULT_CHARS = 1_200;

/** Corta textos longos mantendo o começo e o fim (onde costumam estar o comando e o erro). */
function clip(text, max) {
  const value = String(text);
  if (value.length <= max) return value;
  const head = Math.floor(max * 0.3);
  return `${value.slice(0, head)}\n[… ${value.length - max} caracteres omitidos …]\n${value.slice(-(max - head))}`;
}

/**
 * Resultados antigos de ferramentas viram resumos curtos para economizar tokens a cada rodada.
 * budget (caracteres) limita também os recentes, quando o provedor recusa pedidos grandes.
 */
function compact(conversation, budget = null) {
  const toolIndexes = conversation.map((m, i) => (m.role === 'tool' ? i : -1)).filter(i => i >= 0);
  const old = new Set(toolIndexes.slice(0, -(budget ? 1 : KEEP_FULL_RESULTS)));
  const oldChars = budget ? Math.min(OLD_RESULT_CHARS, Math.floor(budget / 4)) : OLD_RESULT_CHARS;
  return conversation.map((m, i) => {
    if (m.role !== 'tool') return m;
    if (old.has(i) && m.content.length > oldChars) return { ...m, content: `${clip(m.content, oldChars)}\n[resultado antigo resumido; rode de novo ou leia o arquivo se precisar]` };
    if (budget && m.content.length > budget) return { ...m, content: `${clip(m.content, budget)}\n[resultado cortado para caber no limite do provedor; leia em partes menores se precisar]` };
    return m;
  });
}

/** O provedor recusou o pedido por ser grande demais (contexto ou limite de tokens por minuto). */
const isTooLarge = error => error.status === 413 || /request too large|too large for model|reduce the length|context length|maximum context|too many tokens|prompt is too long/i.test(error.message || '');

const sleep = (ms, signal) => new Promise(resolve => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

/** Chama o modelo; se o provedor pedir para esperar (limite por minuto), espera e tenta de novo. */
async function callWithRetry(params, onEvent) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await streamChatWithTools(params);
    } catch (error) {
      // O modelo gerou uma chamada de ferramenta malformada (acontece às vezes no Groq): tenta de novo.
      if (/could not be parsed|failed_generation|parsing failed|tool_use_failed|tool call validation failed|did not match schema/i.test(error.message) && attempt < 2 && !params.signal?.aborted) continue;
      const limited = [429, 502, 503, 529].includes(error.status) || /rate limit|too many requests|quota|resource.?exhausted|high demand|overloaded|unavailable|try again later/i.test(error.message);
      if (!limited || attempt >= 4 || params.signal?.aborted) throw error;
      const hinted = Number((error.message.match(/(?:try again in|retry after|retry in)\s*([\d.]+)\s*s/i) || [])[1]);
      const wait = Math.min(Math.max(Number.isFinite(hinted) ? hinted + 1 : 10 * (attempt + 1), 3), 60);
      onEvent({ type: 'status', status: `Provedor ocupado ou no limite de uso; tentando de novo em ${Math.round(wait)} s…` });
      await sleep(wait * 1000, params.signal);
      onEvent({ type: 'status', status: '' });
    }
  }
}

function parseArgs(raw) {
  if (!raw || !String(raw).trim()) return {};
  try { return JSON.parse(raw); } catch { /* tenta consertar JSON comum de modelos */ }
  try { return JSON.parse(String(raw).replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}

/** Resumo curto dos argumentos para a tela (sem o conteúdo inteiro dos arquivos). */
export function displayArgs(name, args = {}) {
  const out = {};
  for (const [key, value] of Object.entries(args || {})) {
    if (['content', 'markdown', 'new_text', 'old_text'].includes(key)) out[key] = `${String(value).length} caracteres`;
    else out[key] = typeof value === 'string' && value.length > 300 ? `${value.slice(0, 300)}…` : value;
  }
  return out;
}

/**
 * Executa o agente. onEvent recebe os eventos normais (text, reasoning, usage, model)
 * e também { type: 'tool', step } e { type: 'files' }.
 */
export async function runAgent({ provider, model, messages, ctx, signal, onEvent: emit, effort = '', toolset = { files: true, web: false }, maxSteps = MAX_STEPS }) {
  // Se o provedor recusar o esforço escolhido, as próximas etapas já vão no padrão do modelo.
  const onEvent = event => { if (event.type === 'effort') effort = ''; emit(event); };
  const conversation = [...messages];
  const tools = openAITools(toolset);
  const steps = [];
  let budget = null; // reduzido quando o provedor recusa pedidos grandes
  let wroteText = false;
  for (let round = 0; round < maxSteps; round += 1) {
    if (signal?.aborted) break;
    if (wroteText) onEvent({ type: 'text', delta: '\n\n' });
    let result;
    for (let shrink = 0; ; shrink += 1) {
      try {
        result = await callWithRetry({ provider, model, messages: compact(conversation, budget), tools, signal, onEvent, effort }, onEvent);
        break;
      } catch (error) {
        if (!isTooLarge(error) || shrink >= 3 || signal?.aborted) throw error;
        budget = Math.floor((budget || MAX_TOOL_OUTPUT) / 2);
        onEvent({ type: 'status', status: 'Conteúdo grande demais para o limite do provedor; resumindo e tentando de novo…' });
        await sleep(2000, signal);
        onEvent({ type: 'status', status: '' });
      }
    }
    if (result.text) wroteText = true;
    if (!result.toolCalls.length) return { steps, finished: true };

    conversation.push({
      role: 'assistant',
      content: result.text || null,
      tool_calls: result.toolCalls.map(c => ({
        id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments || '{}' },
        ...(c.extra_content ? { extra_content: c.extra_content } : {})
      }))
    });

    for (const call of result.toolCalls) {
      if (signal?.aborted) break;
      const args = parseArgs(call.arguments);
      const step = { id: call.id, name: call.name, args: displayArgs(call.name, args || {}), status: 'running', startedAt: Date.now() };
      onEvent({ type: 'tool', step });
      let output;
      try {
        if (!args) throw new Error('Argumentos inválidos (JSON malformado). Envie de novo com JSON válido.');
        const res = await runTool(call.name, args, { ...ctx, signal });
        output = res.output;
        Object.assign(step, { status: 'done', summary: res.summary, exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr, preview: res.command ? undefined : String(res.output).slice(0, 1500) });
        if (res.changed?.length) onEvent({ type: 'files' });
      } catch (error) {
        output = `ERRO: ${error.message}`;
        Object.assign(step, { status: 'error', summary: `${call.name}: ${error.message}`, error: error.message });
      }
      step.ms = Date.now() - step.startedAt;
      steps.push(step);
      onEvent({ type: 'tool', step });
      conversation.push({ role: 'tool', tool_call_id: call.id, content: clip(output, MAX_TOOL_OUTPUT) });
    }
  }
  if (!signal?.aborted) onEvent({ type: 'text', delta: `\n\n_(Parei após ${maxSteps} etapas. Peça para continuar se a tarefa não terminou.)_` });
  return { steps, finished: false };
}
