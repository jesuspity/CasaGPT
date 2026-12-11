// Saúde dos modelos: guarda o que funcionou ou falhou na última vez (automático ao conversar e pelo botão "Testar").
// Falhas permanentes (modelo removido, saldo zerado, só funciona por outra API…) escondem o modelo do seletor por 24 horas;
// limites de uso e lentidão só ganham um selo de aviso.
import path from 'node:path';
import { DATA_DIR } from './db.js';
import { readJSON, writeJSON } from './storage.js';
import { streamChat } from './providers.js';
import { getSettings } from './settings.js';

const FILE = path.join(DATA_DIR, 'model-health.json');
const TTL_MS = 24 * 3600 * 1000;

const BROKEN = /not found|removed upstream|no longer available|only supports interactions|only available through the interactions|insufficient balance|insufficient[_ ]quota|authentication|invalid.{0,20}(api )?key|expired|requires a non-empty 'tools'|is not supported for generatecontent|does not exist|deprecated|unknown model|model_not_found/i;
const LIMITED = /rate.?limit|quota|cooldown|exceeded|temporarily|too many requests|overloaded|upstream_error|timeout|timed out|aborted due to/i;

/** 'broken' (esconder), 'limited' (aviso) ou 'ok' a partir da mensagem de erro. */
export function classify(message) {
  const text = String(message || '');
  if (!text) return 'ok';
  if (BROKEN.test(text) && !/rate.?limit|exceeded your current quota/i.test(text)) return 'broken';
  if (LIMITED.test(text)) return 'limited';
  return 'limited';
}

const load = () => readJSON(FILE, {});
export function healthMap() {
  const now = Date.now();
  const data = load();
  return Object.fromEntries(Object.entries(data).filter(([, v]) => now - v.at < TTL_MS));
}
export function recordHealth(key, error) {
  const data = load();
  const status = error ? classify(error) : 'ok';
  data[key] = { status, reason: error ? String(error).replace(/\s+/g, ' ').slice(0, 200) : '', at: Date.now() };
  writeJSON(FILE, data);
  return data[key];
}
export function clearHealth(keys) { const data = load(); for (const k of keys) delete data[k]; writeJSON(FILE, data); }

// ---- Teste em lote (em segundo plano) ----
let job = null;
export const testJob = () => job && { ...job, results: undefined, running: job.running };

export function startTest(models, { concurrency = 4, timeoutMs = 30000 } = {}) {
  if (job?.running) return testJob();
  const settings = getSettings();
  const list = models.filter(m => m.providerID !== 'chatgpt');
  job = { running: true, total: list.length, done: 0, ok: 0, broken: 0, limited: 0, startedAt: Date.now() };
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const m = list[next++];
      const provider = settings.providers.find(p => p.id === m.providerID);
      let text = '';
      let error = '';
      try {
        let timer;
        await Promise.race([
          streamChat({ provider, model: m.id, messages: [{ role: 'user', content: 'Responda apenas: ok' }], signal: AbortSignal.timeout(timeoutMs), onEvent: e => { if (e.type === 'text') text += e.delta; } }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs + 2000); })
        ]).finally(() => clearTimeout(timer));
        if (!text.trim()) error = 'respondeu vazio';
      } catch (e) { error = e.message || 'erro'; }
      const rec = recordHealth(m.key, error);
      job[rec.status] += 1;
      job.done += 1;
    }
  };
  Promise.all(Array.from({ length: concurrency }, worker)).finally(() => { job.running = false; job.finishedAt = Date.now(); });
  return testJob();
}
