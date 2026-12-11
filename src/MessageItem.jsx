import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Brain, ChevronLeft, ChevronRight, Clipboard, Columns2, GitBranch, Pencil, RotateCcw, Sparkles, ChevronDown, Search } from 'lucide-react';
import { ToolSteps } from './AgentUI.jsx';
import MarkdownMessage from './MarkdownMessage.jsx';
import { effortLabel } from './EffortPicker.jsx';
import { DownloadMenu, Reasoning, fileIcon } from './common.jsx';
import { fileUrl, formatTime } from './api.js';

/** Menu "Refazer com outro modelo". */
function RegenerateMenu({ models, favorites, currentKey, onPick }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const hide = () => setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('resize', hide);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('resize', hide); };
  }, [open]);
  // Posição fixa (não é cortada pela área rolável): abre para cima se houver espaço, senão para baixo.
  function toggle() {
    if (!open) {
      const rect = ref.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - 296));
      setPos(rect.top > 340 ? { left, bottom: window.innerHeight - rect.top + 6 } : { left, top: rect.bottom + 6 });
    }
    setOpen(o => !o);
  }
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const ok = m => !q || `${m.name} ${m.providerName} ${m.id}`.toLowerCase().includes(q);
    const favs = models.filter(m => favorites.includes(m.key) && ok(m));
    const rest = models.filter(m => !favorites.includes(m.key) && ok(m));
    return [...favs, ...rest].slice(0, 40);
  }, [models, favorites, query]);
  return (
    <span className="regen-menu" ref={ref}>
      <button onClick={toggle} title="Gerar outra resposta com outro modelo e comparar"><Columns2 size={13} /> Outro modelo <ChevronDown size={11} /></button>
      {open && pos && (
        <div className="regen-dropdown" style={pos}>
          <div className="model-search"><Search size={13} /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar modelo" /></div>
          <div className="regen-list">
            {list.map(m => <button key={m.key} className={m.key === currentKey ? 'on' : ''} onClick={() => { setOpen(false); onPick(m.key); }}><strong>{m.name}</strong><small>{m.providerName}</small></button>)}
            {!list.length && <small className="muted pad">Nenhum modelo.</small>}
          </div>
        </div>
      )}
    </span>
  );
}

function ModelTag({ message, info }) {
  if (message.role !== 'assistant' || !message.model) return null;
  return (
    <span className="model-tag">
      {info?.name || message.model}{message.servedBy ? ` → ${message.servedBy}` : ''} · {message.providerName || message.providerID}
      {message.effort ? ` · esforço ${effortLabel(message.effort).toLowerCase()}` : ''}{message.web ? ' · internet' : ''}
    </span>
  );
}

