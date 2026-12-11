// Visualizações e editores visuais dos artefatos: documento (papel com tema), apresentação (slides 16:9),
// planilha (grade com fórmulas) e edição de texto direto na página HTML.
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Bold, ChevronLeft, ChevronRight, Heading1, Heading2, Heading3, Italic, Link2, List, ListOrdered, Minus, Pilcrow,
  Play, Plus, Quote, Redo2, Strikethrough, Table2, Trash2, Undo2, ArrowLeft, ArrowRight, Eraser
} from 'lucide-react';
import MarkdownMessage from './MarkdownMessage.jsx';
import { docCss, slideCss, sheetCss, themeOf } from './artifactThemes.js';
import { htmlToMarkdown, joinSlides, markdownToHtml, slideKind, splitSlides } from './richtext.js';
import { colName, evaluateSheet, formatValue, parseSheet, toCsv } from './sheet.js';

// ---------------- Documento ----------------
export const ThemedDoc = forwardRef(function ThemedDoc({ content, theme }, ref) {
  const t = themeOf(theme);
  return (
    <div className="artifact-paper-wrap">
      <style>{docCss(t, '.artifact-paper .casa-doc')}</style>
      <div className="artifact-paper" ref={ref}><article className="casa-doc"><MarkdownMessage content={content} /></article></div>
    </div>
  );
});

