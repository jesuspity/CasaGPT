// Painel de uso: soma os tokens guardados em cada resposta e estima o custo com os preços (por milhão de tokens)
// que o administrador informar. Respostas sem contagem do provedor entram como estimativa (≈ 4 caracteres por token).
import { db } from './db.js';
import { getSettings } from './settings.js';

const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function usageReport(user, { days = 30, all = false } = {}) {
  const span = Math.min(Math.max(Number(days) || 30, 1), 365);
  const since = Date.now() - span * 86400000;
  const everyone = Boolean(user.admin && all);
  const rows = everyone
    ? db.prepare('SELECT doc FROM chats WHERE updated_at >= ?').all(since - 86400000)
    : db.prepare('SELECT doc FROM chats WHERE owner = ? AND updated_at >= ?').all(user.username, since - 86400000);
  const prices = getSettings().modelPrices || {};
  const models = new Map();
  const perDay = new Map();
  const total = { messages: 0, input: 0, output: 0, estimated: 0, cost: 0 };

  const count = message => {
    if (message.role !== 'assistant' || !message.model || (message.createdAt || 0) < since) return;
    const key = `${message.providerID || ''}::${message.model}`;
    const u = message.usage || {};
    let input = num(u.prompt_tokens ?? u.input_tokens);
    let output = num(u.completion_tokens ?? u.output_tokens);
    const estimated = !(input || output);
    if (estimated) output = Math.ceil(String(message.text || '').length / 4);
    const entry = models.get(key) || { key, provider: message.providerName || message.providerID || '', model: message.model, messages: 0, input: 0, output: 0, estimated: 0 };
    entry.messages += 1; entry.input += input; entry.output += output; if (estimated) entry.estimated += 1;
    models.set(key, entry);
    const day = dayKey(message.createdAt);
    const slot = perDay.get(day) || { day, tokens: 0, messages: 0 };
    slot.tokens += input + output; slot.messages += 1;
    perDay.set(day, slot);
  };
  for (const { doc } of rows) {
    let chat; try { chat = JSON.parse(doc); } catch { continue; }
    for (const message of chat.messages || []) { count(message); for (const older of message.versions || []) count({ ...older, role: 'assistant' }); }
  }
  const list = [...models.values()].map(entry => {
    const price = prices[entry.key];
    const subscription = /^chatgpt/i.test(entry.key);
    const cost = price ? (entry.input * num(price.in) + entry.output * num(price.out)) / 1e6 : null;
    return { ...entry, price: price || null, subscription, cost };
  }).sort((a, b) => (b.input + b.output) - (a.input + a.output));
  for (const e of list) { total.messages += e.messages; total.input += e.input; total.output += e.output; total.estimated += e.estimated; total.cost += e.cost || 0; }
  const series = [];
  for (let i = span - 1; i >= 0; i -= 1) { const key = dayKey(Date.now() - i * 86400000); series.push(perDay.get(key) || { day: key, tokens: 0, messages: 0 }); }
  return { days: span, scope: everyone ? 'all' : 'mine', total, models: list, series };
}
