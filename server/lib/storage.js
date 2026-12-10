import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..', '..');
export const DATA_DIR = process.env.CASA_DATA_DIR || path.join(ROOT, 'data');
export const CHATS_DIR = path.join(DATA_DIR, 'chats');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

for (const dir of [DATA_DIR, CHATS_DIR, UPLOADS_DIR]) fs.mkdirSync(dir, { recursive: true });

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

const safeId = id => /^[a-z0-9_-]{4,64}$/i.test(String(id || ''));
const chatFile = id => path.join(CHATS_DIR, `${id}.json`);

export function listChats(user) {
  return fs.readdirSync(CHATS_DIR)
    .filter(name => name.endsWith('.json'))
    .map(name => readJSON(path.join(CHATS_DIR, name), null))
    .filter(Boolean)
    .filter(chat => !user || (chat.owner ? chat.owner === user.username : user.admin))
    .map(chat => ({
      id: chat.id,
      title: chat.title,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      model: chat.model || '',
      pinned: Boolean(chat.pinned),
      messageCount: chat.messages?.length || 0
    }))
    .sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
}

export function getChat(id) {
  if (!safeId(id)) return null;
  return readJSON(chatFile(id), null);
}

export function saveChat(chat) {
  chat.updatedAt = Date.now();
  writeJSON(chatFile(chat.id), chat);
  return chat;
}

export function createChat(title = 'Nova conversa', owner = '') {
  const now = Date.now();
  return saveChat({ id: newId('c'), owner, title, createdAt: now, updatedAt: now, model: '', pinned: false, messages: [] });
}

export function deleteChat(id) {
  if (!safeId(id)) return false;
  fs.rmSync(chatFile(id), { force: true });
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
