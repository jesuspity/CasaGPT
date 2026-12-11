// Configurações → Erros: registro dos erros de modelos, do servidor e da interface (só administradores).
import React, { useEffect, useState } from 'react';
import { Download, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import { api, fileUrl } from './api.js';

const KIND_LABEL = { modelo: 'Modelo', servidor: 'Servidor', interface: 'Interface' };
const CATEGORY_LABEL = { context: 'tamanho', transient: 'passageiro', auth: 'chave/saldo', other: 'outro' };

export default function ErrorLogPanel({ notify }) {
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);

  async function load() {
    try { setData(await api(`/errors?limit=300&kind=${kind}&q=${encodeURIComponent(query.trim())}`)); } catch (error) { notify(error.message); }
  }
  useEffect(() => { const t = setTimeout(load, query ? 300 : 0); return () => clearTimeout(t); }, [kind, query]); // eslint-disable-line react-hooks/exhaustive-deps

  async function clear() {
    if (!window.confirm('Apagar todo o registro de erros? Isso não pode ser desfeito.')) return;
    try { await api('/errors', { method: 'DELETE' }); notify('Registro de erros apagado.'); load(); } catch (error) { notify(error.message); }
  }

  if (!data) return <div className="settings-loading"><LoaderCircle size={18} className="spin" /> Carregando…</div>;
  return (
    <div className="errorlog">
      <p className="settings-hint">Cada falha de modelo, do servidor ou da interface fica gravada em <code>{data.file}</code> (uma linha JSON por erro; chaves e senhas são mascaradas). Use para descobrir quais modelos falham mais e o que melhorar.</p>
      {data.summary?.length > 0 && (
        <div className="errorlog-summary">
          <strong>Modelos com mais falhas (7 dias)</strong>
          <ul>{data.summary.map(s => <li key={s.model}><span>{s.model}</span><span className="errorlog-count">{s.count}</span></li>)}</ul>
        </div>
      )}
      <div className="errorlog-bar">
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Tipo de erro">
          <option value="">Todos ({data.total})</option>
          <option value="modelo">Modelos</option>
          <option value="servidor">Servidor</option>
          <option value="interface">Interface</option>
        </select>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar (modelo, usuário, texto)…" />
        <button className="icon-button" onClick={load} title="Atualizar"><RefreshCw size={15} /></button>
        <a className="icon-button" href={fileUrl('/errors/download')} title="Baixar o registro (JSONL)"><Download size={15} /></a>
        <button className="icon-button" onClick={clear} title="Apagar o registro"><Trash2 size={15} /></button>
      </div>
      {!data.errors.length ? <p className="settings-hint">Nenhum erro registrado{kind || query ? ' com esse filtro' : ''}.</p> : (
        <ul className="errorlog-list">
          {data.errors.map((row, i) => (
            <li key={`${row.at}-${i}`} className={open === i ? 'open' : ''} onClick={() => setOpen(open === i ? null : i)}>
              <div className="errorlog-head">
                <span className={`errorlog-kind ${row.kind}`}>{KIND_LABEL[row.kind] || row.kind}</span>
                <span className="errorlog-when">{new Date(row.at).toLocaleString('pt-BR')}</span>
                {row.user && <span className="errorlog-user">{row.user}</span>}
                {row.model && <span className="errorlog-model">{row.provider} · {row.model}</span>}
                {row.category && <span className="errorlog-cat">{CATEGORY_LABEL[row.category] || row.category}</span>}
              </div>
              <div className="errorlog-msg">{row.message}</div>
              {open === i && (
                <div className="errorlog-detail">
                  {row.hint && <p><b>Explicação mostrada:</b> {row.hint}</p>}
                  {row.adjust && <p><b>Ajuste:</b> {row.adjust}</p>}
                  {row.attempts?.length > 0 && <p><b>Tentativas:</b> {row.attempts.map(a => `${CATEGORY_LABEL[a.kind] || a.kind}: ${a.message}`).join(' → ')}</p>}
                  {row.mode && <p><b>Modo:</b> {row.mode}{row.promptChars ? ` · pedido com ${row.promptChars.toLocaleString('pt-BR')} caracteres` : ''}</p>}
                  {row.route && <p><b>Rota:</b> {row.route}</p>}
                  {row.page && <p><b>Página:</b> {row.page}</p>}
                  {row.stack && <pre>{row.stack}</pre>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
