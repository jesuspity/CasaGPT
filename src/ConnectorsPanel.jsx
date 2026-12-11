// Configurações → Conectores: liga o ChatGPT a serviços (Notion e outros servidores MCP).
import React, { useEffect, useState } from 'react';
import { CheckCircle2, LoaderCircle, Plug, Plus, Trash2, XCircle } from 'lucide-react';
import { api } from './api.js';

const EMPTY = { name: '', type: 'stdio', command: '', args: '', url: '', token: '', env: {}, enabled: true };

function Editor({ draft, presets, onCancel, onSaved, notify }) {
  const [form, setForm] = useState(draft);
  const [busy, setBusy] = useState(false);
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const preset = presets.find(p => p.id === form.presetId);
  function usePreset(id) {
    const p = presets.find(x => x.id === id);
    if (!p) return;
    set({ presetId: id, name: form.name || p.name, type: p.type, command: p.command || '', args: (p.args || []).join('\n'), url: p.url || '', env: Object.fromEntries((p.envNames || []).map(n => [n, ''])) });
  }
  async function save() {
    setBusy(true);
    try {
      const json = { name: form.name, type: form.type, enabled: form.enabled, command: form.command, args: form.args, url: form.url,
        // Campo de segredo deixado em branco ao editar = manter o valor salvo.
        env: Object.fromEntries(Object.entries(form.env || {}).map(([k, v]) => [k, form.id && !v && form.envSet?.[k] ? '__keep__' : v])), ...(form.token ? { token: form.token } : {}) };
      if (form.id) await api(`/connectors/${form.id}`, { method: 'PUT', json });
      else await api('/connectors', { method: 'POST', json });
      onSaved();
    } catch (error) { notify(error.message); } finally { setBusy(false); }
  }
  return (
    <div className="lib-editor">
      {!form.id && (
        <label className="field"><span>Modelo</span>
          <select className="text-input" value={form.presetId || ''} onChange={e => usePreset(e.target.value)}>
            <option value="">Escolha…</option>
            {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {preset?.help && <small className="muted">{preset.help}</small>}
        </label>
      )}
      <label className="field"><span>Nome</span><input className="text-input" value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} /></label>
      {form.type === 'stdio' ? (
        <>
          <label className="field"><span>Comando</span><input className="text-input mono" value={form.command} onChange={e => set({ command: e.target.value })} placeholder="npx" /></label>
          <label className="field"><span>Argumentos (um por linha)</span><textarea className="text-area mono" rows={3} value={form.args} onChange={e => set({ args: e.target.value })} /></label>
          <div className="field"><span>Variáveis de ambiente (segredos)</span>
            {Object.keys(form.env).map(name => (
              <div className="env-row" key={name}>
                <code>{name}</code>
                <input className="text-input" type="password" autoComplete="off" value={form.env[name]} onChange={e => set({ env: { ...form.env, [name]: e.target.value } })} placeholder={form.id && form.envSet?.[name] ? 'já definida (deixe para manter)' : 'valor'} />
              </div>
            ))}
            <button className="secondary-button" onClick={() => { const n = window.prompt('Nome da variável (MAIÚSCULAS e _):'); if (n) set({ env: { ...form.env, [n.trim()]: '' } }); }}><Plus size={13} /> Variável</button>
          </div>
        </>
      ) : (
        <>
          <label className="field"><span>Endereço (https)</span><input className="text-input mono" value={form.url} onChange={e => set({ url: e.target.value })} placeholder="https://servidor.exemplo.com/mcp" /></label>
          <label className="field"><span>Token de acesso (Bearer)</span><input className="text-input" type="password" autoComplete="off" value={form.token} onChange={e => set({ token: e.target.value })} placeholder={form.hasToken ? 'já definido (deixe para manter)' : 'opcional'} /></label>
        </>
      )}
      <label className="check-line"><input type="checkbox" checked={form.enabled} onChange={e => set({ enabled: e.target.checked })} /><span><strong>Disponível no chat</strong><small>Aparece o botão Conectores na barra de mensagem (só para administradores).</small></span></label>
      <div className="lib-editor-bar"><button className="secondary-button" onClick={onCancel}>Cancelar</button><button className="primary-button" onClick={save} disabled={busy}>Salvar conector</button></div>
    </div>
  );
}

export default function ConnectorsPanel({ notify, onChanged }) {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [tests, setTests] = useState({});
  async function load() { try { setData(await api('/connectors')); } catch (e) { notify(e.message); } }
  useEffect(() => { load(); }, []);
  const changed = async () => { await load(); onChanged?.(); };
  async function test(id) {
    setTests(t => ({ ...t, [id]: { busy: true } }));
    try { const r = await api(`/connectors/${id}/test`, { method: 'POST' }); setTests(t => ({ ...t, [id]: { ok: true, tools: r.tools } })); }
    catch (e) { setTests(t => ({ ...t, [id]: { ok: false, error: e.message } })); }
  }
  async function remove(c) {
    if (!window.confirm(`Excluir o conector “${c.name}”?`)) return;
    try { await api(`/connectors/${c.id}`, { method: 'DELETE' }); await changed(); } catch (e) { notify(e.message); }
  }
  if (!data) return <div className="settings-loading"><LoaderCircle size={18} className="spin" /> Carregando…</div>;
  if (editing) return <Editor draft={editing} presets={data.presets} notify={notify} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await changed(); }} />;
  return (
    <div className="lib-list">
      <div className="agent-settings-head"><strong>Conectores (MCP)</strong>
        <small>Deixam o <b>ChatGPT</b> usar serviços como o Notion durante a conversa. Ligue o botão <b>Conectores</b> na barra de mensagem quando quiser usá-los; só administradores veem esse botão. Cuidado: um conector com acesso de escrita pode alterar seus dados; o modelo é instruído a pedir confirmação antes de criar, editar ou apagar, mas dê ao serviço só as permissões necessárias (por exemplo, só leitura).</small></div>
      <div className="lib-actions"><button className="primary-button" onClick={() => setEditing({ ...EMPTY })}><Plus size={14} /> Novo conector</button></div>
      {data.connectors.map(c => {
        const t = tests[c.id];
        return (
          <div className="lib-item" key={c.id}>
            <span className="slash-badge"><Plug size={15} /></span>
            <div className="lib-text"><strong>{c.name}{!c.enabled && ' (desligado)'}</strong>
              <small>{c.type === 'http' ? c.url : `${c.command} ${c.args.join(' ')}`}</small>
              {t && !t.busy && (t.ok ? <small className="ok-text"><CheckCircle2 size={12} /> Conectou · {t.tools.length} ferramenta(s): {t.tools.slice(0, 6).join(', ')}{t.tools.length > 6 ? '…' : ''}</small> : <small className="err-text"><XCircle size={12} /> {t.error}</small>)}
            </div>
            <button className="secondary-button" onClick={() => test(c.id)} disabled={t?.busy}>{t?.busy ? <LoaderCircle size={13} className="spin" /> : null} Testar</button>
            <button className="secondary-button" onClick={() => setEditing({ ...c, args: c.args.join('\n'), env: Object.fromEntries(c.envNames.map(n => [n, ''])), token: '' })}>Editar</button>
            <button className="icon-button small" onClick={() => remove(c)} aria-label={`Excluir ${c.name}`}><Trash2 size={14} /></button>
          </div>
        );
      })}
      {!data.connectors.length && <div className="lib-empty">Nenhum conector. Escolha o modelo “Notion” para começar.</div>}
    </div>
  );
}
