// Tarefas agendadas: rodam um pedido sozinhas (diário, semanal ou a cada N minutos) e guardam o resultado
// numa conversa nova com a etiqueta "agendada". Só conversa normal: sem Modo Agente e sem conectores,
// porque ninguém está presente para aprovar o que seria alterado.
import crypto from 'node:crypto';
import { db } from './db.js';
import { newId, getChat, saveChat } from './storage.js';

export const INTERNAL_SECRET = crypto.randomBytes(24).toString('hex');
const MAX_PER_USER = 20;
const MIN_INTERVAL = 15;
const CHECK_EVERY_MS = 30_000;

const clean = (value, max) => String(value ?? '').trim().slice(0, max);

export function computeNext(task, from = Date.now()) {
  const [h, m] = String(task.time || '08:00').split(':').map(Number);
  const base = new Date(from);
  if (task.kind === 'interval') return from + Math.max(MIN_INTERVAL, Number(task.everyMinutes) || 60) * 60000;
  for (let add = 0; add < 8; add += 1) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + add, h || 0, m || 0, 0, 0);
    if (d.getTime() <= from) continue;
    if (task.kind === 'weekly' && !(task.days || []).includes(d.getDay())) continue;
    return d.getTime();
  }
  return from + 86400000;
}

export function normalize(input, existing = {}) {
  const kind = ['daily', 'weekly', 'interval'].includes(input.kind) ? input.kind : (existing.kind || 'daily');
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.time)) ? input.time : (existing.time || '08:00');
  const days = (Array.isArray(input.days) ? input.days : existing.days || []).map(Number).filter(d => d >= 0 && d <= 6);
  if (kind === 'weekly' && !days.length) throw Object.assign(new Error('Escolha pelo menos um dia da semana.'), { status: 400 });
  const task = {
    name: clean(input.name ?? existing.name, 80), prompt: clean(input.prompt ?? existing.prompt, 8000),
    model: clean(input.model ?? existing.model, 200), kind, time, days: [...new Set(days)].sort(),
    everyMinutes: Math.max(MIN_INTERVAL, Math.min(Number(input.everyMinutes ?? existing.everyMinutes) || 60, 60 * 24 * 30)),
    web: Boolean(input.web ?? existing.web), research: Boolean(input.research ?? existing.research),
    enabled: input.enabled === undefined ? existing.enabled !== false : Boolean(input.enabled)
  };
  if (!task.name) throw Object.assign(new Error('Dê um nome à tarefa.'), { status: 400 });
  if (!task.prompt) throw Object.assign(new Error('Escreva o pedido que a tarefa deve executar.'), { status: 400 });
  if (!/^[^:]+::.+/.test(task.model)) throw Object.assign(new Error('Escolha o modelo da tarefa.'), { status: 400 });
  return task;
}

const read = row => ({ id: row.id, owner: row.owner, ...JSON.parse(row.doc) });
const write = task => { const { id, owner, ...doc } = task; db.prepare('INSERT INTO schedules(id, owner, doc) VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc').run(id, owner, JSON.stringify(doc)); return task; };

export const listSchedules = owner => db.prepare('SELECT * FROM schedules WHERE owner = ?').all(owner).map(read).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
export const getSchedule = (owner, id) => { const row = db.prepare('SELECT * FROM schedules WHERE id = ? AND owner = ?').get(id, owner); return row ? read(row) : null; };

export function createSchedule(owner, input) {
  if (listSchedules(owner).length >= MAX_PER_USER) throw Object.assign(new Error(`Limite de ${MAX_PER_USER} tarefas agendadas.`), { status: 400 });
  const task = { id: newId('s'), owner, ...normalize(input), createdAt: Date.now() };
  task.nextRunAt = task.enabled ? computeNext(task) : null;
  return write(task);
}

export function updateSchedule(owner, id, input) {
  const current = getSchedule(owner, id);
  if (!current) return null;
  const task = { ...current, ...normalize(input, current) };
  task.nextRunAt = task.enabled ? computeNext(task) : null;
  return write(task);
}

export function deleteSchedule(owner, id) { return db.prepare('DELETE FROM schedules WHERE id = ? AND owner = ?').run(id, owner).changes > 0; }

/** Executa a tarefa pela própria API (mesmo caminho de uma mensagem digitada) e guarda o resultado. */
export async function runSchedule(task, port, { manual = false } = {}) {
  const stamp = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const headers = { 'x-casa-internal': INTERNAL_SECRET, 'x-casa-user': task.owner };
  let chatId = '';
  try {
    const created = await fetch(`http://127.0.0.1:${port}/api/chats`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: `⏰ ${task.name} — ${stamp}` }) });
    chatId = (await created.json()).chat?.id;
    if (!chatId) throw new Error('Não consegui criar a conversa.');
    const chat = getChat(chatId);
    chat.tags = ['agendada'];
    saveChat(chat);
    const form = new FormData();
    form.append('text', task.prompt); form.append('model', task.model); form.append('mode', 'chat');
    if (task.web) form.append('web', '1');
    if (task.research) form.append('research', '1');
    const response = await fetch(`http://127.0.0.1:${port}/api/chats/${chatId}/messages`, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(30 * 60000) });
    const body = await response.text();
    const done = body.split('\n\n').map(b => b.replace(/^data: /, '')).filter(b => b.startsWith('{')).map(b => { try { return JSON.parse(b); } catch { return null; } }).find(e => e?.type === 'done');
    const error = !response.ok ? `HTTP ${response.status}` : done?.message?.error || (done ? '' : 'A resposta não terminou.');
    return { ok: !error, error, chatId };
  } catch (error) {
    return { ok: false, error: error.message, chatId };
  } finally {
    const fresh = getSchedule(task.owner, task.id);
    if (fresh) { /* atualizado pelo chamador */ }
    void manual;
  }
}

let timer = null;
let running = false;
export function startScheduler(port) {
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const due = db.prepare('SELECT * FROM schedules').all().map(read).filter(t => t.enabled && t.nextRunAt && t.nextRunAt <= now);
      for (const task of due) {
        const result = await runSchedule(task, port);
        const fresh = getSchedule(task.owner, task.id);
        if (!fresh) continue;
        write({ ...fresh, lastRunAt: Date.now(), lastStatus: result.ok ? 'ok' : result.error, lastChatId: result.chatId, nextRunAt: fresh.enabled ? computeNext(fresh) : null });
      }
    } catch (error) { console.error('Agendador:', error.message); } finally { running = false; }
  };
  clearInterval(timer);
  timer = setInterval(tick, CHECK_EVERY_MS);
  timer.unref?.();
  return tick;
}

/** "Rodar agora": executa já e atualiza o estado, sem mexer na próxima execução agendada. */
export async function runNow(owner, id, port) {
  const task = getSchedule(owner, id);
  if (!task) return null;
  const result = await runSchedule(task, port, { manual: true });
  const fresh = getSchedule(owner, id);
  if (fresh) write({ ...fresh, lastRunAt: Date.now(), lastStatus: result.ok ? 'ok' : result.error, lastChatId: result.chatId });
  return result;
}
