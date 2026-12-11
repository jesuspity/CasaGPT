// Artefatos: conteúdos que a IA entrega num bloco ```artefato e que abrem no painel lateral.
// Código sem dependências do navegador: usado na interface e no servidor.
//
// Formato do bloco (a cerca pode ser ``` ou ~~~, e mais longa se o conteúdo tiver cercas):
//   ```artefato
//   tipo: html
//   id: calculadora
//   titulo: Calculadora de queda de tensão
//   ---
//   <!doctype html> …
//   ```

import { extensionFor } from './codefiles.js';

export const ARTIFACT_TYPES = {
  html: { label: 'Página', ext: 'html', mime: 'text/html' },
  documento: { label: 'Documento', ext: 'md', mime: 'text/markdown' },
  apresentacao: { label: 'Apresentação', ext: 'md', mime: 'text/markdown' },
  planilha: { label: 'Planilha', ext: 'csv', mime: 'text/csv' },
  codigo: { label: 'Código', ext: 'txt', mime: 'text/plain' },
  svg: { label: 'Figura', ext: 'svg', mime: 'image/svg+xml' },
  mermaid: { label: 'Diagrama', ext: 'mmd', mime: 'text/plain' },
  grafico: { label: 'Gráfico', ext: 'json', mime: 'application/json' }
};

const TYPE_ALIASES = {
  pagina: 'html', página: 'html', web: 'html', site: 'html', app: 'html',
  doc: 'documento', markdown: 'documento', md: 'documento', texto: 'documento', relatorio: 'documento', relatório: 'documento',
  code: 'codigo', código: 'codigo', script: 'codigo', programa: 'codigo',
  figura: 'svg', imagem: 'svg', diagrama: 'mermaid', chart: 'grafico', gráfico: 'grafico',
  apresentação: 'apresentacao', slides: 'apresentacao', slide: 'apresentacao', presentation: 'apresentacao', deck: 'apresentacao', powerpoint: 'apresentacao', pptx: 'apresentacao',
  tabela: 'planilha', spreadsheet: 'planilha', sheet: 'planilha', excel: 'planilha', xlsx: 'planilha', csv: 'planilha'
};

export const MAX_ARTIFACT_CHARS = 400000;

const OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(?:artefato|artifact)\b[^\n]*$/i;

const strip = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

export function slugify(value, fallback = '') {
  const slug = strip(value).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return slug || fallback;
}

export function normalizeType(value, content = '') {
  const key = String(value || '').trim().toLowerCase();
  if (ARTIFACT_TYPES[key]) return key;
  if (TYPE_ALIASES[key]) return TYPE_ALIASES[key];
  if (TYPE_ALIASES[strip(key)]) return TYPE_ALIASES[strip(key)];
  if (/^\s*(<!doctype html|<html[\s>])/i.test(content)) return 'html';
  if (/^\s*<svg[\s>]/i.test(content)) return 'svg';
  return 'documento';
}

/** Lê o conteúdo de dentro da cerca: cabeçalho "chave: valor", linha "---" e o conteúdo. */
export function parseArtifactSource(source, { closed = true } = {}) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
  const header = {};
  let bodyStart = -1;
  for (let i = 0; i < lines.length && i < 10; i += 1) {
    const line = lines[i].trim();
    if (line === '---') { bodyStart = i + 1; break; }
    const match = line.match(/^([\p{L}_]+)\s*:\s*(.*)$/u);
    if (!match) break;
    header[strip(match[1]).toLowerCase()] = match[2].trim();
  }
  let content;
  if (bodyStart >= 0) content = lines.slice(bodyStart).join('\n');
  else if (!closed && Object.keys(header).length) content = ''; // cabeçalho ainda chegando
  else { Object.keys(header).forEach(k => delete header[k]); content = lines.join('\n'); }
  content = content.replace(/^\n+/, '').replace(/\s+$/, '');
  const type = normalizeType(header.tipo || header.type, content);
  const title = (header.titulo || header.title || '').slice(0, 120);
  const lang = (header.linguagem || header.language || header.lang || '').toLowerCase().slice(0, 30);
  const theme = slugify(header.tema || header.theme || '', '').slice(0, 20);
  const id = slugify(header.id, '') || slugify(title, '') || type;
  return { id, type, title: title || ARTIFACT_TYPES[type].label, lang, theme, content: content.slice(0, MAX_ARTIFACT_CHARS), hasContent: bodyStart >= 0 };
}

