// Markdown ↔ HTML para o editor visual e os arquivos baixados.
// O HTML gerado não leva HTML cru do Markdown, scripts nem links javascript:.
import { Marked } from 'marked';

const escapeHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeUrl = (href, { image = false } = {}) => {
  const url = String(href || '').trim();
  if (/^(https?:|mailto:|#)/i.test(url)) return url;
  if (image && /^data:image\/(png|jpe?g|gif|webp);/i.test(url)) return url;
  return '';
};

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }) { return escapeHtml(text); },
    link({ href, title, tokens }) {
      const url = safeUrl(href);
      const inner = this.parser.parseInline(tokens);
      return url ? `<a href="${escapeHtml(url)}"${title ? ` title="${escapeHtml(title)}"` : ''} target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
    },
    image({ href, title, text }) {
      const url = safeUrl(href, { image: true });
      return url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ''}>` : escapeHtml(text);
    }
  }
});

export function markdownToHtml(md) {
  return marked.parse(String(md || ''), { async: false });
}
export function markdownTokens(md) {
  // Hífens e espaços especiais que algumas fontes do Word/PowerPoint não têm.
  return marked.lexer(String(md || '').replace(/[\u2010\u2011]/g, '-').replace(/\u202f/g, ' '));
}

let turndown = null;
/** HTML do editor → Markdown (com tabelas, riscado e listas de tarefas). */
export async function htmlToMarkdown(html) {
  if (!turndown) {
    const [{ default: TurndownService }, gfm] = await Promise.all([import('turndown'), import('turndown-plugin-gfm')]);
    turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '*', hr: '* * *' });
    turndown.use(gfm.gfm);
    // Cabeçalho de tabela sem <thead> (o editor às vezes perde): primeira linha vira cabeçalho.
    turndown.addRule('dropEmpty', { filter: node => ['SPAN', 'FONT'].includes(node.nodeName) && !node.textContent, replacement: () => '' });
  }
  return turndown.turndown(String(html || '')).replace(/\n{3,}/g, '\n\n').trim();
}

/** Divide o Markdown da apresentação em slides (linhas com só --- separam os slides). */
export function splitSlides(md) {
  const out = [];
  let current = [];
  let fence = null;
  for (const line of String(md || '').replace(/\r\n/g, '\n').split('\n')) {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (f) fence = fence ? (line.trim().startsWith(fence) ? null : fence) : f[1];
    if (!fence && /^\s*(---+|\*\*\*+)\s*$/.test(line)) { out.push(current.join('\n').trim()); current = []; continue; }
    current.push(line);
  }
  out.push(current.join('\n').trim());
  return out.filter((s, i) => s || i < out.length - 1).filter(Boolean);
}
export const joinSlides = slides => slides.map(s => s.trim()).join('\n\n---\n\n');

/** Tipo de layout do slide: capa (só título e uma linha), seção (só título) ou conteúdo. */
export function slideKind(md, index) {
  const tokens = markdownTokens(md).filter(t => t.type !== 'space');
  const headings = tokens.filter(t => t.type === 'heading');
  if (index === 0 && headings.length >= 1 && tokens.length <= 3 && tokens.every(t => t.type === 'heading' || t.type === 'paragraph')) return 'title';
  if (tokens.length === 1 && headings.length === 1) return 'section';
  return 'content';
}
