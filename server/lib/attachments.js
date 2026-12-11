import fs from 'node:fs';
import path from 'node:path';
import { saveUpload, uploadPath } from './storage.js';

const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.json', '.jsonc', '.xml', '.yaml', '.yml', '.html', '.htm', '.css', '.scss', '.less', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.ipynb', '.java', '.c', '.h', '.cpp', '.hpp', '.cc', '.cs', '.go', '.rs', '.rb', '.php', '.sh', '.zsh', '.bash', '.bat', '.cmd', '.ps1', '.sql', '.ini', '.cfg', '.conf', '.toml', '.env', '.log', '.tex', '.bib', '.r', '.m', '.swift', '.kt', '.kts', '.dart', '.vue', '.svelte', '.srt', '.vtt', '.ino', '.lua', '.pl', '.scala', '.gradle', '.properties', '.dockerfile', '.makefile', '.cmake', '.asm', '.vb', '.vbs', '.bas', '.f90', '.jl', '.groovy', '.graphql', '.proto', '.svg', '.gitignore', '.editorconfig', '.lock']);
const SHEET_EXT = new Set(['.xlsx', '.xlsm', '.xlsb', '.xls', '.ods', '.fods', '.numbers', '.csv', '.tsv']);
const OFFICE_EXT = new Set(['.docx', '.docm', '.dotx', '.pptx', '.ppsx', '.potx', '.odt', '.ott', '.odp', '.odg', '.rtf', '.epub']);
const TEXT_NAMES = new Set(['dockerfile', 'makefile', 'license', 'readme', 'procfile', 'gemfile', 'rakefile']);

const MAX_TEXT_CHARS = 150_000;
const MAX_ZIP_FILES = 300;
const OCR_LANG = process.env.CASA_OCR_LANG || 'por+eng';
const MIN_CHARS_PER_PAGE = 40;

export const MAX_FILES = 20;
export const MAX_FILE_SIZE = 50 * 1024 * 1024;

function kindOf(file) {
  const mime = file.mimetype || '';
  const name = file.originalname || '';
  const ext = path.extname(name).toLowerCase();
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image';
  if (mime === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (SHEET_EXT.has(ext)) return 'sheet';
  if (ext === '.doc' || ext === '.dot') return 'doc';
  if (OFFICE_EXT.has(ext)) return 'office';
  if (ext === '.zip') return 'zip';
  if (mime.startsWith('text/') || TEXT_EXT.has(ext) || TEXT_NAMES.has(name.toLowerCase()) || mime === 'application/json') return 'text';
  if (ext === '.ppt' || ext === '.pps') return 'legacy-ppt';
  return 'binary';
}

/** Decodifica texto em UTF-8; se houver caracteres inválidos, tenta Windows-1252 (arquivos antigos do Windows). */
export function decodeText(buffer) {
  const utf8 = buffer.toString('utf8');
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '');
  try { return new TextDecoder('windows-1252').decode(buffer); } catch { return utf8; }
}

// Remove o cabeçalho YAML (datas, autor) que o conversor coloca no início do Markdown.
const stripFrontMatter = text => String(text || '').replace(/^\s*---\n[\s\S]*?\n---\n/, '').replace(/^\s*---\s*\n/, '').trim();
const meaningful = text => String(text || '').replace(/\[Página \d+\]/g, '').replace(/[^\p{L}\p{N}]/gu, '').length;

let officeParserPromise;
const officeParser = () => (officeParserPromise ||= import('officeparser').then(m => m.OfficeParser || m.default?.OfficeParser || m.default));

/** Lê documentos com o officeparser; com ocr=true reconhece o texto das imagens e páginas digitalizadas. */
async function parseWithOffice(buffer, { fileType, ocr = false } = {}) {
  const parser = await officeParser();
  const ast = await parser.parseOffice(buffer, {
    ...(fileType ? { fileType } : {}),
    ...(ocr ? { ocr: true, extractAttachments: true, ocrConfig: { language: OCR_LANG } } : {})
  });
  const options = { includeImages: ocr ? 'ocr-text-only' : 'none' };
  let text = '';
  try { text = stripFrontMatter((await ast.to('md', options)).value); } catch { /* alguns formatos só exportam texto puro */ }
  if (!meaningful(text)) text = (await ast.to('text', options)).value;
  return String(text || '').trim();
}

