// Painel lateral de artefatos: visualizar, ver o código, editar, versões, baixar.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Code2, Copy, Download, Eye, FileText, LoaderCircle, Maximize2, Minimize2, Pencil, Save, X } from 'lucide-react';
import MarkdownMessage from './MarkdownMessage.jsx';
import { ChartBlock, MermaidBlock, SvgBlock } from './RichBlocks.jsx';
import { ARTIFACT_TYPES, artifactFilename } from './artifacts.js';
import { TYPE_ICONS } from './artifactIcons.js';


// Política de segurança da página: sem rede de dados (fetch/XHR/WebSocket), só scripts embutidos e de CDNs conhecidas.
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com https://esm.sh; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src 'none'; frame-src 'none'; form-action 'none'";

export function buildSrcDoc(html) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
  const source = String(html || '');
  for (const re of [/<head[^>]*>/i, /<html[^>]*>/i, /<!doctype[^>]*>/i]) {
    const match = re.exec(source);
    if (match) return source.slice(0, match.index + match[0].length) + meta + source.slice(match.index + match[0].length);
  }
  return `${meta}${source}`;
}

function saveFile(filename, text, mime) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const fenceFor = text => '`'.repeat(Math.max(3, ...(String(text).match(/`+/g) || []).map(m => m.length + 1)));

function Preview({ artifact, content }) {
  if (artifact.type === 'html') {
    // Sem allow-same-origin: a página roda numa origem isolada e não alcança o Casa GPT, o login nem as conversas.
    return <iframe key={content} className="artifact-frame" title={artifact.title} sandbox="allow-scripts allow-forms allow-modals" srcDoc={buildSrcDoc(content)} referrerPolicy="no-referrer" />;
  }
  if (artifact.type === 'documento') return <div className="artifact-doc"><MarkdownMessage content={content} /></div>;
  if (artifact.type === 'svg') return <div className="artifact-doc"><SvgBlock code={content} closed /></div>;
  if (artifact.type === 'mermaid') return <div className="artifact-doc"><MermaidBlock code={content} closed /></div>;
  if (artifact.type === 'grafico') return <div className="artifact-doc"><ChartBlock code={content} closed /></div>;
  const fence = fenceFor(content);
  return <div className="artifact-doc"><MarkdownMessage content={`${fence}${artifact.lang || ''}\n${content}\n${fence}`} /></div>;
}

export default function ArtifactPanel({ artifacts, activeId, live, sending, onSelect, onClose, onSaveEdit, notify }) {
  const artifact = artifacts.find(a => a.id === activeId) || artifacts[artifacts.length - 1];
  const [index, setIndex] = useState(null); // null = a mais recente
  const [view, setView] = useState('preview');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const codeRef = useRef(null);

  useEffect(() => { setIndex(null); setEditing(false); }, [artifact?.id, artifact?.versions.length]);
  // Só reage quando começa (ou termina) a escrita do artefato aberto, não a cada trecho recebido.
  const liveHere = Boolean(live && artifact && live.id === artifact.id);
  useEffect(() => { if (liveHere) { setView('code'); setEditing(false); } else setView('preview'); }, [liveHere]);
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && full) setFull(false); };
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

  async function copy() {
    try { await navigator.clipboard.writeText(content); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { notify?.('Não consegui copiar.'); }
  }
  function startEdit() { setDraft(content); setEditing(true); }
  function saveEdit() {
    if (!draft.trim()) { notify?.('O artefato não pode ficar vazio.'); return; }
    if (draft !== content) onSaveEdit(artifact.id, draft, artifact.aiCount);
    setEditing(false);
  }
  const filename = artifactFilename(artifact, content);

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
          {total > 1 && !isLive && (
            <>
              <button className="icon-button small" disabled={current === 0} onClick={() => setIndex(current - 1)} aria-label="Versão anterior"><ChevronLeft size={15} /></button>
              <span title={version?.by === 'usuario' ? 'Edição sua' : 'Versão da IA'}>v{current + 1}/{total}{version?.by === 'usuario' ? ' · sua edição' : ''}</span>
              <button className="icon-button small" disabled={current === total - 1} onClick={() => setIndex(current + 1)} aria-label="Próxima versão"><ChevronRight size={15} /></button>
            </>
          )}
          {isLive && <span className="artifact-writing"><LoaderCircle size={13} className="spin" /> Escrevendo…</span>}
        </div>
        <div className="artifact-tools">
          {!editing && !isLive && (
            <div className="segmented" role="tablist">
              <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}><Eye size={13} /> Visualizar</button>
              <button className={view === 'code' ? 'on' : ''} onClick={() => setView('code')}><Code2 size={13} /> Código</button>
            </div>
          )}
          {!isLive && !editing && <button className="code-copy" onClick={startEdit}><Pencil size={14} /> Editar</button>}
          <button className="code-copy" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copiado' : 'Copiar'}</button>
          {!isLive && <button className="code-copy" onClick={() => saveFile(filename, content.endsWith('\n') ? content : `${content}\n`, ARTIFACT_TYPES[artifact.type]?.mime || 'text/plain')}><Download size={14} /> Baixar</button>}
        </div>
      </div>

      <div className="artifact-body">
        {editing ? (
          <div className="artifact-editor">
            <textarea value={draft} onChange={e => setDraft(e.target.value)} spellCheck={false} autoFocus />
            <div className="artifact-editor-bar">
              <span>{current < total - 1 ? 'Você está editando uma versão antiga; ao salvar, ela vira a mais recente.' : 'Ao salvar, cria uma nova versão (a IA vê a sua edição na próxima mensagem).'}</span>
              <button className="secondary-button" onClick={() => setEditing(false)}>Cancelar</button>
              <button className="primary-button" onClick={saveEdit}><Save size={14} /> Salvar versão</button>
            </div>
          </div>
        ) : (view === 'code' || isLive) ? (
          <pre className="artifact-code" ref={codeRef}><code>{content}</code></pre>
        ) : (
          <Preview artifact={artifact} content={content} />
        )}
      </div>
    </aside>
  );
}
