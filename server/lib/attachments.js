import fs from 'node:fs';
import path from 'node:path';
import { saveUpload, uploadPath } from './storage.js';

const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.xml', '.yaml', '.yml', '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.java', '.c', '.h', '.cpp', '.hpp', '.cs', '.go', '.rs', '.rb', '.php', '.sh', '.zsh', '.bat', '.ps1', '.sql', '.ini', '.toml', '.env', '.log', '.tex', '.r', '.m', '.swift', '.kt', '.dart', '.vue', '.svelte', '.srt', '.vtt', '.ino']);
const MAX_TEXT_CHARS = 150_000;

function kindOf(file) {
  const mime = file.mimetype || '';
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (mime.startsWith('text/') || TEXT_EXT.has(ext) || mime === 'application/json') return 'text';
  if (ext === '.docx') return 'docx';
  return 'binary';
}

async function extractPdf(buffer) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: false });
  return (Array.isArray(text) ? text.map((page, i) => `[Página ${i + 1}]\n${page}`).join('\n\n') : String(text)).trim();
}

async function extractDocx(buffer) {
  const mammoth = await import('mammoth');
  const result = await (mammoth.default || mammoth).extractRawText({ buffer });
  return String(result.value || '').trim();
}

/** Salva os arquivos enviados e extrai o texto dos documentos. */
export async function processUploads(chatId, files = []) {
  const out = [];
  for (const file of files) {
    const kind = kindOf(file);
    const stored = saveUpload(chatId, file);
    let text = null;
    let note = '';
    try {
      if (kind === 'text') text = file.buffer.toString('utf8');
      else if (kind === 'pdf') text = await extractPdf(file.buffer);
      else if (kind === 'docx') text = await extractDocx(file.buffer);
    } catch (error) {
      note = `Não foi possível ler o conteúdo (${error.message}).`;
    }
    if (kind === 'pdf' && text !== null && !text) note = 'PDF sem texto selecionável (provavelmente digitalizado).';
    if (kind === 'binary') note = 'Formato binário não suportado: apenas o nome foi enviado ao modelo.';
    if (text) {
      if (text.length > MAX_TEXT_CHARS) {
        text = `${text.slice(0, MAX_TEXT_CHARS)}\n\n[... conteúdo truncado: ${text.length.toLocaleString('pt-BR')} caracteres no total]`;
      }
      fs.writeFileSync(`${uploadPath(chatId, stored)}.txt`, text);
    }
    out.push({ name: file.originalname, mime: file.mimetype || '', size: file.size, stored, kind, hasText: Boolean(text), note });
  }
  return out;
}

function readText(chatId, file) {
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
  if (message.role === 'assistant') return { role: 'assistant', content: message.text || '' };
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
    } else if (file.hasText) {
      text += `\n\n---\n**Arquivo anexado: ${file.name}**\n\n\`\`\`\n${readText(chatId, file)}\n\`\`\``;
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
