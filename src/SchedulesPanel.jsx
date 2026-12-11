// Configurações → Agendamentos: tarefas que rodam sozinhas e guardam o resultado numa conversa nova.
import React, { useEffect, useState } from 'react';
import { CalendarClock, LoaderCircle, Play, Plus, Trash2 } from 'lucide-react';
import { api } from './api.js';

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const EMPTY = { name: '', prompt: '', model: '', kind: 'daily', time: '08:00', days: [1, 2, 3, 4, 5], everyMinutes: 60, web: true, research: false, enabled: true };

export function describe(t) {
  if (t.kind === 'interval') return `A cada ${t.everyMinutes} min`;
  if (t.kind === 'weekly') return `${t.days.map(d => DAYS[d]).join(', ')} às ${t.time}`;
  return `Todo dia às ${t.time}`;
}
const when = ms => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

function Editor({ draft, models, onCancel, onSaved, notify }) {
  const [form, setForm] = useState(draft.model ? draft : { ...draft, model: models[0]?.key || '' });
  const [busy, setBusy] = useState(false);
  const set = patch => setForm(f => ({ ...f, ...patch }));
  async function save() {
    setBusy(true);
    try {
      const json = { name: form.name, prompt: form.prompt, model: form.model, kind: form.kind, time: form.time, days: form.days, everyMinutes: Number(form.everyMinutes), web: form.web, research: form.research, enabled: form.enabled };
      if (form.id) await api(`/schedules/${form.id}`, { method: 'PUT', json }); else await api('/schedules', { method: 'POST', json });
      onSaved();
    } catch (error) { notify(error.message); } finally { setBusy(false); }
  }
  return (
    <div className="lib-editor">
      <label className="field"><span>Nome</span><input className="text-input" value={form.name} maxLength={80} onChange={e => set({ name: e.target.value })} placeholder="Resumo das notícias de energia" /></label>
      <label className="field"><span>Pedido</span><textarea className="text-area" rows={5} value={form.prompt} onChange={e => set({ prompt: e.target.value })} placeholder="Pesquise as principais notícias de hoje sobre energia solar no Brasil e resuma em 10 tópicos com links." /></label>
      <label className="field"><span>Modelo</span>
        <select className="text-input" value={form.model} onChange={e => set({ model: e.target.value })}>{models.map(m => <option key={m.key} value={m.key}>{m.providerName} · {m.name}</option>)}</select>
      </label>
      <div className="field-row">
        <label className="field"><span>Repetir</span>
          <select className="text-input" value={form.kind} onChange={e => set({ kind: e.target.value })}>
            <option value="daily">Todo dia</option><option value="weekly">Em dias da semana</option><option value="interval">A cada N minutos</option>
          </select>
        </label>
        {form.kind === 'interval'
          ? <label className="field"><span>Minutos (mínimo 15)</span><input className="text-input" type="number" min="15" value={form.everyMinutes} onChange={e => set({ everyMinutes: e.target.value })} /></label>
          : <label className="field"><span>Horário</span><input className="text-input" type="time" value={form.time} onChange={e => set({ time: e.target.value })} /></label>}
      </div>
      {form.kind === 'weekly' && (
        <div className="chips">{DAYS.map((d, i) => <button type="button" key={d} className={`chip ${form.days.includes(i) ? 'on' : ''}`} onClick={() => set({ days: form.days.includes(i) ? form.days.filter(x => x !== i) : [...form.days, i] })}>{d}</button>)}</div>
      )}
      <label className="check-line"><input type="checkbox" checked={form.web} onChange={e => set({ web: e.target.checked })} /><span><strong>Usar a internet</strong><small>O modelo pode pesquisar e ler páginas.</small></span></label>
      <label className="check-line"><input type="checkbox" checked={form.research} onChange={e => set({ research: e.target.checked })} /><span><strong>Pesquisa profunda</strong><small>Relatório com fontes (demora mais).</small></span></label>
      <label className="check-line"><input type="checkbox" checked={form.enabled} onChange={e => set({ enabled: e.target.checked })} /><span><strong>Ativa</strong></span></label>
      <div className="lib-editor-bar"><button className="secondary-button" onClick={onCancel}>Cancelar</button><button className="primary-button" onClick={save} disabled={busy}>Salvar tarefa</button></div>
    </div>
  );
}

export default function SchedulesPanel({ models, notify, onOpenChat }) {
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null);
  const [running, setRunning] = useState('');
  async function load() { try { setList((await api('/schedules')).schedules); } catch (e) { notify(e.message); } }
  useEffect(() => { load(); }, []);
  async function run(t) {
    setRunning(t.id);
    try { const r = await api(`/schedules/${t.id}/run`, { method: 'POST' }); notify(r.ok ? 'Tarefa executada: o resultado está numa conversa nova.' : `A tarefa falhou: ${r.error}`); await load(); }
    catch (e) { notify(e.message); } finally { setRunning(''); }
  }
  async function toggle(t) { try { await api(`/schedules/${t.id}`, { method: 'PUT', json: { enabled: !t.enabled } }); await load(); } catch (e) { notify(e.message); } }
  async function remove(t) { if (!window.confirm(`Excluir a tarefa “${t.name}”?`)) return; try { await api(`/schedules/${t.id}`, { method: 'DELETE' }); await load(); } catch (e) { notify(e.message); } }
  if (!list) return <div className="settings-loading"><LoaderCircle size={18} className="spin" /> Carregando…</div>;
  if (editing) return <Editor draft={editing} models={models} notify={notify} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />;
  return (
    <div className="lib-list">
      <div className="agent-settings-head"><strong>Tarefas agendadas</strong>
        <small>Rodam sozinhas no horário escolhido (o programa precisa estar aberto; se estava fechado, a tarefa atrasada roda ao abrir) e guardam o resultado numa conversa nova com a etiqueta <b>agendada</b>. Só conversa: sem Modo Agente e sem conectores, porque ninguém está presente para aprovar alterações.</small></div>
      <div className="lib-actions"><button className="primary-button" onClick={() => setEditing({ ...EMPTY })} disabled={!models.length}><Plus size={14} /> Nova tarefa</button></div>
      {list.map(t => (
        <div className="lib-item" key={t.id}>
          <span className="slash-badge"><CalendarClock size={15} /></span>
          <div className="lib-text"><strong>{t.name}{!t.enabled && ' (pausada)'}</strong>
            <small>{describe(t)} · próxima: {t.enabled ? when(t.nextRunAt) : '—'}</small>
            {t.lastRunAt && <small className={t.lastStatus === 'ok' ? 'ok-text' : 'err-text'}>Última: {when(t.lastRunAt)} · {t.lastStatus === 'ok' ? 'ok' : t.lastStatus}{t.lastChatId && onOpenChat ? <> · <button className="link-button" onClick={() => onOpenChat(t.lastChatId)}>abrir conversa</button></> : null}</small>}
          </div>
          <button className="secondary-button" onClick={() => run(t)} disabled={running === t.id}>{running === t.id ? <LoaderCircle size={13} className="spin" /> : <Play size={13} />} Rodar agora</button>
          <button className="secondary-button" onClick={() => toggle(t)}>{t.enabled ? 'Pausar' : 'Ativar'}</button>
          <button className="secondary-button" onClick={() => setEditing(t)}>Editar</button>
          <button className="icon-button small" onClick={() => remove(t)} aria-label={`Excluir ${t.name}`}><Trash2 size={14} /></button>
        </div>
      ))}
      {!list.length && <div className="lib-empty">Nenhuma tarefa. Exemplo: “todo dia às 8h, resuma as notícias de energia solar”.</div>}
    </div>
  );
}
