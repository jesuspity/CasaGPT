// Painel lateral de artefatos: visualizar, editar (visual ou código), temas de cores, versões e baixar em vários formatos.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Code2, Copy, Download, Eye, FileText, LoaderCircle, Maximize2, Minimize2, Palette as PaletteIcon, Pencil, Save, Type, X } from 'lucide-react';
import MarkdownMessage from './MarkdownMessage.jsx';
import { ChartBlock, MermaidBlock, SvgBlock } from './RichBlocks.jsx';
import { ARTIFACT_TYPES, artifactFilename, slugify } from './artifacts.js';
import { TYPE_ICONS } from './artifactIcons.js';
import { THEMES, themeKey } from './artifactThemes.js';
import { DocEditor, HtmlTextEditor, SheetGrid, SlideDeck, SlidesEditor, ThemedDoc } from './ArtifactViews.jsx';
import { splitSlides } from './richtext.js';
import { parseSheet } from './sheet.js';

// Política de segurança da página: sem rede de dados (fetch/XHR/WebSocket), só scripts embutidos e de CDNs conhecidas.
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com https://esm.sh; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src 'none'; frame-src 'none'; form-action 'none'";
// Ajudante embutido na página: imprimir (PDF) e tirar foto (PNG) a pedido do painel.
const HELPER = `<script data-casa-helper>addEventListener('message',function(e){if(e.source!==parent||!e.data)return;var d=e.data;if(d.type==='casa-print'){print();return;}if(d.type==='casa-dom'){parent.postMessage({type:'casa-dom',id:d.id,html:document.documentElement.outerHTML,width:document.documentElement.scrollWidth},'*');}});</script>`;

export function buildSrcDoc(html) {
  const meta = `<meta http-equiv="Content-Security-Policy" data-casa-csp="1" content="${CSP}">${HELPER}`;
  const source = String(html || '');
  for (const re of [/<head[^>]*>/i, /<html[^>]*>/i, /<!doctype[^>]*>/i]) {
    const match = re.exec(source);
    if (match) return source.slice(0, match.index + match[0].length) + meta + source.slice(match.index + match[0].length);
  }
  return `${meta}${source}`;
}

