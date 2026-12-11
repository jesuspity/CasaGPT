// Projetos (instruções + arquivos de referência + conversas) e Memória (fatos sobre o usuário).
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { newId, uploadPath, UPLOADS_DIR, safeId } from './storage.js';
import { processUploads, readText } from './attachments.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const parse = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };

// ---------- Projetos ----------
const COLORS = new Set(['', 'violet', 'blue', 'green', 'amber', 'rose', 'teal']);
const projectOut = row => ({
  id: row.id,
  name: row.name,
  description: row.description,
  instructions: row.instructions,
  color: row.color,
  archived: Boolean(row.archived),
  files: parse(row.files, []).map(({ name, size, kind, stored, hasText, chars, ocr, note }) => ({ name, size, kind, stored, hasText, chars, ocr, note })),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export function listProjects(owner) {
  const rows = db.prepare('SELECT * FROM projects WHERE owner = ? AND archived = 0 ORDER BY updated_at DESC').all(owner);
  const counts = new Map(db.prepare("SELECT project_id, COUNT(*) AS n FROM chats WHERE owner = ? AND archived = 0 AND project_id != '' GROUP BY project_id").all(owner).map(r => [r.project_id, r.n]));
  return rows.map(row => ({ ...projectOut(row), chatCount: counts.get(row.id) || 0 }));
}

export function getProject(owner, id) {
  if (!safeId(id)) return null;
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND owner = ?').get(id, owner);
  return row ? projectOut(row) : null;
}

function clean(patch) {
  const out = {};
  if (patch.name !== undefined) {
    out.name = String(patch.name).trim().slice(0, 80);
    if (!out.name) throw fail('O projeto precisa de um nome.');
  }
  if (patch.description !== undefined) out.description = String(patch.description).trim().slice(0, 300);
  if (patch.instructions !== undefined) out.instructions = String(patch.instructions).slice(0, 20_000);
  if (patch.color !== undefined) out.color = COLORS.has(patch.color) ? patch.color : '';
  if (patch.archived !== undefined) out.archived = patch.archived ? 1 : 0;
  return out;
}

export function createProject(owner, patch) {
  const data = clean({ name: 'Novo projeto', ...patch });
  const now = Date.now();
  const id = newId('p');
  db.prepare('INSERT INTO projects (id, owner, name, description, instructions, color, files, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, owner, data.name, data.description || '', data.instructions || '', data.color || '', '[]', 0, now, now);
  return getProject(owner, id);
}

export function updateProject(owner, id, patch) {
  if (!getProject(owner, id)) throw fail('Projeto não encontrado.', 404);
  const data = clean(patch);
  const keys = Object.keys(data);
  if (keys.length) {
    db.prepare(`UPDATE projects SET ${keys.map(k => `${k} = :${k}`).join(', ')}, updated_at = :now WHERE id = :id AND owner = :owner`).run({ ...data, now: Date.now(), id, owner });
  }
  return getProject(owner, id);
}

export function deleteProject(owner, id) {
  if (!getProject(owner, id)) throw fail('Projeto não encontrado.', 404);
  // As conversas continuam existindo; só saem do projeto.
  db.prepare("UPDATE chats SET project_id = '', doc = json_set(doc, '$.projectId', '') WHERE project_id = ? AND owner = ?").run(id, owner);
  db.prepare('DELETE FROM projects WHERE id = ? AND owner = ?').run(id, owner);
  fs.rmSync(path.join(UPLOADS_DIR, id), { recursive: true, force: true });
  return true;
}

const MAX_PROJECT_FILES = 30;

export async function addProjectFiles(owner, id, files, { onStatus } = {}) {
  const project = getProject(owner, id);
  if (!project) throw fail('Projeto não encontrado.', 404);
  const current = parse(db.prepare('SELECT files FROM projects WHERE id = ?').get(id).files, []);
  if (current.length + files.length > MAX_PROJECT_FILES) throw fail(`Um projeto aceita até ${MAX_PROJECT_FILES} arquivos de referência.`);
  const added = await processUploads(id, files, { onStatus });
  // Relê depois do OCR (que pode demorar): outro envio pode ter acrescentado arquivos nesse meio-tempo.
  const latest = parse(db.prepare('SELECT files FROM projects WHERE id = ?').get(id)?.files, []);
  db.prepare('UPDATE projects SET files = ?, updated_at = ? WHERE id = ?').run(JSON.stringify([...latest, ...added].slice(0, MAX_PROJECT_FILES)), Date.now(), id);
  return getProject(owner, id);
}

export function removeProjectFile(owner, id, stored) {
  if (!getProject(owner, id)) throw fail('Projeto não encontrado.', 404);
  const current = parse(db.prepare('SELECT files FROM projects WHERE id = ?').get(id).files, []);
  const file = current.find(f => f.stored === stored);
  if (!file) throw fail('Arquivo não encontrado.', 404);
  const target = uploadPath(id, stored);
  if (target) { fs.rmSync(target, { force: true }); fs.rmSync(`${target}.txt`, { force: true }); }
  db.prepare('UPDATE projects SET files = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(current.filter(f => f.stored !== stored)), Date.now(), id);
  return getProject(owner, id);
}

// ---------- Memória e instruções personalizadas ----------
const MAX_MEMORIES = 100;

export function getPrefs(owner) {
  const row = db.prepare('SELECT * FROM user_prefs WHERE owner = ?').get(owner);
  return { about: row?.about || '', style: row?.style || '', memoryEnabled: row ? Boolean(row.memory_enabled) : true };
}

export function setPrefs(owner, patch) {
  const current = getPrefs(owner);
  const next = {
    about: patch.about !== undefined ? String(patch.about).slice(0, 3000) : current.about,
    style: patch.style !== undefined ? String(patch.style).slice(0, 3000) : current.style,
    memoryEnabled: patch.memoryEnabled !== undefined ? Boolean(patch.memoryEnabled) : current.memoryEnabled
  };
  db.prepare(`INSERT INTO user_prefs (owner, about, style, memory_enabled) VALUES (?, ?, ?, ?)
    ON CONFLICT(owner) DO UPDATE SET about = excluded.about, style = excluded.style, memory_enabled = excluded.memory_enabled`)
    .run(owner, next.about, next.style, next.memoryEnabled ? 1 : 0);
  return next;
}

const memoryOut = row => ({ id: row.id, text: row.text, enabled: Boolean(row.enabled), createdAt: row.created_at, updatedAt: row.updated_at });

export function listMemories(owner) {
  return db.prepare('SELECT * FROM memories WHERE owner = ? ORDER BY created_at DESC').all(owner).map(memoryOut);
}

export function addMemory(owner, text) {
  const value = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!value) throw fail('Escreva o que devo lembrar.');
  const existing = listMemories(owner);
  if (existing.some(m => m.text.toLocaleLowerCase('pt-BR') === value.toLocaleLowerCase('pt-BR'))) throw fail('Isso já está na memória.', 409);
  if (existing.length >= MAX_MEMORIES) throw fail(`A memória guarda até ${MAX_MEMORIES} itens. Apague alguns antes de adicionar.`);
  const now = Date.now();
  const id = newId('mem');
  db.prepare('INSERT INTO memories (id, owner, text, enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)').run(id, owner, value, now, now);
  return memoryOut(db.prepare('SELECT * FROM memories WHERE id = ?').get(id));
}

export function updateMemory(owner, id, patch) {
  const row = db.prepare('SELECT * FROM memories WHERE id = ? AND owner = ?').get(id, owner);
  if (!row) throw fail('Item não encontrado.', 404);
  const text = patch.text !== undefined ? String(patch.text).replace(/\s+/g, ' ').trim().slice(0, 500) : row.text;
  if (!text) throw fail('O texto não pode ficar vazio.');
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled;
  db.prepare('UPDATE memories SET text = ?, enabled = ?, updated_at = ? WHERE id = ?').run(text, enabled, Date.now(), id);
  return memoryOut(db.prepare('SELECT * FROM memories WHERE id = ?').get(id));
}

export function deleteMemory(owner, id) {
  const result = db.prepare('DELETE FROM memories WHERE id = ? AND owner = ?').run(id, owner);
  if (!result.changes) throw fail('Item não encontrado.', 404);
  return true;
}

// ---------- Contexto enviado ao modelo ----------
const PROJECT_CHAR_BUDGET = 40_000;

/** Texto do sistema com instruções pessoais, memória e o projeto da conversa (vazio se não houver nada). */
export function buildUserContext(owner, projectId = '') {
  const parts = [];
  const prefs = getPrefs(owner);
  const personal = [];
  if (prefs.about.trim()) personal.push(`Sobre o usuário:\n${prefs.about.trim()}`);
  if (prefs.style.trim()) personal.push(`Como o usuário quer que você responda:\n${prefs.style.trim()}`);
  if (prefs.memoryEnabled) {
    const facts = listMemories(owner).filter(m => m.enabled).reverse();
    if (facts.length) personal.push(`Memória (fatos que o usuário pediu para você lembrar):\n${facts.map(m => `- ${m.text}`).join('\n')}`);
  }
  if (personal.length) parts.push(`${personal.join('\n\n')}\n\nUse essas informações quando forem relevantes, sem citá-las sem necessidade e sem contrariar o que o usuário pedir na conversa.`);

  const project = projectId ? getProject(owner, projectId) : null;
  if (project) {
    const lines = [`PROJETO "${project.name}"${project.description ? ` — ${project.description}` : ''}. Esta conversa faz parte desse projeto.`];
    if (project.instructions.trim()) lines.push(`Instruções do projeto (siga-as em todas as respostas):\n${project.instructions.trim()}`);
    let budget = PROJECT_CHAR_BUDGET;
    const refs = [];
    const skipped = [];
    for (const file of project.files) {
      const text = file.hasText ? readText(project.id, file) : '';
      if (!text) { skipped.push(file.name); continue; }
      if (budget <= 0) { skipped.push(file.name); continue; }
      const slice = text.slice(0, budget);
      budget -= slice.length;
      refs.push(`<arquivo_do_projeto nome="${file.name}"${slice.length < text.length ? ' parcial="true"' : ''}>\n${slice}\n</arquivo_do_projeto>`);
    }
    if (refs.length) lines.push(`Arquivos de referência do projeto:\n${refs.join('\n')}`);
    if (skipped.length) lines.push(`Outros arquivos do projeto (sem texto disponível ou fora do limite): ${skipped.join(', ')}.`);
    parts.push(lines.join('\n\n'));
  }
  return parts.join('\n\n');
}
