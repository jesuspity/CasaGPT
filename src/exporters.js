// Arquivos baixados dos artefatos, já formatados com o tema de cores:
// Word (.docx), PowerPoint (.pptx), Excel (.xlsx), PDF (pela impressão do navegador), HTML e imagem (PNG).
// Carregado só quando o usuário pede um download (as bibliotecas são grandes).
import { docCss, slideCss, sheetCss, themeOf } from './artifactThemes.js';
import { markdownToHtml, markdownTokens, slideKind } from './richtext.js';
import { evaluateSheet, excelFormula, formatValue, toNumber, colName } from './sheet.js';

const escapeHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function saveBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const saveText = (filename, text, mime) => saveBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));

/** Abre a janela de impressão com o HTML (o usuário escolhe "Salvar como PDF"). */
export function printHtml(html) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-modals allow-same-origin');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = html;
  frame.onload = () => {
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { window.alert('O navegador bloqueou a impressão. Baixe em HTML e imprima o arquivo.'); }
      setTimeout(() => frame.remove(), 60000);
    }, 400);
  };
  document.body.appendChild(frame);
}

/** Captura um elemento da página como PNG (alta resolução). */
export async function elementToPng(element, filename, { width = 1600 } = {}) {
  if (!element) throw new Error('Nada para capturar.');
  const { toBlob } = await import('html-to-image');
  const ratio = Math.min(4, Math.max(1, width / Math.max(1, element.offsetWidth)));
  const blob = await toBlob(element, { pixelRatio: ratio, backgroundColor: '#ffffff', cacheBust: false, skipFonts: true, imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });
  if (!blob) throw new Error('Não consegui gerar a imagem.');
  saveBlob(filename, blob);
}

