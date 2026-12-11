// Banco de dados SQLite (embutido no Node, sem instalar nada): conversas, projetos e memória.
// Na primeira vez, importa as conversas antigas (um .json por conversa) e guarda a pasta original como backup.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA_DIR = process.env.CASA_DATA_DIR || path.join(ROOT, 'data');
export const DB_FILE = process.env.CASA_DB_FILE || path.join(DATA_DIR, 'casagpt.db');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const OLD_CHATS_DIR = path.join(DATA_DIR, 'chats');
const OLD_BACKUP_DIR = path.join(DATA_DIR, 'chats-v3.7-backup');

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'chat',
  pinned INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  project_id TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  message_count INTEGER NOT NULL DEFAULT 0,
  search_text TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chats_owner ON chats(owner, updated_at DESC);
CREATE INDEX IF NOT EXISTS chats_project ON chats(project_id);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  files TEXT NOT NULL DEFAULT '[]',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner);
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  text TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS memories_owner ON memories(owner);
CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS skills_owner_name ON skills(owner, name);
CREATE TABLE IF NOT EXISTS assistants (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  skill_ids TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS assistants_owner ON assistants(owner);
CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  doc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_prefs (
  owner TEXT PRIMARY KEY,
  about TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT '',
  memory_enabled INTEGER NOT NULL DEFAULT 1
);
`);

export const getMeta = key => db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value;
export const setMeta = (key, value) => db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));

/** Colunas derivadas do documento da conversa. */
export function chatColumns(chat) {
  const text = (chat.messages || []).map(m => m.text || '').join('\n');
  return {
    id: chat.id,
    owner: chat.owner || '',
    title: chat.title || '',
    created_at: chat.createdAt || Date.now(),
    updated_at: chat.updatedAt || Date.now(),
    model: chat.model || '',
    mode: chat.mode || 'chat',
    pinned: chat.pinned ? 1 : 0,
    archived: chat.archived ? 1 : 0,
    project_id: chat.projectId || '',
    tags: JSON.stringify(Array.isArray(chat.tags) ? chat.tags : []),
    message_count: chat.messages?.length || 0,
    search_text: text.slice(0, 200_000),
    doc: JSON.stringify(chat)
  };
}

const upsertChat = db.prepare(`INSERT INTO chats (id, owner, title, created_at, updated_at, model, mode, pinned, archived, project_id, tags, message_count, search_text, doc)
  VALUES (:id, :owner, :title, :created_at, :updated_at, :model, :mode, :pinned, :archived, :project_id, :tags, :message_count, :search_text, :doc)
  ON CONFLICT(id) DO UPDATE SET owner=excluded.owner, title=excluded.title, created_at=excluded.created_at, updated_at=excluded.updated_at, model=excluded.model, mode=excluded.mode,
    pinned=excluded.pinned, archived=excluded.archived, project_id=excluded.project_id, tags=excluded.tags, message_count=excluded.message_count, search_text=excluded.search_text, doc=excluded.doc`);
export const writeChatRow = chat => upsertChat.run(chatColumns(chat));

/** Importa as conversas .json da versão anterior (uma única vez) e guarda a pasta antiga como backup. */
export function migrateFromJson() {
  if (getMeta('json_migrated')) return { migrated: 0, skipped: true };
  if (!fs.existsSync(OLD_CHATS_DIR)) { setMeta('json_migrated', new Date().toISOString()); return { migrated: 0 }; }
  const files = fs.readdirSync(OLD_CHATS_DIR).filter(name => name.endsWith('.json'));
  let count = 0;
  const bad = [];
  db.exec('BEGIN');
  try {
    for (const name of files) {
      try {
        const chat = JSON.parse(fs.readFileSync(path.join(OLD_CHATS_DIR, name), 'utf8'));
        if (!chat?.id || !Array.isArray(chat.messages)) throw new Error('formato inesperado');
        writeChatRow(chat);
        count += 1;
      } catch (error) {
        bad.push(`${name}: ${error.message}`);
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (bad.length) console.warn(`Conversas antigas não importadas (${bad.length}): ${bad.join('; ')}`);
  setMeta('json_migrated', new Date().toISOString());
  // Só guarda a pasta antiga como backup se tudo foi importado; senão ela continua onde estava.
  if (!bad.length) {
    try { fs.renameSync(OLD_CHATS_DIR, OLD_BACKUP_DIR); } catch (error) { console.warn(`Não foi possível renomear a pasta antiga: ${error.message}`); }
  }
  console.log(`Conversas importadas para o banco de dados: ${count}${bad.length ? ` (${bad.length} com problema; os arquivos originais continuam em ${OLD_CHATS_DIR})` : `. Os arquivos antigos ficaram guardados em ${OLD_BACKUP_DIR}`}`);
  return { migrated: count, failed: bad.length };
}

/** Cópia diária do banco (guarda as 7 mais recentes). */
export function backupDatabase() {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const target = path.join(BACKUPS_DIR, `casagpt-${day}.db`);
  if (!fs.existsSync(target)) {
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  }
  const old = fs.readdirSync(BACKUPS_DIR).filter(n => /^casagpt-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().reverse().slice(7);
  for (const name of old) fs.rmSync(path.join(BACKUPS_DIR, name), { force: true });
  return target;
}
