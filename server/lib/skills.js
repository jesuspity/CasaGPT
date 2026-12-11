// Skills (instruções reutilizáveis no formato SKILL.md) e Assistentes (perfis com instruções e skills).
import path from 'node:path';
import { db } from './db.js';
import { newId } from './storage.js';
import { SKILL_TEMPLATES, ASSISTANT_TEMPLATES } from './templates.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const parse = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };

export const MAX_SKILL_CHARS = 60000;
const MAX_SKILLS = 200;
const MAX_ASSISTANTS = 50;
const COLORS = new Set(['', 'violet', 'blue', 'green', 'amber', 'rose', 'teal']);

export function slugName(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

/** Lê um SKILL.md: cabeçalho YAML simples (name, description) e o corpo em Markdown. */
export function parseSkillMd(text, fallbackName = '') {
  let source = String(text || '').replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const meta = {};
  const match = source.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (match) {
    source = source.slice(match[0].length);
    const lines = match[1].split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const kv = lines[i].match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (!kv) continue;
      let value = kv[2].trim();
      if (/^[>|][+-]?$/.test(value)) {
        const parts = [];
        while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || !lines[i + 1].trim())) { i += 1; parts.push(lines[i].trim()); }
        value = parts.join(value.startsWith('>') ? ' ' : '\n').trim();
      } else if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
      meta[kv[1].toLowerCase()] = value;
    }
  }
  const body = source.trim();
  const heading = body.match(/^#\s+(.+)$/m)?.[1] || '';
  const name = slugName(meta.name || fallbackName || heading);
  const description = String(meta.description || '').trim() || body.split('\n').find(l => l.trim() && !l.startsWith('#'))?.trim().slice(0, 240) || '';
  return { name, description: description.slice(0, 600), body };
}

// ---------- Skills ----------
const skillOut = row => ({ id: row.id, name: row.name, description: row.description, body: row.body, source: row.source, createdAt: row.created_at, updatedAt: row.updated_at });

export const listSkills = owner => db.prepare('SELECT * FROM skills WHERE owner = ? ORDER BY name').all(owner).map(skillOut);
export const getSkill = (owner, id) => { const row = db.prepare('SELECT * FROM skills WHERE owner = ? AND id = ?').get(owner, String(id || '')); return row ? skillOut(row) : null; };
const skillByName = (owner, name) => { const row = db.prepare('SELECT * FROM skills WHERE owner = ? AND name = ?').get(owner, name); return row ? skillOut(row) : null; };

function cleanSkill(input, current = {}) {
  const name = slugName(input.name ?? current.name);
  if (!name) throw fail('Dê um nome à skill (letras, números e hífen; vira o comando /nome).');
  const body = String(input.body ?? current.body ?? '').trim();
  if (!body) throw fail('Escreva as instruções da skill.');
  if (body.length > MAX_SKILL_CHARS) throw fail(`As instruções passam de ${MAX_SKILL_CHARS} caracteres.`);
  return { name, description: String(input.description ?? current.description ?? '').trim().slice(0, 600), body };
}

export function createSkill(owner, input, source = 'manual') {
  const data = cleanSkill(input);
  if (db.prepare('SELECT COUNT(*) AS n FROM skills WHERE owner = ?').get(owner).n >= MAX_SKILLS) throw fail(`Limite de ${MAX_SKILLS} skills.`);
  if (skillByName(owner, data.name)) throw fail(`Já existe a skill /${data.name}.`, 409);
  const now = Date.now();
  const id = newId('s');
  db.prepare('INSERT INTO skills (id, owner, name, description, body, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').run(id, owner, data.name, data.description, data.body, source, now, now);
  return getSkill(owner, id);
}

export function updateSkill(owner, id, input) {
  const current = getSkill(owner, id);
  if (!current) throw fail('Skill não encontrada.', 404);
  const data = cleanSkill(input, current);
  const clash = skillByName(owner, data.name);
  if (clash && clash.id !== id) throw fail(`Já existe a skill /${data.name}.`, 409);
  db.prepare('UPDATE skills SET name = ?, description = ?, body = ?, updated_at = ? WHERE owner = ? AND id = ?').run(data.name, data.description, data.body, Date.now(), owner, id);
  return getSkill(owner, id);
}

export function deleteSkill(owner, id) {
  const changes = db.prepare('DELETE FROM skills WHERE owner = ? AND id = ?').run(owner, String(id || '')).changes;
  if (!changes) throw fail('Skill não encontrada.', 404);
  // Tira a skill dos assistentes que a usavam.
  for (const a of listAssistants(owner)) if (a.skillIds.includes(id)) db.prepare('UPDATE assistants SET skill_ids = ? WHERE id = ?').run(JSON.stringify(a.skillIds.filter(x => x !== id)), a.id);
  return true;
}