/** SVG (texto) → PNG. */
export async function svgToPng(svgText, filename) {
  const blob = new Blob([svgText], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('SVG inválido.')); i.src = url; });
    const scale = Math.max(1, 1600 / (img.width || 800));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((img.width || 800) * scale); canvas.height = Math.round((img.height || 600) * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    await new Promise(resolve => canvas.toBlob(b => { saveBlob(filename, b); resolve(); }, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

// ---------- Documento ----------
export function docHtml(title, md, theme) {
  const t = themeOf(theme);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{margin:0;background:#f4f5f7}.casa-doc{max-width:820px;margin:32px auto;padding:56px 64px;box-shadow:0 4px 24px rgba(0,0,0,.08);border-radius:6px}
${docCss(t)}
@page{size:A4;margin:18mm}@media print{body{background:#fff}.casa-doc{box-shadow:none;margin:0;padding:0;max-width:none}h1,h2,h3{break-after:avoid}tr,img,pre,blockquote{break-inside:avoid}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head>
<body><article class="casa-doc">${markdownToHtml(md)}</article></body></html>`;
}

export async function exportDocx(filename, title, md, theme) {
  const t = themeOf(theme);
  const hex = c => c.replace('#', '');
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, ExternalHyperlink, LevelFormat, AlignmentType } = d;

  const inline = (tokens, style = {}) => {
    const runs = [];
    for (const tok of tokens || []) {
      if (tok.type === 'strong') runs.push(...inline(tok.tokens, { ...style, bold: true }));
      else if (tok.type === 'em') runs.push(...inline(tok.tokens, { ...style, italics: true }));
      else if (tok.type === 'del') runs.push(...inline(tok.tokens, { ...style, strike: true }));
      else if (tok.type === 'codespan') runs.push(new TextRun({ ...style, text: tok.text, font: 'Consolas', color: hex(t.primary), shading: { type: ShadingType.CLEAR, fill: hex(t.soft), color: 'auto' } }));
      else if (tok.type === 'br') runs.push(new TextRun({ ...style, break: 1 }));
      else if (tok.type === 'link' && /^(https?:|mailto:)/i.test(tok.href)) runs.push(new ExternalHyperlink({ link: tok.href, children: inline(tok.tokens, { ...style, color: hex(t.secondary), underline: {} }) }));
      else if (tok.type === 'image') runs.push(new TextRun({ ...style, text: `[${tok.text || 'imagem'}]`, italics: true }));
      else if (tok.tokens) runs.push(...inline(tok.tokens, style));
      else runs.push(new TextRun({ ...style, text: decode(tok.text ?? tok.raw ?? '') }));
    }
    return runs;
  };
  const decode = s => String(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  let listInstance = 0;
  const blocks = (tokens, ctx = {}) => {
    const out = [];
    for (const tok of tokens) {
      if (tok.type === 'heading') {
        const level = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6][tok.depth - 1];
        out.push(new Paragraph({ heading: level, children: inline(tok.tokens) }));
      } else if (tok.type === 'paragraph' || tok.type === 'text') {
        out.push(new Paragraph({ children: inline(tok.tokens || [{ type: 'text', text: tok.text }]), ...(ctx.quote ? { style: 'Quote' } : {}) }));
      } else if (tok.type === 'list') {
        const instance = (listInstance += 1);
        for (const item of tok.items) {
          const [first, ...rest] = item.tokens;
          const firstTokens = first?.tokens || (first ? [{ type: 'text', text: first.text || '' }] : []);
          const prefix = item.task ? [new TextRun({ text: item.checked ? '☑ ' : '☐ ' })] : [];
          out.push(new Paragraph({ numbering: { reference: tok.ordered ? 'casa-numbers' : 'casa-bullets', level: Math.min(ctx.level || 0, 4), ...(tok.ordered ? { instance } : {}) }, children: [...prefix, ...inline(firstTokens)] }));
          out.push(...blocks(rest, { ...ctx, level: (ctx.level || 0) + 1 }));
        }
      } else if (tok.type === 'blockquote') {
        out.push(...blocks(tok.tokens, { ...ctx, quote: true }));
      } else if (tok.type === 'code') {
        for (const line of String(tok.text).split('\n')) out.push(new Paragraph({ style: 'CodeBlock', children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 19 })] }));
      } else if (tok.type === 'hr') {
        out.push(new Paragraph({ border: { bottom: { color: hex(t.secondary), space: 1, style: BorderStyle.SINGLE, size: 12 } }, children: [] }));
      } else if (tok.type === 'table') {
        const border = { style: BorderStyle.SINGLE, size: 4, color: 'D0D5DD' };
        const borders = { top: border, bottom: border, left: border, right: border };
        const headerRow = new TableRow({ tableHeader: true, children: tok.header.map(cell => new TableCell({ borders, shading: { type: ShadingType.CLEAR, fill: hex(t.primary), color: 'auto' }, children: [new Paragraph({ children: inline(cell.tokens, { bold: true, color: 'FFFFFF' }) })] })) });
        const rows = tok.rows.map((row, r) => new TableRow({ children: row.map(cell => new TableCell({ borders, ...(r % 2 ? { shading: { type: ShadingType.CLEAR, fill: hex(t.soft), color: 'auto' } } : {}), children: [new Paragraph({ children: inline(cell.tokens) })] })) }));
        out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [headerRow, ...rows] }));
        out.push(new Paragraph({ children: [] }));
      } else if (tok.type === 'html') {
        out.push(new Paragraph({ children: [new TextRun({ text: tok.text })] }));
      }
    }
    return out;
  };

  const bulletLevels = [0, 1, 2, 3, 4].map(level => ({ level, format: LevelFormat.BULLET, text: ['●', '○', '■', '●', '○'][level], alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 + level * 360, hanging: 260 } }, run: { color: hex(t.secondary) } } }));
  const numberLevels = [0, 1, 2, 3, 4].map(level => ({ level, format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN, LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER][level], text: `%${level + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 + level * 360, hanging: 300 } }, run: { color: hex(t.secondary), bold: true } } }));

  const doc = new Document({
    creator: 'Casa GPT', title,
    numbering: { config: [{ reference: 'casa-bullets', levels: bulletLevels }, { reference: 'casa-numbers', levels: numberLevels }] },
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22, color: hex(t.ink) }, paragraph: { spacing: { after: 120, line: 300 } } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 40, bold: true, color: hex(t.primary) }, paragraph: { spacing: { before: 240, after: 160 }, border: { bottom: { color: hex(t.secondary), space: 4, style: BorderStyle.SINGLE, size: 18 } } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 30, bold: true, color: hex(t.primary) }, paragraph: { spacing: { before: 300, after: 120 }, border: { left: { color: hex(t.secondary), space: 8, style: BorderStyle.SINGLE, size: 30 } } } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 25, bold: true, color: hex(t.secondary) }, paragraph: { spacing: { before: 240, after: 80 } } },
        { id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 23, bold: true, color: hex(t.secondary) } },
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', run: { italics: true, color: hex(t.ink) }, paragraph: { indent: { left: 360 }, shading: { type: ShadingType.CLEAR, fill: hex(t.soft), color: 'auto' }, border: { left: { color: hex(t.accent), space: 8, style: BorderStyle.SINGLE, size: 24 } } } },
        { id: 'CodeBlock', name: 'Code Block', basedOn: 'Normal', run: { font: 'Consolas', color: 'E6E6E6' }, paragraph: { spacing: { after: 0, line: 260 }, shading: { type: ShadingType.CLEAR, fill: '1F2430', color: 'auto' } } }
      ]
    },
    sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children: blocks(markdownTokens(md)) }]
  });
  saveBlob(filename, await Packer.toBlob(doc));
}

