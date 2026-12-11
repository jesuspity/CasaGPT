import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Cloud, HardDrive, RefreshCw, Search, Star } from 'lucide-react';
import { TIERS, tierOf } from './modelTiers.js';
import { api } from './api.js';

const load = () => { try { return JSON.parse(localStorage.getItem('casa-gpt-model-filters') || '{}'); } catch { return {}; } };

export default function ModelPicker({ status, selected, onSelect, favorites, onToggleFavorite, onRefresh, onOpenSettings, variant = 'top', canTest = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(() => ({ where: 'all', tier: 'all', provider: 'all', hideBroken: true, ...load() }));
  const [testing, setTesting] = useState(null);
  const setFilter = patch => setFilters(f => { const next = { ...f, ...patch }; try { localStorage.setItem('casa-gpt-model-filters', JSON.stringify(next)); } catch { /* sem armazenamento */ } return next; });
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
    const match = m => (!term || m.name.toLowerCase().includes(term) || m.id.toLowerCase().includes(term) || m.providerName.toLowerCase().includes(term))
      && (filters.where === 'all' || (filters.where === 'local') === Boolean(m.local))
      && (filters.tier === 'all' || tierOf(m) === filters.tier)
      && (filters.provider === 'all' || m.providerID === filters.provider)
      && !(filters.hideBroken && m.health?.status === 'broken' && m.key !== selected);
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
  }, [models, favorites, query, filters, selected]);
  const brokenCount = models.filter(m => m.health?.status === 'broken' && m.key !== selected).length;

  useEffect(() => {
    if (!testing?.running) return undefined;
    const timer = setInterval(async () => {
      try { const j = await api('/models/test'); setTesting(j); if (!j.running) { clearInterval(timer); onRefresh(); } } catch (e) { clearInterval(timer); setTesting(t => ({ ...t, running: false, error: e.message })); }
    }, 3000);
    return () => clearInterval(timer);
  }, [testing?.running]); // eslint-disable-line react-hooks/exhaustive-deps
  async function startTest() { try { setTesting(await api('/models/test', { method: 'POST' })); } catch (e) { setTesting({ running: false, error: e.message }); } }
  const providersList = useMemo(() => [...new Map(models.map(m => [m.providerID, m.providerName]))], [models]);
  const hasLocal = models.some(m => m.local);
  const filtered = filters.where !== 'all' || filters.tier !== 'all' || filters.provider !== 'all';
  const shown = groups.reduce((n, g) => n + (g.id === '__fav' ? 0 : g.items.length), 0);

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
          <div className="model-filters">
            <div className="seg" role="group" aria-label="Onde roda">
              {[['all', 'Todos'], ['local', 'Local'], ['remote', 'Remoto']].map(([id, label]) => (
                <button key={id} className={filters.where === id ? 'on' : ''} onClick={() => setFilter({ where: id })} title={id === 'local' ? 'Servidores neste computador ou na sua rede (Ollama, FreeLLM API…)' : id === 'remote' ? 'Serviços na internet (ChatGPT, Groq, Gemini…)' : ''}>
                  {id === 'local' ? <HardDrive size={11} /> : id === 'remote' ? <Cloud size={11} /> : null}{label}
                </button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Nível de inteligência" title="Nível estimado pelo nome do modelo">
              <button className={filters.tier === 'all' ? 'on' : ''} onClick={() => setFilter({ tier: 'all' })}>Qualquer nível</button>
              {TIERS.map(t => <button key={t.id} className={filters.tier === t.id ? 'on' : ''} onClick={() => setFilter({ tier: t.id })} title={t.hint}>{t.label}</button>)}
            </div>
            <select value={filters.provider} onChange={e => setFilter({ provider: e.target.value })} aria-label="Provedor">
              <option value="all">Todos os provedores</option>
              {providersList.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <label className="hide-broken"><input type="checkbox" checked={filters.hideBroken} onChange={e => setFilter({ hideBroken: e.target.checked })} /> Ocultar modelos com falha{brokenCount ? ` (${brokenCount})` : ''}</label>
            {filtered && <div className="filter-count">{shown} modelo(s) <button onClick={() => setFilter({ where: 'all', tier: 'all', provider: 'all' })}>limpar filtros</button></div>}
          </div>
          <div className="model-menu-scroll">
            {groups.map(group => (
              <div key={group.id} className="model-group">
                <div className="model-menu-title">{group.name} <span>{group.items.length}</span></div>
                {group.items.map(model => (
                  <div key={`${group.id}-${model.key}`} className={`model-option ${selected === model.key ? 'selected' : ''}`}>
                    <button className="model-option-main" onClick={() => { onSelect(model.key); setOpen(false); setQuery(''); }}>
                      <span>
                        <span className="model-title"><strong>{model.name}</strong> <em className={`tier-badge ${tierOf(model)}`}>{TIERS.find(t => t.id === tierOf(model)).label}</em>{model.local ? <em className="tier-badge local">local</em> : null}{model.health?.status === 'broken' ? <em className="tier-badge broken" title={`Falhou: ${model.health.reason}`}>com falha</em> : model.health?.status === 'limited' ? <em className="tier-badge limited" title={`Instável ou no limite de uso: ${model.health.reason}`}>instável</em> : model.health?.status === 'ok' ? <em className="tier-badge okay" title="Respondeu ao teste ou à última conversa">✓</em> : null}</span>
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
            {!groups.length && <div className="model-menu-empty">{models.length ? 'Nenhum modelo com esses filtros.' : 'Nenhum modelo disponível. Ative um provedor nas configurações.'}</div>}
          </div>
          {failing.length > 0 && (
            <div className="model-menu-errors">
              {failing.map(p => <div key={p.id}><AlertCircle size={12} /> <strong>{p.name}:</strong> {p.error}</div>)}
            </div>
          )}
          {canTest && (
            <button className="model-menu-footer" disabled={testing?.running} onClick={startTest} title="Manda uma mensagem curta a cada modelo (exceto ChatGPT) e esconde os que falham. Leva alguns minutos e pode gastar um pouco de cota dos provedores.">
              {testing?.running ? `Testando… ${testing.done}/${testing.total}` : testing?.finishedAt ? `Teste concluído: ${testing.ok} ok · ${testing.broken} com falha · ${testing.limited} instáveis. Testar de novo` : 'Testar todos os modelos…'}
            </button>
          )}
          <button className="model-menu-footer" onClick={() => { setOpen(false); onOpenSettings(); }}>Gerenciar provedores e chaves…</button>
        </div>
      )}
    </div>
  );
}
