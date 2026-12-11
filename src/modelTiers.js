// Nível de inteligência estimado pelo nome do modelo (heurística; os provedores não informam isso).
export const TIERS = [
  { id: 'top', label: 'Máxima', hint: 'Os mais capazes (raciocínio profundo, tarefas difíceis). Mais lentos e caros.' },
  { id: 'balanced', label: 'Equilibrada', hint: 'Bons para o dia a dia.' },
  { id: 'fast', label: 'Rápida', hint: 'Leves e rápidos, para tarefas simples.' }
];

const FAST = /(\bmini\b|-mini|nano|haiku|flash-lite|\bflash\b|lite\b|instant|\bsmall\b|\b(0?\.?[1-9]|1[0-4])b\b|[-:_](0?\.?[1-9]|1[0-4])b\b|tiny|gemma|\bluna\b|phi-?[34]|distill)/i;
const TOP = /(opus|\bo[134]\b|o[134]-pro|gpt-?[56][\w.-]*-(sol|pro|max)|\bsol\b|gemini[\w.-]*-pro|ultra|deepseek-?(r1|reasoner)|grok-?[45]|405b|235b|480b|\b1t\b|kimi-?k2|large|pro\b|reasoning|thinking|120b|\bastra\b)/i;

export function tierOf(model) {
  const text = `${model.id} ${model.name}`.toLowerCase();
  if (FAST.test(text) && !/pro\b/.test(text)) return 'fast';
  if (TOP.test(text)) return 'top';
  if ((model.effort?.levels || []).some(e => /xhigh|max|ultra/.test(e))) return 'top';
  return 'balanced';
}