// ---------- Apresentação ----------
export function slidesHtml(title, slides, theme, { print = false } = {}) {
  const t = themeOf(theme);
  const items = slides.map((md, i) => {
    const kind = slideKind(md, i);
    return `<section class="casa-slide ${kind === 'title' ? 'title-slide' : kind === 'section' ? 'section-slide' : ''}">${markdownToHtml(md)}<span class="num">${i + 1}</span></section>`;
  }).join('\n');
  const nav = print ? '' : `<script>
const s=[...document.querySelectorAll('.casa-slide')];let i=0;const show=n=>{i=Math.max(0,Math.min(s.length-1,n));s.forEach((e,k)=>e.style.display=k===i?'flex':'none');};
document.addEventListener('keydown',e=>{if(['ArrowRight','PageDown',' '].includes(e.key))show(i+1);if(['ArrowLeft','PageUp'].includes(e.key))show(i-1);if(e.key==='f')document.documentElement.requestFullscreen?.();});
document.addEventListener('click',e=>show(e.clientX>innerWidth/2?i+1:i-1));show(0);
</script>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>html,body{margin:0;height:100%;background:${print ? '#fff' : '#1b1d22'}}body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${print ? 0 : 16}px}
.casa-slide{width:min(100vw,177.7vh)!important;${print ? 'width:100%!important;' : ''}}
.casa-slide .num{position:absolute;right:3%;bottom:5.5%;font-size:1.4cqw;color:${t.muted}}.casa-slide.title-slide .num{color:rgba(255,255,255,.7)}
${slideCss(t)}
@page{size:13.333in 7.5in;margin:0}@media print{body{display:block}.casa-slide{display:flex!important;width:13.333in!important;height:7.5in;break-after:page;page-break-after:always}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head>
<body>${items}${nav}</body></html>`;
}

