import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, RefreshCw, Search, Star } from 'lucide-react';

export default function ModelPicker({ status, selected, onSelect, favorites, onToggleFavorite, onRefresh, onOpenSettings, variant = 'top' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const models = status.models || [];
  const current = models.find(m => m.key === selected);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const close = event => { if (!wrapRef.current?.contains(event.target)) setOpen(false); };
    const esc = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const match = m => !term || m.name.toLowerCase().includes(term) || m.id.toLowerCase().includes(term) || m.providerName.toLowerCase().includes(term);
    const favs = models.filter(m => favorites.includes(m.key) && match(m));
    const byProvider = new Map();
    for (const m of models) {
      if (!match(m)) continue;
      if (!byProvider.has(m.providerID)) byProvider.set(m.providerID, { name: m.providerName, items: [] });
      byProvider.get(m.providerID).items.push(m);
    }
    const result = [];
    if (favs.length) result.push({ id: '__fav', name: '★ Favoritos', items: favs });
    for (const [id, group] of byProvider) result.push({ id, ...group });
    return result;
  }, [models, favorites, query]);

  const failing = (status.providers || []).filter(p => !p.ok);

  return (
    <div className={`model-select-wrap ${variant === 'composer' ? 'composer-picker' : ''}`} ref={wrapRef}>
      {variant === 'composer' ? (
        <button className="model-hint-button" onClick={() => setOpen(o => !o)} title="Trocar modelo">
          <span className={`model-status-dot ${current ? '' : 'off'}`} />
          <span className="model-hint-text">{current ? `${current.providerName} · ${current.name}` : 'Selecionar modelo'}</span>
          <ChevronDown size={13} />
        </button>
      ) : (
        <button className="model-select" onClick={() => setOpen(o => !o)} title={current ? `${current.providerName} · ${current.id}` : ''}>
          <span className={`model-status-dot ${models.length ? '' : 'off'}`} />
          <span className="model-select-label">
            <strong>{current?.name || (status.loading ? 'Carregando modelos…' : models.length ? 'Selecionar modelo' : 'Nenhum modelo')}</strong>
            {current && <small>{current.providerName}</small>}
          </span>
          <ChevronDown size={14} />
        </button>
      )}
      {open && (
        <div className={`model-menu ${variant === 'composer' ? 'model-menu-up' : ''}`}>
          <div className="model-search">
            <Search size={14} />
            <input ref={inputRef} value={query} onChange={e => setQuery(e.target.value)} placeholder={`Buscar entre ${models.length} modelos`} />
            <button className="icon-button small" title="Atualizar lista de modelos" onClick={onRefresh}><RefreshCw size={13} className={status.loading ? 'spin' : ''} /></button>
          </div>
          <div className="model-menu-scroll">
            {groups.map(group => (
              <div key={group.id} className="model-group">
                <div className="model-menu-title">{group.name} <span>{group.items.length}</span></div>
                {group.items.map(model => (
                  <div key={`${group.id}-${model.key}`} className={`model-option ${selected === model.key ? 'selected' : ''}`}>
                    <button className="model-option-main" onClick={() => { onSelect(model.key); setOpen(false); setQuery(''); }}>
                      <span>
                        <strong>{model.name}</strong>
                        <small>{group.id === '__fav' ? `${model.providerName} · ` : ''}{model.id}{model.context ? ` · ${Math.round(model.context / 1000)}k ctx` : ''}{model.free ? ' · grátis' : ''}</small>
                      </span>
                      {selected === model.key && <Check size={15} />}
                    </button>
                    <button className={`fav-button ${favorites.includes(model.key) ? 'on' : ''}`} onClick={() => onToggleFavorite(model.key)} title="Favoritar">
                      <Star size={13} fill={favorites.includes(model.key) ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                ))}
              </div>
            ))}
            {!groups.length && <div className="model-menu-empty">{models.length ? 'Nenhum modelo encontrado.' : 'Nenhum modelo disponível. Ative um provedor nas configurações.'}</div>}
          </div>
          {failing.length > 0 && (
            <div className="model-menu-errors">
              {failing.map(p => <div key={p.id}><AlertCircle size={12} /> <strong>{p.name}:</strong> {p.error}</div>)}
            </div>
          )}
          <button className="model-menu-footer" onClick={() => { setOpen(false); onOpenSettings(); }}>Gerenciar provedores e chaves…</button>
        </div>
      )}
    </div>
  );
}
