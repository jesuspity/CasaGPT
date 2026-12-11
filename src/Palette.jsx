import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from './api.js';

const norm = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Paleta de comandos (Ctrl/⌘ + K): ações, projetos, modelos e conversas num só lugar. */
export default function Palette({ actions, projects, models, chats, onOpenChat, onOpenProject, onUseModel, onClose }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState([]);
  const [index, setIndex] = useState(0);
  const listRef = useRef(null);

  // Busca também no conteúdo das conversas (no servidor).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) { setFound([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => {
      api(`/chats?q=${encodeURIComponent(q)}`).then(d => { if (alive) setFound(d.chats.slice(0, 8)); }).catch(() => {});
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [query]);

  const items = useMemo(() => {
    const q = norm(query.trim());
    const match = text => !q || norm(text).includes(q);
    const out = [];
    for (const a of actions) if (match(`${a.label} ${a.keywords || ''}`)) out.push({ group: 'Ações', ...a });
    for (const p of projects) if (match(`projeto ${p.name}`)) out.push({ group: 'Projetos', label: `Abrir projeto: ${p.name}`, hint: p.chatCount ? `${p.chatCount} conversas` : '', run: () => onOpenProject(p) });
    if (q) {
      for (const m of models.filter(m => match(`${m.name} ${m.providerName} ${m.id}`)).slice(0, 8)) out.push({ group: 'Modelos', label: `Usar modelo: ${m.name}`, hint: m.providerName, run: () => onUseModel(m) });
    }
    const seen = new Set();
    for (const c of [...chats.filter(c => match(c.title)), ...found]) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ group: 'Conversas', label: c.title, hint: c.snippet || '', run: () => onOpenChat(c.id) });
      if (seen.size >= 10) break;
    }
    return out;
  }, [query, actions, projects, models, chats, found, onOpenChat, onOpenProject, onUseModel]);

  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => { listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }); }, [index]);

  function run(item) { onClose(); setTimeout(() => item?.run?.(), 0); }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setIndex(i => Math.min(i + 1, items.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex(i => Math.max(i - 1, 0)); }
    else if (event.key === 'Enter') { event.preventDefault(); run(items[index]); }
    else if (event.key === 'Escape') { event.preventDefault(); onClose(); }
  }

  let lastGroup = '';
  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-label="Paleta de comandos">
        <div className="palette-input"><Search size={16} /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown} placeholder="Digite um comando, projeto, modelo ou conversa…" /></div>
        <div className="palette-list" ref={listRef}>
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? <div className="palette-group">{item.group}</div> : null;
            lastGroup = item.group;
            return (
              <React.Fragment key={`${item.group}-${i}`}>
                {header}
                <button className={`palette-item ${i === index ? 'active' : ''}`} onMouseEnter={() => setIndex(i)} onClick={() => run(item)}>
                  <span className="palette-label">{item.label}</span>
                  {item.hint && <small>{item.hint}</small>}
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </button>
              </React.Fragment>
            );
          })}
          {!items.length && <div className="palette-empty">Nada encontrado.</div>}
        </div>
        <div className="palette-foot"><span>↑↓ navegar</span><span>Enter abrir</span><span>Esc fechar</span></div>
      </div>
    </div>
  );
}