export async function exportPptx(filename, title, slides, theme) {
  const t = themeOf(theme);
  const c = v => v.replace('#', '');
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13,33 × 7,5 pol.
  pptx.title = title;
  pptx.company = 'Casa GPT';
  const W = 13.333; const H = 7.5;
  const plain = tokens => (tokens || []).map(tok => (tok.tokens ? plain(tok.tokens) : String(tok.text ?? tok.raw ?? ''))).join('').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const runs = (tokens, base = {}) => {
    const out = [];
    for (const tok of tokens || []) {
      if (tok.type === 'strong') out.push(...runs(tok.tokens, { ...base, bold: true, color: c(t.primary) }));
      else if (tok.type === 'em') out.push(...runs(tok.tokens, { ...base, italic: true }));
      else if (tok.type === 'codespan') out.push({ text: tok.text, options: { ...base, fontFace: 'Consolas', color: c(t.primary) } });
      else if (tok.type === 'link') out.push({ text: plain(tok.tokens), options: { ...base, hyperlink: /^https?:/i.test(tok.href) ? { url: tok.href } : undefined, color: c(t.secondary) } });
      else if (tok.tokens) out.push(...runs(tok.tokens, base));
      else out.push({ text: plain([tok]), options: base });
    }
    return out;
  };

  slides.forEach((md, index) => {
    const slide = pptx.addSlide();
    const kind = slideKind(md, index);
    const tokens = markdownTokens(md).filter(tk => tk.type !== 'space');
    if (kind === 'title') {
      slide.background = { color: c(t.primary) };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.22, h: H, fill: { color: c(t.accent) }, line: { color: c(t.accent) } });
      const [head, ...rest] = tokens;
      slide.addText(plain(head?.tokens), { x: 0.9, y: 2.2, w: W - 1.8, h: 1.6, fontSize: 44, bold: true, color: 'FFFFFF', fontFace: 'Calibri', valign: 'bottom', fit: 'shrink' });
      if (rest.length) slide.addText(rest.map(tk => plain(tk.tokens)).join('\n'), { x: 0.9, y: 3.95, w: W - 1.8, h: 1.4, fontSize: 22, color: 'E8ECF2', fontFace: 'Calibri', valign: 'top', fit: 'shrink' });
      slide.addShape(pptx.ShapeType.rect, { x: 0.9, y: 3.85, w: 2.2, h: 0.06, fill: { color: c(t.accent) }, line: { color: c(t.accent) } });
      return;
    }
    slide.background = { color: kind === 'section' ? c(t.soft) : 'FFFFFF' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: H, fill: { color: c(t.primary) }, line: { color: c(t.primary) } });
    slide.addShape(pptx.ShapeType.rect, { x: 0.9, y: H - 0.45, w: W - 1.8, h: 0.04, fill: { color: c(t.secondary) }, line: { color: c(t.secondary) } });
    slide.addText(String(index + 1), { x: W - 1.2, y: H - 0.42, w: 0.6, h: 0.3, fontSize: 11, color: c(t.muted), align: 'right' });
    let headingIndex = tokens.findIndex(tk => tk.type === 'heading');
    if (headingIndex > 0) headingIndex = -1;
    const heading = headingIndex === 0 ? tokens[0] : null;
    const body = heading ? tokens.slice(1) : tokens;
    if (kind === 'section') {
      slide.addText(plain(heading?.tokens), { x: 0.9, y: 2.6, w: W - 1.8, h: 1.6, fontSize: 40, bold: true, color: c(t.primary), fontFace: 'Calibri', fit: 'shrink' });
      return;
    }
    if (heading) slide.addText(plain(heading.tokens), { x: 0.9, y: 0.45, w: W - 1.8, h: 0.95, fontSize: 30, bold: true, color: c(t.primary), fontFace: 'Calibri', valign: 'middle', fit: 'shrink' });
    let y = heading ? 1.55 : 0.6;
    const textItems = [];
    const flush = () => {
      if (!textItems.length) return;
      const lines = textItems.filter(item => item.options?.breakLine).length || 1;
      const h = Math.max(0.7, Math.min(H - 0.7 - y, 0.62 * lines + 0.5));
      slide.addText(textItems.splice(0), { x: 0.9, y, w: W - 1.8, h, fontSize: 24, lineSpacingMultiple: 1.1, color: c(t.ink), fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 6, fit: 'shrink' });
      y += h + 0.15;
    };
    const addList = (list, level) => {
      list.items.forEach((item, n) => {
        const [first, ...rest] = item.tokens;
        textItems.push(...runs(first?.tokens || [{ type: 'text', text: first?.text || '' }]).map((r, k, arr) => ({ text: r.text, options: { ...r.options, ...(k === 0 ? { bullet: list.ordered ? { type: 'number', startAt: Number(list.start) || 1 } : { code: '25CF', color: c(t.secondary) }, indentLevel: level } : {}), ...(k === arr.length - 1 ? { breakLine: true } : {}) } })));
        rest.filter(tk => tk.type === 'list').forEach(sub => addList(sub, level + 1));
        void n;
      });
    };
    for (const tok of body) {
      if (tok.type === 'paragraph' || tok.type === 'text') {
        const r = runs(tok.tokens);
        if (r.length) r[r.length - 1].options = { ...r[r.length - 1].options, breakLine: true };
        textItems.push(...r);
      } else if (tok.type === 'heading') {
        textItems.push({ text: plain(tok.tokens), options: { bold: true, color: c(t.secondary), fontSize: 22, breakLine: true } });
      } else if (tok.type === 'list') addList(tok, 0);
      else if (tok.type === 'blockquote') textItems.push({ text: plain(tok.tokens), options: { italic: true, color: c(t.primary), breakLine: true } });
      else if (tok.type === 'code') {
        flush();
        const h = Math.min(H - 0.7 - y, 0.3 * tok.text.split('\n').length + 0.3);
        slide.addText(tok.text, { x: 0.9, y, w: W - 1.8, h, fontFace: 'Consolas', fontSize: 14, color: 'E6E6E6', fill: { color: '1F2430' }, valign: 'top', fit: 'shrink' });
        y += h + 0.15;
      } else if (tok.type === 'table') {
        flush();
        const header = tok.header.map(cell => ({ text: plain(cell.tokens), options: { bold: true, color: 'FFFFFF', fill: { color: c(t.primary) } } }));
        const rows = tok.rows.map((row, r) => row.map(cell => ({ text: plain(cell.tokens), options: r % 2 ? { fill: { color: c(t.soft) } } : {} })));
        const h = Math.min(H - 0.7 - y, 0.42 * (rows.length + 1));
        slide.addTable([header, ...rows], { x: 0.9, y, w: W - 1.8, h, fontSize: 14, fontFace: 'Calibri', color: c(t.ink), border: { type: 'solid', pt: 0.5, color: 'D0D5DD' }, autoPage: false });
        y += h + 0.2;
      }
    }
    flush();
  });
  const blob = await pptx.write({ outputType: 'blob' });
  saveBlob(filename, blob);
}