// ---------------- Apresentação ----------------
export const SlideDeck = forwardRef(function SlideDeck({ content, theme, index, onIndex }, ref) {
  const t = themeOf(theme);
  const slides = useMemo(() => splitSlides(content), [content]);
  const stageRef = useRef(null);
  const slideRef = useRef(null);
  const [presenting, setPresenting] = useState(false);
  const current = Math.min(index, Math.max(0, slides.length - 1));
  useImperativeHandle(ref, () => ({ slideElement: () => slideRef.current }), []);
  useEffect(() => {
    const onFs = () => setPresenting(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  useEffect(() => {
    if (!presenting) return undefined;
    const onKey = e => {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); onIndex(Math.min(slides.length - 1, current + 1)); }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); onIndex(Math.max(0, current - 1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenting, current, slides.length, onIndex]);
  const renderSlide = (md, i, extra = {}) => {
    const kind = slideKind(md, i);
    return <section {...extra} className={`casa-slide ${kind === 'title' ? 'title-slide' : kind === 'section' ? 'section-slide' : ''}`}><MarkdownMessage content={md} /></section>;
  };
  if (!slides.length) return <div className="artifact-empty">Apresentação vazia.</div>;
  return (
    <div className="artifact-deck">
      <style>{slideCss(t, '.artifact-deck .casa-slide')}</style>
      <div className="deck-stage" ref={stageRef} onClick={e => { if (presenting) onIndex(e.clientX > window.innerWidth / 2 ? Math.min(slides.length - 1, current + 1) : Math.max(0, current - 1)); }}>
        {renderSlide(slides[current], current, { ref: slideRef })}
      </div>
      <div className="deck-bar">
        <button className="icon-button small" disabled={current === 0} onClick={() => onIndex(current - 1)} aria-label="Slide anterior"><ChevronLeft size={15} /></button>
        <span>Slide {current + 1} de {slides.length}</span>
        <button className="icon-button small" disabled={current >= slides.length - 1} onClick={() => onIndex(current + 1)} aria-label="Próximo slide"><ChevronRight size={15} /></button>
        <button className="code-copy" onClick={() => stageRef.current?.requestFullscreen?.()} title="Apresentar em tela cheia (setas para navegar, Esc para sair)"><Play size={13} /> Apresentar</button>
      </div>
      <div className="deck-thumbs">
        {slides.map((md, i) => (
          <button key={i} className={`deck-thumb ${i === current ? 'on' : ''}`} onClick={() => onIndex(i)} aria-label={`Slide ${i + 1}`}>
            {renderSlide(md, i)}
          </button>
        ))}
      </div>
    </div>
  );
});

// ---------------- Planilha ----------------
export const SheetGrid = forwardRef(function SheetGrid({ content, theme, editable }, ref) {
  const t = themeOf(theme);
  const [rows, setRows] = useState(() => parseSheet(content));
  const tableRef = useRef(null);
  useEffect(() => { setRows(parseSheet(content)); }, [content]);
  const values = useMemo(() => evaluateSheet(rows), [rows]);
  const [focus, setFocus] = useState(null);
  useImperativeHandle(ref, () => ({ getContent: async () => toCsv(rows), element: () => tableRef.current?.querySelector('table') || tableRef.current }), [rows]);
  const width = Math.max(1, ...rows.map(r => r.length));
  const set = (r, c, v) => setRows(prev => prev.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)));
  const addRow = () => setRows(prev => [...prev, Array(width).fill('')]);
  const addCol = () => setRows(prev => prev.map(r => [...r, '']));
  const delRow = () => setRows(prev => (prev.length > 1 ? prev.slice(0, -1) : prev));
  const delCol = () => setRows(prev => (width > 1 ? prev.map(r => r.slice(0, -1)) : prev));
  return (
    <div className="artifact-sheet">
      <style>{sheetCss(t, '.artifact-sheet .casa-sheet')}</style>
      {editable && (
        <div className="sheet-tools">
          <span>{focus ? `${colName(focus[1])}${focus[0] + 1}: ${rows[focus[0]]?.[focus[1]] || ''}` : 'Clique numa célula para editar. Fórmulas começam com = (ex.: =SOMA(B2:B9), =B2*C2).'}</span>
          <button className="code-copy" onClick={addRow}><Plus size={13} /> Linha</button>
          <button className="code-copy" onClick={addCol}><Plus size={13} /> Coluna</button>
          <button className="code-copy" onClick={delRow} title="Remover a última linha"><Minus size={13} /> Linha</button>
          <button className="code-copy" onClick={delCol} title="Remover a última coluna"><Minus size={13} /> Coluna</button>
        </div>
      )}
      <div className="casa-sheet" ref={tableRef}>
        <table>
          <thead><tr><th className="col" />{Array.from({ length: width }, (_, c) => <th className="col" key={c}>{colName(c)}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className={r === 0 ? 'header' : ''}>
                <td className="row">{r + 1}</td>
                {Array.from({ length: width }, (_, c) => {
                  const raw = row[c] ?? '';
                  const value = values[r]?.[c];
                  const isFormula = String(raw).startsWith('=');
                  const shown = formatValue(value);
                  const cls = `${typeof value === 'number' ? 'num' : ''}${isFormula && r > 0 ? ' formula' : ''}`;
                  if (!editable) return <td key={c} className={cls}>{shown}</td>;
                  const active = focus && focus[0] === r && focus[1] === c;
                  return (
                    <td key={c} className={`${cls} cell-edit`}>
                      <input value={active ? raw : shown} onFocus={() => setFocus([r, c])} onBlur={() => setFocus(null)} onChange={e => set(r, c, e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.closest('tr')?.nextElementSibling?.children[c + 1]?.querySelector('input')?.focus(); } }} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});

// ---------------- Editor visual (documento e slide) ----------------
const TOOLS = [
  ['undo', Undo2, 'Desfazer'], ['redo', Redo2, 'Refazer'], '|',
  ['h1', Heading1, 'Título 1'], ['h2', Heading2, 'Título 2'], ['h3', Heading3, 'Título 3'], ['p', Pilcrow, 'Parágrafo'], '|',
  ['bold', Bold, 'Negrito (Ctrl+B)'], ['italic', Italic, 'Itálico (Ctrl+I)'], ['strikeThrough', Strikethrough, 'Riscado'], ['link', Link2, 'Link'], '|',
  ['insertUnorderedList', List, 'Lista'], ['insertOrderedList', ListOrdered, 'Lista numerada'], ['blockquote', Quote, 'Destaque'], ['table', Table2, 'Tabela'], ['hr', Minus, 'Linha divisória'], ['removeFormat', Eraser, 'Limpar formatação']
];

function runCommand(cmd) {
  if (['h1', 'h2', 'h3', 'p', 'blockquote'].includes(cmd)) return document.execCommand('formatBlock', false, cmd.toUpperCase());
  if (cmd === 'link') {
    const url = window.prompt('Endereço do link (https://…):', 'https://');
    if (url && /^(https?:|mailto:)/i.test(url.trim())) document.execCommand('createLink', false, url.trim());
    return undefined;
  }
  if (cmd === 'table') return document.execCommand('insertHTML', false, '<table><thead><tr><th>Coluna 1</th><th>Coluna 2</th><th>Coluna 3</th></tr></thead><tbody><tr><td>…</td><td>…</td><td>…</td></tr><tr><td>…</td><td>…</td><td>…</td></tr></tbody></table><p></p>');
  if (cmd === 'hr') return document.execCommand('insertHorizontalRule');
  return document.execCommand(cmd);
}

function Toolbar() {
  return (
    <div className="rich-toolbar" onMouseDown={e => e.preventDefault()}>
      {TOOLS.map((tool, i) => (tool === '|' ? <span key={i} className="rich-sep" /> : (() => {
        const [cmd, Icon, label] = tool;
        return <button key={cmd} type="button" title={label} aria-label={label} onClick={() => runCommand(cmd)}><Icon size={15} /></button>;
      })()))}
    </div>
  );
}

// Colar sempre como texto simples (nada de HTML externo dentro do Casa GPT).
const pastePlain = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };

const Editable = forwardRef(function Editable({ html, className }, ref) {
  const el = useRef(null);
  useEffect(() => { if (el.current) el.current.innerHTML = html; }, [html]);
  useImperativeHandle(ref, () => ({ getHtml: () => el.current?.innerHTML || '' }), []);
  return <div ref={el} className={className} contentEditable suppressContentEditableWarning spellCheck onPaste={pastePlain} onDrop={e => e.preventDefault()} />;
});

export const DocEditor = forwardRef(function DocEditor({ content, theme }, ref) {
  const t = themeOf(theme);
  const editor = useRef(null);
  const html = useMemo(() => markdownToHtml(content), [content]);
  useImperativeHandle(ref, () => ({ getContent: () => htmlToMarkdown(editor.current?.getHtml()) }), []);
  return (
    <div className="artifact-rich">
      <Toolbar />
      <div className="artifact-paper-wrap">
        <style>{docCss(t, '.artifact-paper .casa-doc')}</style>
        <div className="artifact-paper"><Editable ref={editor} html={html} className="casa-doc rich-editable" /></div>
      </div>
    </div>
  );
});

export const SlidesEditor = forwardRef(function SlidesEditor({ content, theme, index, onIndex }, ref) {
  const t = themeOf(theme);
  const [slides, setSlides] = useState(() => splitSlides(content));
  const [current, setCurrent] = useState(() => Math.min(index, Math.max(0, splitSlides(content).length - 1)));
  const editor = useRef(null);
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  // Guarda o slide aberto antes de trocar/salvar.
  async function commit() {
    const md = await htmlToMarkdown(editor.current?.getHtml());
    const next = slidesRef.current.map((s, i) => (i === current ? md : s));
    slidesRef.current = next;
    setSlides(next);
    return next;
  }
  useImperativeHandle(ref, () => ({ getContent: async () => joinSlides(await commit()) }));
  async function go(i) { await commit(); setCurrent(i); onIndex?.(i); }
  async function add() { const next = await commit(); const at = current + 1; setSlides([...next.slice(0, at), '## Novo slide\n\n- Primeiro ponto', ...next.slice(at)]); setCurrent(at); }
  async function remove() { if (slides.length < 2) return; const next = await commit(); setSlides(next.filter((_, i) => i !== current)); setCurrent(Math.max(0, current - 1)); }
  async function move(dir) {
    const next = [...await commit()];
    const j = current + dir;
    if (j < 0 || j >= next.length) return;
    [next[current], next[j]] = [next[j], next[current]];
    setSlides(next); setCurrent(j);
  }
  const kind = slideKind(slides[current] || '', current);
  return (
    <div className="artifact-rich artifact-deck">
      <style>{slideCss(t, '.artifact-deck .casa-slide')}</style>
      <Toolbar />
      <div className="deck-stage editing">
        <Editable key={`${current}-${slides.length}`} ref={editor} html={markdownToHtml(slides[current] || '')} className={`casa-slide rich-editable ${kind === 'title' ? 'title-slide' : kind === 'section' ? 'section-slide' : ''}`} />
      </div>
      <div className="deck-bar">
        <button className="icon-button small" disabled={current === 0} onClick={() => go(current - 1)} aria-label="Slide anterior"><ChevronLeft size={15} /></button>
        <span>Slide {current + 1} de {slides.length}</span>
        <button className="icon-button small" disabled={current >= slides.length - 1} onClick={() => go(current + 1)} aria-label="Próximo slide"><ChevronRight size={15} /></button>
        <button className="code-copy" onClick={add}><Plus size={13} /> Slide</button>
        <button className="code-copy" onClick={() => move(-1)} disabled={current === 0} title="Mover para trás"><ArrowLeft size={13} /></button>
        <button className="code-copy" onClick={() => move(1)} disabled={current >= slides.length - 1} title="Mover para frente"><ArrowRight size={13} /></button>
        <button className="code-copy" onClick={remove} disabled={slides.length < 2} title="Apagar este slide"><Trash2 size={13} /></button>
      </div>
    </div>
  );
});

// ---------------- Página HTML: editar o texto direto na página ----------------
const EDITOR_SCRIPT = `document.designMode='on';
addEventListener('message',function(e){if(e.source!==parent||!e.data||e.data.type!=='casa-get')return;var ed=document.getElementById('casa-editor');if(ed)ed.remove();var html=document.documentElement.outerHTML;if(ed)document.body.appendChild(ed);parent.postMessage({type:'casa-html',id:e.data.id,html:html},'*');});
document.addEventListener('paste',function(e){e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));});
document.addEventListener('drop',function(e){e.preventDefault();});`;

/** Desliga os scripts da página (viram texto inerte) e liga o modo de edição. */
export function prepareEditableHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script').forEach(s => { s.setAttribute('data-casa-type', s.getAttribute('type') ?? '__none__'); s.setAttribute('type', 'text/casa-inert'); });
  doc.querySelectorAll('*').forEach(el => [...el.attributes].forEach(a => {
    if (/^on/i.test(a.name)) { el.setAttribute(`data-casa-on-${a.name.slice(2)}`, a.value); el.removeAttribute(a.name); }
  }));
  const editor = doc.createElement('script');
  editor.id = 'casa-editor';
  editor.textContent = EDITOR_SCRIPT;
  doc.body.appendChild(editor);
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}
/** Desfaz o preparo: devolve os scripts e eventos originais e tira o que o Casa GPT inseriu. */
export function restoreEditedHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('[data-casa-csp], [data-casa-helper], #casa-editor').forEach(el => el.remove());
  doc.querySelectorAll('script[data-casa-type]').forEach(s => {
    const type = s.getAttribute('data-casa-type');
    s.removeAttribute('data-casa-type');
    if (type === '__none__') s.removeAttribute('type'); else s.setAttribute('type', type);
  });
  doc.querySelectorAll('*').forEach(el => [...el.attributes].forEach(a => {
    if (a.name.startsWith('data-casa-on-')) { el.setAttribute(`on${a.name.slice(13)}`, a.value); el.removeAttribute(a.name); }
  }));
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

export const HtmlTextEditor = forwardRef(function HtmlTextEditor({ content, buildSrcDoc }, ref) {
  const frame = useRef(null);
  const srcDoc = useMemo(() => buildSrcDoc(prepareEditableHtml(content)), [content, buildSrcDoc]);
  useImperativeHandle(ref, () => ({
    getContent: () => new Promise((resolve, reject) => {
      const id = Math.random().toString(36).slice(2);
      const timer = setTimeout(() => { window.removeEventListener('message', onMessage); reject(new Error('A página não respondeu.')); }, 4000);
      function onMessage(e) {
        if (e.source !== frame.current?.contentWindow || e.data?.type !== 'casa-html' || e.data.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(restoreEditedHtml(String(e.data.html || '')));
      }
      window.addEventListener('message', onMessage);
      frame.current?.contentWindow?.postMessage({ type: 'casa-get', id }, '*');
    })
  }), []);
  return (
    <div className="artifact-rich">
      <div className="rich-note">Clique em qualquer texto da página para alterar. Os scripts ficam pausados durante a edição e voltam ao salvar.</div>
      <iframe ref={frame} className="artifact-frame" title="Editar página" sandbox="allow-scripts" srcDoc={srcDoc} referrerPolicy="no-referrer" />
    </div>
  );
});
