import React, { useEffect, useRef, useState } from 'react';
import {
  Brain, ChevronDown, ChevronRight, Download, File, FileImage, FileText, FileSpreadsheet, FileArchive, FileCode, Presentation, X
} from 'lucide-react';
import { extractCodeBlocks } from './codefiles.js';
import { fileUrl } from './api.js';

export function storage(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
export function store(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

export function fileIcon(file) {
  const mime = file.type || file.mime || '';
  const name = String(file.name || '').toLowerCase();
  if (mime.startsWith('image/') || file.kind === 'image') return <FileImage size={15} />;
  if (file.kind === 'sheet' || /\.(xlsx?|xlsm|ods|csv|tsv|numbers)$/.test(name)) return <FileSpreadsheet size={15} />;
  if (/\.(pptx?|odp|key)$/.test(name)) return <Presentation size={15} />;
  if (file.kind === 'zip' || name.endsWith('.zip')) return <FileArchive size={15} />;
  if (mime.includes('pdf') || mime.startsWith('text/') || ['text', 'pdf', 'office', 'doc'].includes(file.kind) || /\.(docx?|odt|rtf|pdf|txt|md)$/.test(name)) return <FileText size={15} />;
  return <File size={15} />;
}

const DOWNLOADS = [
  { format: 'docx', label: 'Word (.docx)', icon: FileText },
  { format: 'odt', label: 'LibreOffice Writer (.odt)', icon: FileText },
  { format: 'pdf', label: 'PDF', icon: FileText },
  { format: 'xlsx', label: 'Excel (.xlsx)', icon: FileSpreadsheet, needs: 'table' },
  { format: 'ods', label: 'LibreOffice Calc (.ods)', icon: FileSpreadsheet, needs: 'table' },
  { format: 'pptx', label: 'PowerPoint (.pptx)', icon: Presentation },
  { format: 'odp', label: 'LibreOffice Impress (.odp)', icon: Presentation },
  { format: 'md', label: 'Markdown (.md)', icon: FileCode },
  { format: 'zip', label: 'Códigos (.zip)', icon: FileArchive, needs: 'code' }
];

/** Menu "Baixar" de uma resposta (messageId) ou da conversa inteira. */
export function DownloadMenu({ chatId, messageId, text, texts, compact }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const all = texts || [text || ''];
  const hasCode = all.some(t => extractCodeBlocks(t).some(b => b.code.trim()));
  const hasTable = all.some(t => /^\s*\|.*\|\s*$/m.test(t) && /^\s*\|?\s*:?-{3,}/m.test(t));
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  if (!chatId) return null;
  const items = DOWNLOADS.filter(d => !d.needs || (d.needs === 'code' ? hasCode : hasTable));
  return (
    <span className={`download-menu ${compact ? 'compact' : ''}`} ref={ref}>
      {compact
        ? <button className="icon-button" onClick={() => setOpen(o => !o)} title="Baixar conversa"><Download size={17} /></button>
        : <button onClick={() => setOpen(o => !o)}><Download size={13} /> Baixar <ChevronDown size={12} /></button>}
      {open && (
        <div className="download-dropdown">
          <div className="download-title">{messageId ? 'Baixar esta resposta como' : 'Baixar a conversa como'}</div>
          {items.map(({ format, label, icon: Icon }) => (
            <a key={format} href={fileUrl(`/chats/${chatId}/download?format=${format}${messageId ? `&message=${encodeURIComponent(messageId)}` : ''}`)} onClick={() => setOpen(false)}>
              <Icon size={14} /> {format === 'zip' && !messageId ? 'Projeto com todos os códigos (.zip)' : label}
            </a>
          ))}
        </div>
      )}
    </span>
  );
}

export function Reasoning({ text, live }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <div className={`reasoning ${open ? 'open' : ''}`}>
      <button onClick={() => setOpen(o => !o)}>
        <Brain size={13} /> {live ? 'Raciocinando…' : 'Raciocínio do modelo'} {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && <div className="reasoning-text">{text}</div>}
    </div>
  );
}

/** Janela de diálogo padrão (fecha com Esc ou clicando fora). */
export function Dialog({ title, subtitle, icon: Icon, onClose, children, footer, wide = false }) {
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div className="settings-header">
          {Icon && <div className="modal-icon"><Icon size={18} /></div>}
          <div><h2>{title}</h2>{subtitle && <small>{subtitle}</small>}</div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="settings-footer">{footer}</div>}
      </div>
    </div>
  );
}