// ---------- Planilha ----------
export function sheetHtml(title, rows, theme) {
  const t = themeOf(theme);
  const values = evaluateSheet(rows);
  const body = rows.map((row, r) => `<tr class="${r === 0 ? 'header' : ''}">${row.map((raw, col) => {
    const v = values[r][col];
    const isNum = typeof v === 'number';
    return `<td class="${isNum ? 'num' : ''}${String(raw).startsWith('=') ? ' formula' : ''}">${escapeHtml(formatValue(v))}</td>`;
  }).join('')}</tr>`).join('\n');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{margin:24px;font-family:'Segoe UI',Arial,sans-serif}h1{color:${t.primary};font-size:20px}
${sheetCss(t)}.casa-sheet tr.header td{background:${t.primary};color:#fff;font-weight:600}
@page{size:A4 landscape;margin:12mm}@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head>
<body><h1>${escapeHtml(title)}</h1><div class="casa-sheet"><table>${body}</table></div></body></html>`;
}

export async function exportXlsx(filename, title, rows, theme) {
  const t = themeOf(theme);
  const argb = v => `FF${v.replace('#', '').toUpperCase()}`;
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const values = evaluateSheet(rows);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Casa GPT';
  const ws = wb.addWorksheet(String(title || 'Planilha').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Planilha', { views: [{ state: 'frozen', ySplit: 1 }] });
  const border = { style: 'thin', color: { argb: 'FFD0D5DD' } };
  rows.forEach((row, r) => row.forEach((raw, col) => {
    const cell = ws.getCell(r + 1, col + 1);
    const value = values[r][col];
    if (String(raw).startsWith('=')) cell.value = { formula: excelFormula(raw), result: typeof value === 'number' ? value : undefined };
    else { const n = toNumber(raw); cell.value = n !== null && raw !== '' ? n : raw; if (n !== null && /%$/.test(String(raw).trim())) cell.numFmt = '0.00%'; }
    cell.border = { top: border, left: border, bottom: border, right: border };
    if (r === 0) {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(t.primary) } };
      cell.alignment = { vertical: 'middle' };
    } else if (r % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(t.soft) } };
    if (r > 0 && String(raw).startsWith('=')) cell.font = { bold: true, color: { argb: argb(t.primary) } };
  }));
  ws.getRow(1).height = 22;
  const width = Math.max(0, ...rows.map(r => r.length));
  for (let col = 0; col < width; col += 1) {
    const longest = Math.max(...rows.map((row, r) => formatValue(values[r][col]).length || 0), 6);
    ws.getColumn(col + 1).width = Math.min(60, longest + 3);
  }
  ws.autoFilter = { from: 'A1', to: `${colName(Math.max(0, width - 1))}1` };
  const buffer = await wb.xlsx.writeBuffer();
  saveBlob(filename, new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

export { saveText };