/** Encontra os blocos de artefato de um texto (inclusive um que ainda está chegando). */
export function scanArtifacts(text) {
  const lines = String(text || '').split('\n');
  const found = [];
  for (let i = 0; i < lines.length; i += 1) {
    const open = lines[i].match(OPEN_RE);
    if (!open) continue;
    const fence = open[1];
    const close = new RegExp(`^[ \\t]{0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`);
    let end = -1;
    for (let j = i + 1; j < lines.length; j += 1) if (close.test(lines[j])) { end = j; break; }
    const closed = end >= 0;
    const body = lines.slice(i + 1, closed ? end : lines.length).join('\n');
    found.push({ ...parseArtifactSource(body, { closed }), closed, line: i });
    if (!closed) break;
    i = end;
  }
  return found;
}

/**
 * Reúne as versões de cada artefato de uma conversa: as da IA (na ordem das mensagens)
 * e as edições do usuário (guardadas em `edits[id] = [{ content, at, base }]`,
 * onde `base` é quantas versões da IA existiam quando ele editou).
 */
export function extractArtifacts(messages, edits = {}) {
  const byId = new Map();
  for (const message of messages || []) {
    if (message.role !== 'assistant' || !message.text || !message.text.includes('rtefato') && !message.text.includes('rtifact')) continue;
    for (const item of scanArtifacts(message.text)) {
      if (!item.hasContent || !item.content) continue;
      if (!byId.has(item.id)) byId.set(item.id, { id: item.id, ai: [] });
      byId.get(item.id).ai.push({ ...item, by: 'ia', messageId: message.id, at: message.createdAt || 0 });
    }
  }
  const result = [];
  for (const entry of byId.values()) {
    const last = entry.ai[entry.ai.length - 1];
    const mine = [...(edits?.[entry.id] || [])].sort((a, b) => (a.base - b.base) || (a.at - b.at));
    const versions = [];
    entry.ai.forEach((version, index) => {
      versions.push(version);
      mine.filter(e => e.base === index + 1).forEach(e => versions.push({ ...last, ...version, content: e.content, by: 'usuario', at: e.at, messageId: '' }));
    });
    mine.filter(e => e.base < 1 || e.base > entry.ai.length).forEach(e => versions.push({ ...last, content: e.content, by: 'usuario', at: e.at, messageId: '' }));
    result.push({ id: entry.id, type: last.type, title: last.title, lang: last.lang, theme: last.theme, aiCount: entry.ai.length, versions });
  }
  return result;
}

export function artifactFilename(artifact, content = '') {
  const base = slugify(artifact.title, artifact.id) || 'artefato';
  let ext = ARTIFACT_TYPES[artifact.type]?.ext || 'txt';
  if (artifact.type === 'codigo' && artifact.lang) ext = extensionFor(artifact.lang) || 'txt';
  if (artifact.type === 'documento' && /^\s*<!doctype html|^\s*<html[\s>]/i.test(content)) ext = 'html';
  return ext.includes('.') || /^[A-Z]/.test(ext) ? ext : `${base}.${ext}`;
}

/** Aviso ao modelo quando o usuário editou à mão a versão mais recente de um artefato. */
export function userEditNotes(messages, edits) {
  const notes = [];
  for (const artifact of extractArtifacts(messages, edits)) {
    const latest = artifact.versions[artifact.versions.length - 1];
    if (latest?.by !== 'usuario') continue;
    notes.push(`O usuário editou à mão o artefato "${artifact.title}" (id: ${artifact.id}, tipo: ${artifact.type}). Esta é a versão atual; use-a como base de qualquer alteração e, ao devolver o artefato, mantenha o mesmo id:\n~~~~\n${latest.content.slice(0, 60000)}\n~~~~`);
  }
  return notes.join('\n\n');
}

/** Limpa as edições recebidas do navegador antes de guardar. */
export function sanitizeEdits(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [rawId, list] of Object.entries(input).slice(0, 20)) {
    const id = slugify(rawId, '');
    if (!id || !Array.isArray(list)) continue;
    const clean = list.slice(-30).map(e => ({
      content: String(e?.content ?? '').slice(0, MAX_ARTIFACT_CHARS),
      at: Number(e?.at) || Date.now(),
      base: Math.max(0, Math.floor(Number(e?.base) || 0))
    })).filter(e => e.content.trim());
    if (clean.length) out[id] = clean;
  }
  return out;
}