/** Importa arquivos .md (SKILL.md ou qualquer Markdown) e .zip com pastas de skills. */
export async function importSkills(owner, files) {
  const found = [];
  for (const file of files || []) {
    const lower = file.originalname.toLowerCase();
    if (lower.endsWith('.zip')) {
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(file.buffer);
      const entries = Object.values(zip.files).filter(e => !e.dir && !/(^|\/)(__MACOSX|node_modules|\.git)\//.test(e.name) && /\.(md|markdown|txt)$/i.test(e.name));
      // Proteção contra "bomba zip": confere o tamanho descompactado antes de abrir.
      const size = e => Number(e._data?.uncompressedSize ?? 0);
      if (entries.some(e => size(e) > 2_000_000) || entries.reduce((n, e) => n + size(e), 0) > 8_000_000) throw fail('O .zip tem textos grandes demais para skills (limite: 2 MB por arquivo, 8 MB no total).');
      const roots = entries.filter(e => /(^|\/)SKILL\.md$/i.test(e.name));
      const standalone = !roots.length ? entries.filter(e => /\.md$/i.test(e.name)) : [];
      for (const entry of roots) {
        const dir = entry.name.replace(/SKILL\.md$/i, '');
        const body = await entry.async('string');
        // Textos de referência da mesma pasta (até 30 mil caracteres) acompanham a skill.
        const extras = [];
        let budget = 30000;
        for (const other of entries) {
          if (other === entry || !other.name.startsWith(dir) || !/\.(md|txt)$/i.test(other.name) || /(^|\/)SKILL\.md$/i.test(other.name) || other.name.slice(dir.length).split('/').length > 3) continue;
          const text = (await other.async('string')).trim();
          if (!text || text.length > budget) continue;
          budget -= text.length;
          extras.push(`\n\n## Arquivo de referência: ${other.name.slice(dir.length)}\n\n${text}`);
        }
        found.push({ text: body + extras.join(''), fallback: path.basename(dir.replace(/\/$/, '')) || path.basename(file.originalname, '.zip') });
      }
      for (const entry of standalone) found.push({ text: await entry.async('string'), fallback: path.basename(entry.name, path.extname(entry.name)) });
    } else if (/\.(md|markdown|txt)$/i.test(lower)) {
      found.push({ text: file.buffer.toString('utf8'), fallback: path.basename(file.originalname, path.extname(file.originalname)).replace(/^SKILL$/i, '') });
    }
  }
  const imported = [];
  const skipped = [];
  for (const item of found.slice(0, 40)) {
    try {
      const parsed = parseSkillMd(item.text, item.fallback);
      if (!parsed.name) throw fail('sem nome (coloque "name:" no cabeçalho)');
      const existing = skillByName(owner, parsed.name);
      const skill = existing ? updateSkill(owner, existing.id, parsed) : createSkill(owner, parsed, 'importada');
      imported.push({ name: skill.name, updated: Boolean(existing) });
    } catch (error) { skipped.push({ name: item.fallback || '(sem nome)', reason: error.message }); }
  }
  if (!found.length) throw fail('Nenhum SKILL.md ou arquivo .md encontrado. Envie um SKILL.md, arquivos .md ou um .zip com pastas de skills.');
  return { imported, skipped };
}

// ---------- Assistentes ----------
const assistantOut = row => ({ id: row.id, name: row.name, description: row.description, instructions: row.instructions, color: row.color, model: row.model, skillIds: parse(row.skill_ids, []), createdAt: row.created_at, updatedAt: row.updated_at });

export const listAssistants = owner => db.prepare('SELECT * FROM assistants WHERE owner = ? ORDER BY name COLLATE NOCASE').all(owner).map(assistantOut);
export const getAssistant = (owner, id) => { const row = db.prepare('SELECT * FROM assistants WHERE owner = ? AND id = ?').get(owner, String(id || '')); return row ? assistantOut(row) : null; };

function cleanAssistant(owner, input, current = {}) {
  const name = String(input.name ?? current.name ?? '').trim().slice(0, 60);
  if (!name) throw fail('Dê um nome ao assistente.');
  const instructions = String(input.instructions ?? current.instructions ?? '').trim();
  if (instructions.length > MAX_SKILL_CHARS) throw fail(`As instruções passam de ${MAX_SKILL_CHARS} caracteres.`);
  const wanted = Array.isArray(input.skillIds) ? input.skillIds : (current.skillIds || []);
  const mine = new Set(listSkills(owner).map(s => s.id));
  return {
    name, instructions,
    description: String(input.description ?? current.description ?? '').trim().slice(0, 300),
    color: COLORS.has(input.color ?? current.color ?? '') ? (input.color ?? current.color ?? '') : '',
    model: String(input.model ?? current.model ?? '').slice(0, 200),
    skillIds: [...new Set(wanted.map(String).filter(id => mine.has(id)))].slice(0, 20)
  };
}

export function createAssistant(owner, input) {
  const data = cleanAssistant(owner, input);
  if (db.prepare('SELECT COUNT(*) AS n FROM assistants WHERE owner = ?').get(owner).n >= MAX_ASSISTANTS) throw fail(`Limite de ${MAX_ASSISTANTS} assistentes.`);
  const now = Date.now();
  const id = newId('a');
  db.prepare('INSERT INTO assistants (id, owner, name, description, instructions, color, model, skill_ids, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, owner, data.name, data.description, data.instructions, data.color, data.model, JSON.stringify(data.skillIds), now, now);
  return getAssistant(owner, id);
}

export function updateAssistant(owner, id, input) {
  const current = getAssistant(owner, id);
  if (!current) throw fail('Assistente não encontrado.', 404);
  const data = cleanAssistant(owner, input, current);
  db.prepare('UPDATE assistants SET name = ?, description = ?, instructions = ?, color = ?, model = ?, skill_ids = ?, updated_at = ? WHERE owner = ? AND id = ?')
    .run(data.name, data.description, data.instructions, data.color, data.model, JSON.stringify(data.skillIds), Date.now(), owner, id);
  return getAssistant(owner, id);
}

export function deleteAssistant(owner, id) {
  const changes = db.prepare('DELETE FROM assistants WHERE owner = ? AND id = ?').run(owner, String(id || '')).changes;
  if (!changes) throw fail('Assistente não encontrado.', 404);
  // Conversas que usavam o assistente continuam, só sem ele.
  db.prepare("UPDATE chats SET doc = json_set(doc, '$.assistantId', '') WHERE owner = ? AND json_extract(doc, '$.assistantId') = ?").run(owner, id);
  return true;
}

// ---------- Modelos prontos ----------
export function listTemplates(owner) {
  const have = new Set(listSkills(owner).map(s => s.name));
  const haveAssistants = new Set(listAssistants(owner).map(a => a.name));
  return {
    skills: SKILL_TEMPLATES.map(t => ({ id: t.id, name: t.name, description: t.description, installed: have.has(t.name) })),
    assistants: ASSISTANT_TEMPLATES.map(t => ({ id: t.id, name: t.name, description: t.description, color: t.color, skills: t.skills, installed: haveAssistants.has(t.name) }))
  };
}

export function installTemplate(owner, kind, id) {
  if (kind === 'skill') {
    const t = SKILL_TEMPLATES.find(x => x.id === id);
    if (!t) throw fail('Modelo não encontrado.', 404);
    return { skill: skillByName(owner, t.name) || createSkill(owner, t, 'modelo') };
  }
  const t = ASSISTANT_TEMPLATES.find(x => x.id === id);
  if (!t) throw fail('Modelo não encontrado.', 404);
  const skillIds = t.skills.map(name => {
    const base = SKILL_TEMPLATES.find(s => s.name === name);
    return skillByName(owner, name)?.id || (base ? createSkill(owner, base, 'modelo').id : null);
  }).filter(Boolean);
  const existing = listAssistants(owner).find(a => a.name === t.name);
  return { assistant: existing || createAssistant(owner, { name: t.name, description: t.description, instructions: t.instructions, color: t.color, skillIds }) };
}

// ---------- Contexto enviado ao modelo ----------
/** Reconhece "/nome resto" no começo da mensagem quando existe uma skill com esse nome. */
export function resolveSkillCommand(owner, text) {
  const match = String(text || '').match(/^\/([a-z0-9][a-z0-9-]{0,39})(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  const skill = skillByName(owner, match[1].toLowerCase());
  return skill ? { skill, rest: (match[2] || '').trim() } : null;
}

export function buildSkillContext(owner, { assistantId = '', lastUserText = '' } = {}) {
  const parts = [];
  const assistant = assistantId ? getAssistant(owner, assistantId) : null;
  if (assistant) {
    parts.push(`ASSISTENTE "${assistant.name}" (siga estas instruções em toda a conversa):\n${assistant.instructions || assistant.description}`);
    for (const id of assistant.skillIds) {
      const skill = getSkill(owner, id);
      if (skill) parts.push(`SKILL "${skill.name}" do assistente${skill.description ? ` (${skill.description})` : ''}:\n${skill.body}`);
    }
  }
  const command = resolveSkillCommand(owner, lastUserText);
  if (command) {
    parts.push(`O usuário chamou a skill "${command.skill.name}" com o comando /${command.skill.name}. Siga as instruções abaixo ao responder a esta mensagem${command.rest ? '; o que vem depois do comando é o pedido dele' : '; ele não escreveu mais nada, então aplique a skill ao contexto da conversa ou pergunte o que falta'}:\n${command.skill.body}`);
  }
  return parts.join('\n\n');
}