const fenceFor = text => '`'.repeat(Math.max(3, ...(String(text).match(/`+/g) || []).map(m => m.length + 1)));
const VISUAL_EDIT = new Set(['documento', 'apresentacao', 'planilha', 'html']);
const THEMED = new Set(['documento', 'apresentacao', 'planilha']);

// Formatos de download por tipo.
const FORMATS = {
  documento: [['docx', 'Word (.docx)'], ['pdf', 'PDF'], ['html', 'Página HTML'], ['png', 'Imagem (.png)'], ['md', 'Markdown (.md)']],
  apresentacao: [['pptx', 'PowerPoint (.pptx)'], ['pdf', 'PDF (um slide por página)'], ['html', 'Página HTML (apresentável)'], ['png', 'Imagem do slide atual (.png)'], ['md', 'Markdown (.md)']],
  planilha: [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV'], ['pdf', 'PDF'], ['html', 'Página HTML'], ['png', 'Imagem (.png)']],
  html: [['html', 'Página HTML'], ['pdf', 'PDF'], ['png', 'Imagem (.png)']],
  svg: [['svg', 'SVG'], ['png', 'Imagem (.png)']],
  mermaid: [['svg', 'SVG'], ['png', 'Imagem (.png)'], ['mmd', 'Mermaid (.mmd)']],
  grafico: [['png', 'Imagem (.png)'], ['json', 'Dados (.json)']],
  codigo: [['src', 'Arquivo de código']]
};

function Preview({ artifact, content, theme, slide, onSlide, viewRef, frameRef }) {
  if (artifact.type === 'html') {
    // Sem allow-same-origin: a página roda numa origem isolada e não alcança o Casa GPT, o login nem as conversas.
    return <iframe ref={frameRef} key={content} className="artifact-frame" title={artifact.title} sandbox="allow-scripts allow-forms allow-modals" srcDoc={buildSrcDoc(content)} referrerPolicy="no-referrer" />;
  }
  if (artifact.type === 'documento') return <ThemedDoc ref={viewRef} content={content} theme={theme} />;
  if (artifact.type === 'apresentacao') return <SlideDeck ref={viewRef} content={content} theme={theme} index={slide} onIndex={onSlide} />;
  if (artifact.type === 'planilha') return <SheetGrid ref={viewRef} content={content} theme={theme} editable={false} />;
  const body = artifact.type === 'svg' ? <SvgBlock code={content} closed />
    : artifact.type === 'mermaid' ? <MermaidBlock code={content} closed />
      : artifact.type === 'grafico' ? <ChartBlock code={content} closed />
        : <MarkdownMessage content={`${fenceFor(content)}${artifact.lang || ''}\n${content}\n${fenceFor(content)}`} />;
  return <div className="artifact-doc"><div ref={viewRef} className="artifact-capture">{body}</div></div>;
}

function useTheme(artifact) {
  const key = artifact ? `casa-artifact-theme:${artifact.id}` : '';
  const [theme, setThemeState] = useState('azul');
  useEffect(() => {
    if (!artifact) return;
    let saved = '';
    try { saved = localStorage.getItem(key) || ''; } catch { /* ignore */ }
    setThemeState(themeKey(saved || artifact.theme));
  }, [key, artifact?.theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTheme = value => { setThemeState(value); try { localStorage.setItem(key, value); } catch { /* ignore */ } };
  return [theme, setTheme];
}

function DownloadButton({ formats, onPick, busy }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <span className="download-menu artifact-download" ref={ref}>
      <button className="code-copy" onClick={() => setOpen(o => !o)} disabled={busy}>{busy ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />} Baixar <ChevronDown size={12} /></button>
      {open && (
        <div className="download-dropdown">
          <div className="download-title">Baixar como</div>
          {formats.map(([format, label]) => <button key={format} onClick={() => { setOpen(false); onPick(format); }}>{label}</button>)}
        </div>
      )}
    </span>
  );
}

export default function ArtifactPanel({ artifacts, activeId, live, sending, onSelect, onClose, onSaveEdit, notify }) {
  const artifact = artifacts.find(a => a.id === activeId) || artifacts[artifacts.length - 1];
  const [index, setIndex] = useState(null); // null = a mais recente
  const [view, setView] = useState('preview');
  const [editing, setEditing] = useState(false);
  const [editMode, setEditMode] = useState('visual');
  const [draft, setDraft] = useState('');
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const [slide, setSlide] = useState(0);
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useTheme(artifact);
  const codeRef = useRef(null);
  const viewRef = useRef(null);
  const frameRef = useRef(null);
  const editorRef = useRef(null);

  useEffect(() => { setIndex(null); setEditing(false); setSlide(0); }, [artifact?.id, artifact?.versions.length]);
  // Só reage quando começa (ou termina) a escrita do artefato aberto, não a cada trecho recebido.
  const liveHere = Boolean(live && artifact && live.id === artifact.id);
  useEffect(() => { if (liveHere) { setView('code'); setEditing(false); } else setView('preview'); }, [liveHere]);
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && full && !document.fullscreenElement) setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);
  // Durante a escrita, acompanha o fim do código.
  useEffect(() => { if (live && codeRef.current) codeRef.current.scrollTop = codeRef.current.scrollHeight; }, [live?.content, live]);

  const view_ = useMemo(() => {
    if (!artifact) return null;
    if (live && live.id === artifact.id) return { ...artifact, ...live, versions: artifact.versions };
    return artifact;
  }, [artifact, live]);
  if (!artifact || !view_) return null;

  const total = artifact.versions.length;
  const current = index === null ? total - 1 : Math.min(index, total - 1);
  const isLive = Boolean(live && live.id === artifact.id);
  const version = artifact.versions[current];
  const content = isLive ? live.content : (version?.content || '');
  const Icon = TYPE_ICONS[artifact.type] || FileText;
  const canVisual = VISUAL_EDIT.has(artifact.type);

  async function copy() {
    try { await navigator.clipboard.writeText(content); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { notify?.('Não consegui copiar.'); }
  }
  function startEdit(mode) { setDraft(content); setEditMode(mode || (canVisual ? 'visual' : 'code')); setEditing(true); }
  async function currentDraft() {
    if (editMode === 'visual' && editorRef.current?.getContent) return editorRef.current.getContent();
    return draft;
  }
  async function switchMode(mode) {
    if (mode === editMode) return;
    try { setDraft(await currentDraft()); setEditMode(mode); } catch (error) { notify?.(error.message); }
  }
  async function saveEdit() {
    let next;
    try { next = await currentDraft(); } catch (error) { notify?.(error.message); return; }
    if (!String(next).trim()) { notify?.('O artefato não pode ficar vazio.'); return; }
    if (next !== content) onSaveEdit(artifact.id, next, artifact.aiCount);
    setEditing(false);
  }

  const filename = artifactFilename(artifact, content);
  const base = slugify(artifact.title, artifact.id) || 'artefato';
  const formats = FORMATS[artifact.type] || FORMATS.codigo;

  // Elemento visível para a foto (PNG): precisa estar na visualização.
  async function captureTarget() {
    if (editing) { setEditing(false); }
    if (view !== 'preview') { setView('preview'); await new Promise(r => setTimeout(r, 350)); }
    await new Promise(r => setTimeout(r, 50));
    const ref = viewRef.current;
    if (!ref) return null;
    if (artifact.type === 'apresentacao') return ref.slideElement?.();
    if (artifact.type === 'planilha') return ref.element?.();
    return ref;
  }
  // Pede à página (isolada) o HTML atual, já com o que os scripts dela montaram.
  function askFrameDom() {
    return new Promise((resolve, reject) => {
      const win = frameRef.current?.contentWindow;
      if (!win) { reject(new Error('Abra a visualização da página primeiro.')); return; }
      const id = Math.random().toString(36).slice(2);
      const timer = setTimeout(() => { window.removeEventListener('message', onMessage); reject(new Error('A página não respondeu.')); }, 5000);
      function onMessage(e) {
        if (e.source !== win || e.data?.type !== 'casa-dom' || e.data.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(String(e.data.html || ''));
      }
      window.addEventListener('message', onMessage);
      win.postMessage({ type: 'casa-dom', id }, '*');
    });
  }
  // Foto da página: cópia estática (sem scripts nem eventos) numa moldura sem permissão de executar nada.
  async function pagePng(x) {
    const doc = new DOMParser().parseFromString(await askFrameDom(), 'text/html');
    doc.querySelectorAll('script, meta[http-equiv], base, iframe, object, embed, link[rel=import]').forEach(el => el.remove());
    doc.querySelectorAll('*').forEach(el => [...el.attributes].forEach(a => { if (/^on/i.test(a.name)) el.removeAttribute(a.name); }));
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:800px;border:0;visibility:hidden';
    frame.srcdoc = `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
    document.body.appendChild(frame);
    try {
      await new Promise(resolve => { frame.onload = resolve; setTimeout(resolve, 4000); });
      await new Promise(r => setTimeout(r, 600));
      const root = frame.contentDocument.documentElement;
      frame.style.height = `${Math.min(12000, root.scrollHeight)}px`;
      await new Promise(r => setTimeout(r, 200));
      const { toBlob } = await import('html-to-image');
      const bg = frame.contentWindow.getComputedStyle(frame.contentDocument.body).backgroundColor;
      const blob = await toBlob(frame.contentDocument.body, { pixelRatio: 1.5, width: 1280, height: Math.min(12000, root.scrollHeight), backgroundColor: bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff', skipFonts: true, imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });
      if (!blob) throw new Error('Não consegui gerar a imagem.');
      x.saveBlob(`${base}.png`, blob);
    } finally { frame.remove(); }
  }

  async function download(format) {
    setBusy(true);
    try {
      const x = await import('./exporters.js');
      const text = content.endsWith('\n') ? content : `${content}\n`;
      const type = artifact.type;
      if (format === 'src' || (format === 'md' && type !== 'planilha') || format === 'mmd' || format === 'json' || (format === 'svg' && type === 'svg') || (format === 'html' && type === 'html')) {
        const mime = { md: 'text/markdown', mmd: 'text/plain', json: 'application/json', svg: 'image/svg+xml', html: 'text/html' }[format] || ARTIFACT_TYPES[type]?.mime || 'text/plain';
        x.saveText(format === 'src' ? filename : `${base}.${format}`, text, mime);
      } else if (format === 'csv') x.saveText(`${base}.csv`, `﻿${text}`, 'text/csv');
      else if (format === 'docx') await x.exportDocx(`${base}.docx`, artifact.title, content, theme);
      else if (format === 'pptx') await x.exportPptx(`${base}.pptx`, artifact.title, splitSlides(content), theme);
      else if (format === 'xlsx') await x.exportXlsx(`${base}.xlsx`, artifact.title, parseSheet(content), theme);
      else if (format === 'html') {
        const html = type === 'documento' ? x.docHtml(artifact.title, content, theme) : type === 'apresentacao' ? x.slidesHtml(artifact.title, splitSlides(content), theme) : x.sheetHtml(artifact.title, parseSheet(content), theme);
        x.saveText(`${base}.html`, html, 'text/html');
      } else if (format === 'pdf') {
        if (type === 'html') {
          if (view !== 'preview' || editing) { setEditing(false); setView('preview'); await new Promise(r => setTimeout(r, 500)); }
          frameRef.current?.contentWindow?.postMessage({ type: 'casa-print' }, '*');
        } else {
          const html = type === 'documento' ? x.docHtml(artifact.title, content, theme) : type === 'apresentacao' ? x.slidesHtml(artifact.title, splitSlides(content), theme, { print: true }) : x.sheetHtml(artifact.title, parseSheet(content), theme);
          x.printHtml(html);
        }
        notify?.('Na janela de impressão, escolha “Salvar como PDF”.');
      } else if (format === 'png') {
        if (type === 'svg') await x.svgToPng(content, `${base}.png`);
        else if (type === 'html') {
          if (view !== 'preview' || editing) { setEditing(false); setView('preview'); await new Promise(r => setTimeout(r, 800)); }
          await pagePng(x);
        } else {
          const target = await captureTarget();
          if (type === 'mermaid' || type === 'grafico') {
            const canvas = target?.querySelector('canvas');
            if (canvas) { canvas.toBlob(b => x.saveBlob(`${base}.png`, b), 'image/png'); return; }
          }
          await x.elementToPng(target, type === 'apresentacao' ? `${base}-slide-${slide + 1}.png` : `${base}.png`, { width: type === 'apresentacao' ? 1920 : 1600 });
        }
      } else if (format === 'svg' && type === 'mermaid') {
        const target = await captureTarget();
        const svg = target?.querySelector('svg');
        if (!svg) throw new Error('O diagrama ainda não foi desenhado.');
        x.saveText(`${base}.svg`, new XMLSerializer().serializeToString(svg), 'image/svg+xml');
      }
    } catch (error) {
      notify?.(error.message || 'Não consegui gerar o arquivo.');
      window.casaReportError?.(`Download de artefato (${format}): ${error.message}`, error.stack);
    } finally { setBusy(false); }
  }

  const visualEditor = () => {
    if (artifact.type === 'documento') return <DocEditor ref={editorRef} content={draft} theme={theme} />;
    if (artifact.type === 'apresentacao') return <SlidesEditor ref={editorRef} content={draft} theme={theme} index={slide} onIndex={setSlide} />;
    if (artifact.type === 'planilha') return <SheetGrid ref={editorRef} content={draft} theme={theme} editable />;
    if (artifact.type === 'html') return <HtmlTextEditor ref={editorRef} content={draft} buildSrcDoc={buildSrcDoc} />;
    return null;
  };

  return (
    <aside className={`artifact-panel ${full ? 'full' : ''}`} aria-label="Artefato">
      <header className="artifact-head">
        <div className="artifact-title">
          <span className="artifact-badge"><Icon size={15} /></span>
          {artifacts.length > 1 ? (
            <select value={artifact.id} onChange={e => onSelect(e.target.value)} aria-label="Escolher artefato">
              {artifacts.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
            </select>
          ) : <strong title={artifact.title}>{artifact.title}</strong>}
          <span className="artifact-type">{ARTIFACT_TYPES[artifact.type]?.label}</span>
        </div>
        <div className="artifact-actions">
          <button className="icon-button" onClick={() => setFull(f => !f)} title={full ? 'Reduzir' : 'Tela cheia'}>{full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
          <button className="icon-button" onClick={onClose} title="Fechar painel"><X size={17} /></button>
        </div>
      </header>

      <div className="artifact-toolbar">
        <div className="artifact-versions">
          {total > 1 && !isLive && !editing && (
            <>
              <button className="icon-button small" disabled={current === 0} onClick={() => setIndex(current - 1)} aria-label="Versão anterior"><ChevronLeft size={15} /></button>
              <span title={version?.by === 'usuario' ? 'Edição sua' : 'Versão da IA'}>v{current + 1}/{total}{version?.by === 'usuario' ? ' · sua edição' : ''}</span>
              <button className="icon-button small" disabled={current === total - 1} onClick={() => setIndex(current + 1)} aria-label="Próxima versão"><ChevronRight size={15} /></button>
            </>
          )}
          {isLive && <span className="artifact-writing"><LoaderCircle size={13} className="spin" /> Escrevendo…</span>}
          {editing && <span className="artifact-writing"><Pencil size={13} /> Editando</span>}
        </div>
        <div className="artifact-tools">
          {THEMED.has(artifact.type) && !isLive && (
            <label className="theme-pick" title="Cores do documento (valem também para os arquivos baixados)">
              <PaletteIcon size={13} />
              <select value={theme} onChange={e => setTheme(e.target.value)} aria-label="Tema de cores">
                {Object.entries(THEMES).map(([key, t]) => <option key={key} value={key}>{t.name}</option>)}
              </select>
            </label>
          )}
          {!editing && !isLive && (
            <div className="segmented" role="tablist">
              <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}><Eye size={13} /> Visualizar</button>
              <button className={view === 'code' ? 'on' : ''} onClick={() => setView('code')}><Code2 size={13} /> Código</button>
            </div>
          )}
          {editing && canVisual && (
            <div className="segmented" role="tablist">
              <button className={editMode === 'visual' ? 'on' : ''} onClick={() => switchMode('visual')}><Type size={13} /> Visual</button>
              <button className={editMode === 'code' ? 'on' : ''} onClick={() => switchMode('code')}><Code2 size={13} /> {artifact.type === 'planilha' ? 'CSV' : artifact.type === 'html' ? 'Código' : 'Markdown'}</button>
            </div>
          )}
          {!isLive && !editing && <button className="code-copy" onClick={() => startEdit()}><Pencil size={14} /> Editar</button>}
          {!editing && <button className="code-copy" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copiado' : 'Copiar'}</button>}
          {!isLive && !editing && <DownloadButton formats={formats} onPick={download} busy={busy} />}
        </div>
      </div>

      <div className="artifact-body">
        {editing ? (
          <div className="artifact-editor">
            {editMode === 'visual' && canVisual ? <div className="artifact-visual">{visualEditor()}</div>
              : <textarea value={draft} onChange={e => setDraft(e.target.value)} spellCheck={false} autoFocus />}
            <div className="artifact-editor-bar">
              <span>{current < total - 1 ? 'Você está editando uma versão antiga; ao salvar, ela vira a mais recente.' : 'Ao salvar, cria uma nova versão (a IA vê a sua edição na próxima mensagem).'}</span>
              <button className="secondary-button" onClick={() => setEditing(false)}>Cancelar</button>
              <button className="primary-button" onClick={saveEdit}><Save size={14} /> Salvar versão</button>
            </div>
          </div>
        ) : (view === 'code' || isLive) ? (
          <pre className="artifact-code" ref={codeRef}><code>{content}</code></pre>
        ) : (
          <Preview artifact={artifact} content={content} theme={theme} slide={slide} onSlide={setSlide} viewRef={viewRef} frameRef={frameRef} />
        )}
      </div>
    </aside>
  );
}
