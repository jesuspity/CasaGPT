import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, writeChatRow, migrateFromJson, backupDatabase, ROOT, DATA_DIR } from './db.js';

export { ROOT, DATA_DIR };
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

for (const dir of [DATA_DIR, UPLOADS_DIR]) fs.mkdirSync(dir, { recursive: true });

export function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Escrita atômica: grava em arquivo temporário e renomeia, evitando JSON corrompido.
export function writeJSON(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

export function newId(prefix = '') {
  return `${prefix}${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

export const safeId = id => /^[a-z0-9_-]{4,64}$/i.test(String(id || ''));

migrateFromJson();
try { backupDatabase(); } catch (error) { console.warn(`Backup do banco não feito: ${error.message}`); }
setInterval(() => { try { backupDatabase(); } catch { /* ignora */ } }, 6 * 3600 * 1000).unref();

const parseTags = value => { try { const t = JSON.parse(value); return Array.isArray(t) ? t : []; } catch { return []; } };
const summary = row => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  model: row.model || '',
  pinned: Boolean(row.pinned),
  archived: Boolean(row.archived),
  projectId: row.project_id || '',
  tags: parseTags(row.tags),
  messageCount: row.message_count
});

const escapeLike = text => text.replace(/[\\%_]/g, c => `\\${c}`);
function snippetOf(text, term) {
  const index = text.toLocaleLowerCase('pt-BR').indexOf(term.toLocaleLowerCase('pt-BR'));
  if (index < 0) return '';
  const from = Math.max(0, index - 40);
  return `${from > 0 ? '…' : ''}${text.slice(from, index + term.length + 80).replace(/\s+/g, ' ').trim()}…`;
}

/**
 * Lista as conversas do usuário. Opções: archived (true = só arquivadas; padrão só as ativas),
 * projectId, tag, q (busca no título e no conteúdo, com trecho encontrado).
 */
export function listChats(user, { archived = false, projectId, tag, q } = {}) {
  const where = [];
  const params = {};
  if (user) {
    if (user.admin) { where.push("(owner = :owner OR owner = '')"); } else where.push('owner = :owner');
    params.owner = user.username;
  }
  where.push(archived === 'all' ? '1=1' : `archived = ${archived ? 1 : 0}`);
  if (projectId !== undefined && projectId !== null) { where.push('project_id = :project'); params.project = projectId; }
  if (q) { where.push("(title LIKE :q ESCAPE '\\' OR search_text LIKE :q ESCAPE '\\')"); params.q = `%${escapeLike(q)}%`; }
  const rows = db.prepare(`SELECT id, title, created_at, updated_at, model, pinned, archived, project_id, tags, message_count${q ? ', search_text' : ''}
    FROM chats WHERE ${where.join(' AND ')} ORDER BY pinned DESC, updated_at DESC`).all(params);
  let list = rows.map(row => ({ ...summary(row), ...(q ? { snippet: row.title.toLocaleLowerCase('pt-BR').includes(q.toLocaleLowerCase('pt-BR')) ? '' : snippetOf(row.search_text, q) } : {}) }));
  if (tag) list = list.filter(chat => chat.tags.includes(tag));
  return list;
}

/** Etiquetas em uso pelo usuário (com a quantidade de conversas). */
export function listTags(user) {
  const counts = new Map();
  for (const chat of listChats(user, { archived: 'all' })) for (const tag of chat.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function getChat(id) {
  if (!safeId(id)) return null;
  const row = db.prepare('SELECT doc FROM chats WHERE id = ?').get(id);
  if (!row) return null;
  try { return JSON.parse(row.doc); } catch { return null; }
}

/** Salva a conversa. touch:false mantém a data de atualização (fixar, arquivar, etiquetar não reordenam a lista). */
export function saveChat(chat, { touch = true } = {}) {
  if (touch) chat.updatedAt = Date.now();
  writeChatRow(chat);
  return chat;
}

export function createChat(title = 'Nova conversa', owner = '', extra = {}) {
  const now = Date.now();
  return saveChat({ id: newId('c'), owner, title, createdAt: now, updatedAt: now, model: '', pinned: false, messages: [], ...extra });
}

export function deleteChat(id) {
  if (!safeId(id)) return false;
  db.prepare('DELETE FROM chats WHERE id = ?').run(id);
  fs.rmSync(path.join(UPLOADS_DIR, id), { recursive: true, force: true });
  return true;
}

export function saveUpload(chatId, file) {
  const dir = path.join(UPLOADS_DIR, chatId);
  fs.mkdirSync(dir, { recursive: true });
  const id = newId('f');
  const ext = path.extname(file.originalname || '').slice(0, 12).replace(/[^.\w]/g, '');
  const stored = `${id}${ext}`;
  fs.writeFileSync(path.join(dir, stored), file.buffer);
  return stored;
}

export function uploadPath(chatId, stored) {
  if (!safeId(chatId) || !/^[\w.-]+$/.test(stored)) return null;
  return path.join(UPLOADS_DIR, chatId, stored);
}