async function extractPdf(buffer, onStatus, name) {
  // Tudo pelo officeparser (um único pdf.js carregado; misturar com outra cópia quebra o worker).
  const parser = await officeParser();
  const ast = await parser.parseOffice(buffer, { fileType: 'pdf' });
  const pages = Math.max(1, Number(ast.metadata?.pages) || ast.content?.length || 1);
  let plain = '';
  try { plain = stripFrontMatter((await ast.to('md', { includeImages: 'none' })).value); } catch { /* usa texto puro */ }
  if (!meaningful(plain)) plain = (await ast.to('text', { includeImages: 'none' })).value;
  plain = String(plain || '').trim();
  // Pouco texto por página = PDF digitalizado (imagens): reconhece com OCR.
  if (meaningful(plain) >= pages * MIN_CHARS_PER_PAGE) return { text: plain, ocr: false };
  onStatus?.(`Reconhecendo o texto de ${name} (OCR, ${pages} página${pages > 1 ? 's' : ''})…`);
  const ocrText = await parseWithOffice(buffer, { fileType: 'pdf', ocr: true });
  if (meaningful(ocrText) > meaningful(plain)) return { text: ocrText, ocr: true };
  return { text: plain, ocr: false };
}

async function extractSheet(buffer) {
  const XLSX = await import('xlsx');
  const lib = XLSX.default?.read ? XLSX.default : XLSX;
  const book = lib.read(buffer, { type: 'buffer', cellDates: true });
  return book.SheetNames.map(name => {
    const csv = lib.utils.sheet_to_csv(book.Sheets[name], { blankrows: false, strip: true });
    return `### Planilha: ${name}\n\n${csv.trim() || '(vazia)'}`;
  }).join('\n\n').trim();
}

async function extractDoc(buffer) {
  const { default: WordExtractor } = await import('word-extractor');
  const document = await new WordExtractor().extract(buffer);
  return [document.getBody(), document.getFootnotes(), document.getEndnotes()].filter(t => t && t.trim()).join('\n\n').trim();
}

async function extractZip(buffer) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files).filter(e => !e.dir && !/(^|\/)(node_modules|\.git|__MACOSX|dist|build|\.venv|venv)\//.test(e.name) && !/\.DS_Store$/.test(e.name));
  const listing = entries.map(e => e.name);
  const parts = [`Conteúdo do arquivo compactado (${entries.length} arquivo(s)):`, '```', ...listing.slice(0, 500), listing.length > 500 ? `… e mais ${listing.length - 500}` : '', '```'];
  let total = 0;
  let included = 0;
  for (const entry of entries) {
    if (included >= MAX_ZIP_FILES || total > MAX_TEXT_CHARS) break;
    const base = path.basename(entry.name).toLowerCase();
    const ext = path.extname(base);
    if (!TEXT_EXT.has(ext) && !TEXT_NAMES.has(base)) continue;
    const content = decodeText(await entry.async('nodebuffer'));
    if (content.length > 60_000) { parts.push(`\n### ${entry.name}\n(arquivo grande omitido: ${content.length.toLocaleString('pt-BR')} caracteres)`); continue; }
    parts.push(`\n### ${entry.name}\n\`\`\`${ext.slice(1)}\n${content}\n\`\`\``);
    total += content.length;
    included += 1;
  }
  return parts.join('\n').trim();
}

async function extractImageText(buffer) {
  const text = await parseWithOffice(buffer, { ocr: true });
  return meaningful(text) >= 25 ? text : '';
}

/**
 * Extrai o texto de um arquivo (PDF com OCR, Office, LibreOffice, planilhas, .zip, imagens…).
 * Devolve { kind, text, ocr, note }; text é null quando não há texto aproveitável.
 */