export default function MessageItem({
  message, isLastAssistant, user, activeId, modelInfo, currentModel, models, favorites, sending,
  editing, editValue, onEditStart, onEditChange, onEditCancel, onEditSubmit,
  onCopy, onRegenerate, onBranch, onRemember, onUseVersion
}) {
  const versions = message.versions || [];
  const all = useMemo(() => {
    const { versions: _drop, ...current } = message;
    return [...versions, current];
  }, [message, versions]);
  const [viewIndex, setViewIndex] = useState(null);
  const [compare, setCompare] = useState(false);
  useEffect(() => { setViewIndex(null); }, [versions.length, message.id]);
  const shownIndex = viewIndex === null ? all.length - 1 : Math.min(viewIndex, all.length - 1);
  const shown = all[shownIndex];
  const isCurrent = shownIndex === all.length - 1;
  const info = shown.role === 'assistant' ? modelInfo(`${shown.providerID}::${shown.model}`) : null;
  const provisional = String(message.id).startsWith('local-') || String(message.id).startsWith('err-');

  return (
    <article className={`message-row ${message.role}`}>
      <div className={`message-avatar ${message.role === 'assistant' ? 'assistant-avatar' : 'user-avatar'}`}>
        {message.role === 'assistant' ? <Sparkles size={16} /> : <span>{(user.name || user.username).slice(0, 1).toUpperCase()}</span>}
      </div>
      <div className="message-content">
        <div className="message-meta">
          <strong>{message.role === 'assistant' ? 'Casa GPT' : 'Você'}</strong>
          <ModelTag message={shown} info={info} />
          {shown.role === 'assistant' && shown.webIgnored && <span className="effort-note" title="O modelo não aceita ferramentas; a resposta veio sem pesquisar na internet.">sem internet (modelo não aceita)</span>}
          {shown.role === 'assistant' && shown.effortIgnored && <span className="effort-note" title="O provedor recusou o esforço escolhido; a resposta veio no padrão do modelo.">esforço {effortLabel(shown.effortIgnored).toLowerCase()} não aceito</span>}
          {shown.createdAt && <span>{formatTime(shown.createdAt)}</span>}
          {all.length > 1 && (
            <span className="version-nav" aria-label="Versões da resposta">
              <button onClick={() => setViewIndex(Math.max(0, shownIndex - 1))} disabled={shownIndex === 0} aria-label="Versão anterior"><ChevronLeft size={13} /></button>
              <span>{shownIndex + 1}/{all.length}</span>
              <button onClick={() => setViewIndex(Math.min(all.length - 1, shownIndex + 1))} disabled={isCurrent} aria-label="Próxima versão"><ChevronRight size={13} /></button>
            </span>
          )}
        </div>

        {all.length > 1 && !isCurrent && (
          <div className="version-banner">Você está vendo uma versão anterior.
            <button onClick={() => onUseVersion(message.id, shownIndex)}>Usar esta versão</button>
            <button onClick={() => setViewIndex(null)}>Voltar à atual</button>
          </div>
        )}

        {compare && all.length > 1 ? (
          <div className="compare-grid" style={{ gridTemplateColumns: `repeat(${Math.min(all.length, 3)}, minmax(0, 1fr))` }}>
            {all.map((v, i) => (
              <div className="compare-col" key={v.id || i}>
                <div className="compare-head"><strong>{i + 1}/{all.length}</strong> <ModelTag message={v} info={modelInfo(`${v.providerID}::${v.model}`)} />{i === all.length - 1 && <em>atual</em>}</div>
                {v.error ? <div className="message-error"><AlertCircle size={14} /><span>{v.error}</span></div> : <MarkdownMessage content={v.text || ''} chatId={activeId} />}
                {i !== all.length - 1 && <button className="secondary-button small" onClick={() => onUseVersion(message.id, i)}>Usar esta</button>}
              </div>
            ))}
          </div>
        ) : (
          <>
            {shown.reasoning && <Reasoning text={shown.reasoning} />}
            {shown.steps?.length > 0 && <ToolSteps steps={shown.steps} />}
            {editing ? (
              <div className="edit-box">
                <textarea autoFocus value={editValue} onChange={e => onEditChange(e.target.value)} rows={Math.min(10, editValue.split('\n').length + 1)} />
                <div><button className="secondary-button" onClick={onEditCancel}>Cancelar</button><button className="primary-button" onClick={() => onEditSubmit(message)}>Enviar</button></div>
              </div>
            ) : shown.text ? <MarkdownMessage content={shown.text} chatId={activeId} /> : null}
            {shown.files?.length > 0 && (
              <div className="message-files">
                {shown.files.map((file, i) => file.kind === 'image' && file.stored && activeId
                  ? <a key={i} href={fileUrl(`/chats/${activeId}/files/${file.stored}`)} target="_blank" rel="noreferrer" className="message-image"><img src={fileUrl(`/chats/${activeId}/files/${file.stored}`)} alt={file.name} /></a>
                  : <span className="message-file" key={i} title={file.note || (file.ocr ? 'Texto reconhecido por OCR' : '')}>{fileIcon(file)}{file.name}{file.ocr && <span className="ocr-badge">OCR</span>}{file.note && <AlertCircle size={12} className="warn" />}</span>)}
              </div>
            )}
            {shown.stopped && <div className="message-note">Resposta interrompida.</div>}
            {shown.error && <div className="message-error"><AlertCircle size={14} /><span>{shown.error}</span></div>}
            {shown.error && shown.errorHint && <div className="message-hint">{shown.errorHint}</div>}
            {shown.error && isLastAssistant && !sending && !provisional && (() => {
              const alt = models.find(m => m.key === shown.suggest);
              return alt ? <button className="suggest-button" onClick={() => onRegenerate(alt.key)}><RotateCcw size={13} /> Tentar com {alt.name} ({alt.providerName}), que respondeu há pouco</button> : null;
            })()}
            {!shown.error && shown.adjusted && <div className="message-note" title="O Casa GPT encurtou a conversa para caber no limite deste modelo.">{shown.adjusted}</div>}
          </>
        )}

        {!editing && (
          <div className="message-actions">
            {shown.text && <button onClick={() => onCopy(shown.text)}><Clipboard size={13} /> Copiar</button>}
            {message.role === 'assistant' && shown.text && activeId && !provisional && isCurrent && <DownloadMenu chatId={activeId} messageId={message.id} text={shown.text} />}
            {message.role === 'user' && !sending && !provisional && <button onClick={() => onEditStart(message)}><Pencil size={13} /> Editar</button>}
            {message.role === 'user' && !provisional && message.text && <button onClick={() => onRemember(message.text)} title="Guardar na memória para as próximas conversas"><Brain size={13} /> Lembrar</button>}
            {isLastAssistant && !sending && !provisional && (
              <>
                <button onClick={() => onRegenerate()}><RotateCcw size={13} /> Refazer{currentModel && info?.key !== currentModel.key ? ` com ${currentModel.name}` : ''}</button>
                <RegenerateMenu models={models} favorites={favorites} currentKey={currentModel?.key} onPick={onRegenerate} />
              </>
            )}
            {all.length > 1 && <button onClick={() => setCompare(c => !c)} className={compare ? 'on' : ''}><Columns2 size={13} /> {compare ? 'Fechar comparação' : 'Comparar versões'}</button>}
            {!provisional && !sending && activeId && <button onClick={() => onBranch(message.id)} title="Abrir uma nova conversa a partir daqui, sem mexer nesta"><GitBranch size={13} /> Ramificar</button>}
            {message.role === 'assistant' && (shown.durationMs || shown.usage) && (
              <span className="message-stats">{shown.durationMs ? `${(shown.durationMs / 1000).toFixed(1)} s` : ''}{shown.usage?.total_tokens ? ` · ${shown.usage.total_tokens} tokens` : ''}</span>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
