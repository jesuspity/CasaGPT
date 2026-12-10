// Prepara o Markdown das respostas para o KaTeX: aceita \( \), \[ \], ambientes (align, equation…)
// e $$ numa linha só, e evita que valores em dinheiro ("R$ 10 e R$ 20") virem fórmula.

const FENCE = /^( {0,3})(`{3,}|~{3,})/;

/** Separa blocos de código cercados (``` ou ~~~), que nunca são alterados. */
function splitFences(text) {
  const parts = [];
  const lines = text.split('\n');
  let buffer = [];
  let fence = null;
  const flush = code => {
    if (buffer.length) parts.push({ code, text: buffer.join('\n') });
    buffer = [];
  };
  for (const line of lines) {
    if (!fence) {
      const open = line.match(FENCE);
      if (open) {
        flush(false);
        fence = open[2];
        buffer.push(line);
        continue;
      }
      buffer.push(line);
    } else {
      buffer.push(line);
      const close = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
        flush(true);
        fence = null;
      }
    }
  }
  flush(Boolean(fence));
  // Reconstrói as quebras de linha entre as partes.
  return parts.map((p, i) => ({ ...p, text: i < parts.length - 1 ? `${p.text}\n` : p.text }));
}

/** Aplica fn só nos trechos que não são código nem fórmula já protegida. */
function mapPlain(segments, regex, fn) {
  const out = [];
  for (const seg of segments) {
    if (seg.kind !== 'text') { out.push(seg); continue; }
    let last = 0;
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(seg.text))) {
      if (match.index > last) out.push({ kind: 'text', text: seg.text.slice(last, match.index) });
      out.push(...[].concat(fn(match, seg.text)));
      last = match.index + match[0].length;
      if (match[0].length === 0) regex.lastIndex += 1;
    }
    if (last < seg.text.length) out.push({ kind: 'text', text: seg.text.slice(last) });
  }
  return out;
}

const cleanDisplay = inner => inner.split('\n').filter(line => line.trim()).join('\n');

/** Fórmula em destaque: em linhas próprias (mantendo o recuo de listas) ou no meio da frase. */
function display(inner, before, after) {
  const lineStart = before.lastIndexOf('\n') + 1;
  const prefix = before.slice(lineStart);
  const rest = after.slice(0, (after.indexOf('\n') + 1 || after.length + 1) - 1);
  const ownLine = !prefix.trim() && !rest.trim();
  const body = cleanDisplay(inner.trim());
  if (!body) return { kind: 'text', text: '' };
  if (!ownLine) return { kind: 'math', text: `$$${body.replace(/\n/g, ' ')}$$` };
  const indent = prefix;
  return { kind: 'math', text: `$$\n${body.split("\n").map(l => indent + l.trim()).join("\n")}\n${indent}$$` };
}

/** Valida $…$ como o Pandoc: abre sem espaço depois, fecha sem espaço antes e sem algarismo logo após. */
function guardDollars(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) { out += ch + text[i + 1]; i += 2; continue; }
    if (ch !== '$') { out += ch; i += 1; continue; }
    // Procura o fechamento no mesmo parágrafo.
    let j = i + 1;
    let close = -1;
    while (j < text.length) {
      if (text[j] === '\\') { j += 2; continue; }
      if (text[j] === '\n' && text[j + 1] === '\n') break;
      if (text[j] === '$') { close = j; break; }
      j += 1;
    }
    const valid = close > i + 1
      && !/\s/.test(text[i + 1])
      && !/\s/.test(text[close - 1])
      && !/\d/.test(text[close + 1] || '');
    if (valid) {
      out += text.slice(i, close + 1);
      i = close + 1;
    } else {
      out += '\\$';
      i += 1;
    }
  }
  return out;
}

const ENVIRONMENTS = 'equation|align|alignat|gather|multline|eqnarray|flalign';

export function normalizeMath(markdown) {
  if (!markdown || !/[\\$]/.test(markdown)) return markdown || '';
  return splitFences(markdown).map(part => {
    if (part.code) return part.text;
    let segments = [{ kind: 'text', text: part.text }];
    // Código em linha `assim` fica intacto.
    segments = mapPlain(segments, /(`+)[^`\n][\s\S]*?\1(?!`)/g, m => ({ kind: 'code', text: m[0] }));
    // $$…$$ já existente (também numa linha só, que o Markdown trataria como texto).
    segments = mapPlain(segments, /\$\$([\s\S]+?)\$\$/g, (m, whole) => {
      const before = whole.slice(0, m.index);
      const after = whole.slice(m.index + m[0].length);
      return display(m[1], before, after);
    });
    // \[ … \] (sem pegar o \\[4pt] das quebras de linha do LaTeX).
    segments = mapPlain(segments, /(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]/g, (m, whole) => display(m[1], whole.slice(0, m.index), whole.slice(m.index + m[0].length)));
    // Ambientes soltos: \begin{align} … \end{align}.
    segments = mapPlain(segments, new RegExp(`\\\\begin\\{(${ENVIRONMENTS})(\\*?)\\}[\\s\\S]*?\\\\end\\{\\1\\2\\}`, 'g'), (m, whole) => display(m[0], whole.slice(0, m.index), whole.slice(m.index + m[0].length)));
    // \( … \) no meio do texto.
    segments = mapPlain(segments, /(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)/g, m => ({ kind: 'math', text: `$${m[1].trim().replace(/\n+/g, ' ')}$` }));
    return segments.map(seg => (seg.kind === 'text' ? guardDollars(seg.text) : seg.text)).join('');
  }).join('');
}

/** Bloco ```latex/```tex que é só fórmula (não um documento LaTeX completo). */
export function isMathOnlyLatex(code) {
  return code.trim().length > 0
    && code.split('\n').length <= 40
    && !/\\(documentclass|usepackage|begin\{document\}|section|chapter|title|maketitle|newcommand\{\\[a-z]+\}\s*\[\d\]\s*\{[\s\S]{200,})/.test(code)
    && !/^\s*%/.test(code);
}

export const KATEX_MACROS = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\sen': '\\operatorname{sen}',
  '\\tg': '\\operatorname{tg}',
  '\\cotg': '\\operatorname{cotg}',
  '\\cossec': '\\operatorname{cossec}',
  '\\arcsen': '\\operatorname{arcsen}',
  '\\arctg': '\\operatorname{arctg}'
};

export const KATEX_OPTIONS = { throwOnError: false, strict: 'ignore', trust: false, macros: KATEX_MACROS, output: 'htmlAndMathml' };