export async function extractDocumentText(buffer, name, mime = '', { onStatus, maxChars = MAX_TEXT_CHARS } = {}) {
  const kind = kindOf({ originalname: name, mimetype: mime });
  let text = null;
  let note = '';
  let ocr = false;
  try {
    if (kind !== 'binary' && kind !== 'text') onStatus?.(`Lendo ${name}…`);
    if (kind === 'text') text = decodeText(buffer);
    else if (kind === 'pdf') ({ text, ocr } = await extractPdf(buffer, onStatus, name));
    else if (kind === 'sheet') text = await extractSheet(buffer);
    else if (kind === 'doc') text = await extractDoc(buffer);
    else if (kind === 'office') {
      text = await parseWithOffice(buffer, { fileType: path.extname(name).slice(1).toLowerCase(), ocr: false });
      // Documentos que são só imagens (ex.: digitalização colada no Word): tenta OCR.
      if (meaningful(text) < MIN_CHARS_PER_PAGE) {
        onStatus?.(`Reconhecendo o texto das imagens de ${name} (OCR)…`);
        const viaOcr = await parseWithOffice(buffer, { fileType: path.extname(name).slice(1).toLowerCase(), ocr: true });
        if (meaningful(viaOcr) > meaningful(text)) { text = viaOcr; ocr = true; }
      }
    } else if (kind === 'zip') text = await extractZip(buffer);
    else if (kind === 'image') {
      onStatus?.(`Procurando texto na imagem ${name}…`);
      text = await extractImageText(buffer).catch(() => '');
      ocr = Boolean(text);
    }
  } catch (error) {
    note = `Não foi possível ler o conteúdo (${error.message}).`;
    text = null;
  }
  if (kind === 'pdf' && text !== null && !meaningful(text)) note = 'PDF sem texto legível, nem por OCR.';
  if (kind === 'legacy-ppt') note = 'PowerPoint antigo (.ppt) não é suportado: salve como .pptx ou PDF e envie de novo.';
  if (kind === 'binary') note = 'Formato binário não suportado.';
  if (kind !== 'image' && kind !== 'pdf' && text !== null && !meaningful(text) && !note) note = 'O arquivo parece não ter texto.';
  if (text && meaningful(text)) {
    if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n\n[... conteúdo truncado: ${text.length.toLocaleString('pt-BR')} caracteres no total]`;
  } else {
    text = null;
  }
  return { kind, text, ocr, note };
}

/** Salva os arquivos enviados e extrai o texto dos documentos. onStatus recebe mensagens de progresso. */
export async function processUploads(chatId, files = [], { onStatus } = {}) {
  const out = [];
  for (const file of files) {
    const stored = saveUpload(chatId, file);
    const name = file.originalname;
    const { kind, text, ocr, note } = await extractDocumentText(file.buffer, name, file.mimetype, { onStatus });
    if (text) fs.writeFileSync(`${uploadPath(chatId, stored)}.txt`, text);
    out.push({ name, mime: file.mimetype || '', size: file.size, stored, kind, hasText: Boolean(text), ocr, chars: text ? text.length : 0, note: kind === 'binary' ? 'Formato binário não suportado: apenas o nome foi enviado ao modelo.' : note });
  }
  return out;
}

export function readText(chatId, file) {
  try { return fs.readFileSync(`${uploadPath(chatId, file.stored)}.txt`, 'utf8'); } catch { return ''; }
}

function imageDataURI(chatId, file) {
  try {
    const buf = fs.readFileSync(uploadPath(chatId, file.stored));
    return `data:${file.mime || 'image/png'};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * Converte uma mensagem salva no formato OpenAI. Imagens só são incluídas nas
 * mensagens mais recentes (includeImages) para não estourar o contexto.
 */
export function toProviderMessage(chatId, message, { includeImages = true } = {}) {
  if (message.role === 'assistant') {
    // Lembra o modelo do que o agente já fez nas respostas anteriores.
    const done = (message.steps || []).filter(s => s.status !== 'running').slice(-40).map(s => `- ${s.summary || s.name}${s.status === 'error' ? ' (falhou)' : ''}`);
    return { role: 'assistant', content: `${message.text || ''}${done.length ? `\n\n[Ações realizadas nesta resposta:\n${done.join('\n')}]` : ''}` };
  }
  let text = message.text || '';
  const images = [];
  for (const file of message.files || []) {
    if (file.kind === 'image') {
      if (includeImages) {
        const uri = imageDataURI(chatId, file);
        if (uri) images.push(uri);
      } else {
        text += `\n\n[Imagem anexada anteriormente: ${file.name}]`;
      }
      if (file.hasText) text += `\n\n<texto_da_imagem nome="${file.name}" origem="OCR">\n${readText(chatId, file)}\n</texto_da_imagem>`;
    } else if (file.hasText) {
      const how = file.ocr ? ' (texto obtido por OCR; pode conter erros de reconhecimento)' : '';
      text += `\n\n<arquivo nome="${file.name}"${how ? ' origem="OCR"' : ''}>${how ? `\n[${how.trim().replace(/^\(|\)$/g, '')}]` : ''}\n${readText(chatId, file)}\n</arquivo>`;
    } else {
      text += `\n\n[Arquivo anexado: ${file.name}${file.note ? ` — ${file.note}` : ''}]`;
    }
  }
  if (!text.trim() && images.length) text = 'Analise a(s) imagem(ns) anexada(s).';
  if (!images.length) return { role: 'user', content: text };
  return {
    role: 'user',
    content: [{ type: 'text', text }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))]
  };
}
