// Biblioteca: assistentes, skills (SKILL.md) e modelos prontos.
import React, { useEffect, useRef, useState } from 'react';
import { Bot, Download, LoaderCircle, Plus, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react';
import { Dialog } from './common.jsx';
import { api } from './api.js';
import { PROJECT_COLORS } from './ProjectModal.jsx';

function SkillEditor({ skill, onCancel, onSaved, notify }) {
  const [name, setName] = useState(skill.name || '');
  const [description, setDescription] = useState(skill.description || '');
  const [body, setBody] = useState(skill.body || '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const json = { name, description, body };
      const { skill: saved } = skill.id ? await api(`/skills/${skill.id}`, { method: 'PUT', json }) : await api('/skills', { method: 'POST', json });
      onSaved(saved);
    } catch (error) { notify(error.message); } finally { setBusy(false); }
  }
  return (
    <div className="lib-editor">
      <label className="field"><span>Comando</span>
        <div className="slash-input"><b>/</b><input className="text-input" value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="resumo-de-livro" /></div>
        <small className="muted">Você chama a skill digitando /{name || 'nome'} na mensagem.</small>
      </label>
      <label className="field"><span>Descrição (quando usar)</span><input className="text-input" value={description} maxLength={600} onChange={e => setDescription(e.target.value)} placeholder="Resume livros em ideias-chave e aplicações práticas" /></label>
      <label className="field"><span>Instruções (Markdown)</span>
        <textarea className="text-area mono" rows={12} value={body} onChange={e => setBody(e.target.value)} placeholder={'# Como fazer\n\n- Passo 1…\n- Passo 2…'} />
      </label>
      <div className="lib-editor-bar"><button className="secondary-button" onClick={onCancel}>Cancelar</button><button className="primary-button" onClick={save} disabled={busy}>Salvar skill</button></div>
    </div>
  );
}

function AssistantEditor({ assistant, skills, models, onCancel, onSaved, notify }) {
  const [form, setForm] = useState({ name: '', description: '', instructions: '', color: '', model: '', skillIds: [], ...assistant });
  const [busy, setBusy] = useState(false);
  const set = patch => setForm(f => ({ ...f, ...patch }));
  async function save() {
    setBusy(true);
    try {
      const json = { name: form.name, description: form.description, instructions: form.instructions, color: form.color, model: form.model, skillIds: form.skillIds };
      const { assistant: saved } = form.id ? await api(`/assistants/${form.id}`, { method: 'PUT', json }) : await api('/assistants', { method: 'POST', json });
      onSaved(saved);
    } catch (error) { notify(error.message); } finally { setBusy(false); }
  }
  return (
    <div className="lib-editor">
      <label className="field"><span>Nome</span><input className="text-input" value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} placeholder="Engenheiro eletricista" /></label>
      <label className="field"><span>Descrição</span><input className="text-input" value={form.description} maxLength={300} onChange={e => set({ description: e.target.value })} placeholder="Para que serve" /></label>
      <div className="field"><span>Cor</span>
        <div className="color-row">{PROJECT_COLORS.map(c => <button key={c || 'none'} className={`project-dot big ${c} ${form.color === c ? 'on' : ''}`} onClick={() => set({ color: c })} aria-label={c || 'sem cor'} />)}</div>
      </div>
      <label className="field"><span>Instruções</span>
        <textarea className="text-area" rows={7} value={form.instructions} onChange={e => set({ instructions: e.target.value })} placeholder="Como o assistente deve se comportar em toda a conversa." />
      </label>
      <label className="field"><span>Modelo preferido (opcional)</span>
        <select className="text-input" value={form.model} onChange={e => set({ model: e.target.value })}>
          <option value="">O que estiver escolhido</option>
          {models.map(m => <option key={m.key} value={m.key}>{m.name} · {m.providerName}</option>)}
        </select>
      </label>
      <div className="field"><span>Skills sempre ativas neste assistente</span>
        <div className="skill-checks">
          {skills.map(s => (
            <label key={s.id} className="check-row"><input type="checkbox" checked={form.skillIds.includes(s.id)}
              onChange={e => set({ skillIds: e.target.checked ? [...form.skillIds, s.id] : form.skillIds.filter(x => x !== s.id) })} /> <b>/{s.name}</b> <small className="muted">{s.description}</small></label>
          ))}
          {!skills.length && <small className="muted">Você ainda não tem skills. Crie ou importe na aba Skills.</small>}
        </div>
      </div>
      <div className="lib-editor-bar"><button className="secondary-button" onClick={onCancel}>Cancelar</button><button className="primary-button" onClick={save} disabled={busy}>Salvar assistente</button></div>
    </div>
  );
}

export default function LibraryModal({ models, onClose, onChanged, onUseAssistant, notify, initialTab = 'assistants' }) {
  const [tab, setTab] = useState(initialTab);
  const [data, setData] = useState({ skills: [], assistants: [], templates: { skills: [], assistants: [] } });
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // { kind, item }
  const [busy, setBusy] = useState('');
  const fileInput = useRef(null);

  async function load() {
    try { setData(await api('/library')); } catch (error) { notify(error.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  const changed = async () => { await load(); onChanged(); };

  async function importFiles(list) {
    const files = Array.from(list || []);
    if (!files.length) return;
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    setBusy('import');
    try {
      const result = await api('/skills-import', { method: 'POST', body: form });
      const names = result.imported.map(i => `/${i.name}${i.updated ? ' (atualizada)' : ''}`).join(', ');
      notify(result.imported.length ? `Importadas: ${names}${result.skipped.length ? ` · ${result.skipped.length} ignorada(s)` : ''}` : `Nada importado: ${result.skipped.map(s => `${s.name}: ${s.reason}`).join('; ')}`);
      await changed();
    } catch (error) { notify(error.message); } finally { setBusy(''); if (fileInput.current) fileInput.current.value = ''; }
  }
  async function install(kind, id) {
    setBusy(`${kind}-${id}`);
    try { await api('/library/install', { method: 'POST', json: { kind, id } }); notify('Adicionado à sua biblioteca.'); await changed(); } catch (error) { notify(error.message); } finally { setBusy(''); }
  }
  async function remove(kind, item) {
    const label = kind === 'skill' ? `a skill /${item.name}` : `o assistente “${item.name}”`;
    if (!window.confirm(`Excluir ${label}?`)) return;
    try { await api(`/${kind === 'skill' ? 'skills' : 'assistants'}/${item.id}`, { method: 'DELETE' }); await changed(); } catch (error) { notify(error.message); }
  }

  const tabs = [['assistants', 'Assistentes', data.assistants.length], ['skills', 'Skills', data.skills.length], ['templates', 'Modelos prontos', null]];
  return (
    <Dialog title="Assistentes e skills" subtitle="Perfis e instruções reutilizáveis para as suas conversas" icon={Wand2} onClose={onClose} wide>
      <div className="view-tabs lib-tabs">
        {tabs.map(([id, label, count]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => { setTab(id); setEditing(null); }}>{label}{count !== null && <em>{count}</em>}</button>)}
      </div>
      {loading ? <div className="muted"><LoaderCircle size={14} className="spin" /> Carregando…</div> : editing ? (
        editing.kind === 'skill'
          ? <SkillEditor skill={editing.item} notify={notify} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await changed(); }} />
          : <AssistantEditor assistant={editing.item} skills={data.skills} models={models} notify={notify} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await changed(); }} />
      ) : tab === 'assistants' ? (
        <div className="lib-list">
          <div className="lib-actions"><button className="primary-button" onClick={() => setEditing({ kind: 'assistant', item: {} })}><Plus size={14} /> Novo assistente</button></div>
          {data.assistants.map(a => (
            <div className="lib-item" key={a.id}>
              <span className={`project-dot big ${a.color}`} />
              <div className="lib-text"><strong>{a.name}</strong><small>{a.description || a.instructions.slice(0, 120)}</small>
                {a.skillIds.length > 0 && <small className="muted">Skills: {a.skillIds.map(id => data.skills.find(s => s.id === id)).filter(Boolean).map(s => `/${s.name}`).join(' ')}</small>}</div>
              <button className="secondary-button" onClick={() => { onUseAssistant(a); onClose(); }}><Bot size={13} /> Conversar</button>
              <button className="secondary-button" onClick={() => setEditing({ kind: 'assistant', item: a })}>Editar</button>
              <button className="icon-button small" onClick={() => remove('assistant', a)} aria-label={`Excluir ${a.name}`}><Trash2 size={14} /></button>
            </div>
          ))}
          {!data.assistants.length && <div className="lib-empty">Nenhum assistente ainda. Crie o seu ou adicione um em <button className="link-button" onClick={() => setTab('templates')}>Modelos prontos</button>.</div>}
        </div>
      ) : tab === 'skills' ? (
        <div className="lib-list">
          <div className="lib-actions">
            <button className="primary-button" onClick={() => setEditing({ kind: 'skill', item: {} })}><Plus size={14} /> Nova skill</button>
            <input ref={fileInput} type="file" multiple hidden accept=".md,.markdown,.txt,.zip" onChange={e => importFiles(e.target.files)} />
            <button className="secondary-button" onClick={() => fileInput.current?.click()} disabled={busy === 'import'}>{busy === 'import' ? <LoaderCircle size={14} className="spin" /> : <Upload size={14} />} Importar SKILL.md ou .zip</button>
          </div>
          <small className="muted">Skills usam o formato SKILL.md (cabeçalho com <code>name</code> e <code>description</code>, depois as instruções). Chame uma com <b>/nome</b> na mensagem, ou ligue-a a um assistente. Arquivos de código ou scripts de dentro de um .zip não são executados; só os textos .md/.txt da pasta acompanham a skill.</small>
          {data.skills.map(s => (
            <div className="lib-item" key={s.id}>
              <span className="slash-badge">/</span>
              <div className="lib-text"><strong>/{s.name}</strong><small>{s.description || 'Sem descrição'}</small></div>
              <button className="secondary-button" onClick={() => setEditing({ kind: 'skill', item: s })}>Editar</button>
              <button className="icon-button small" onClick={() => remove('skill', s)} aria-label={`Excluir ${s.name}`}><Trash2 size={14} /></button>
            </div>
          ))}
          {!data.skills.length && <div className="lib-empty">Nenhuma skill ainda. Importe as suas ou adicione modelos prontos.</div>}
        </div>
      ) : (
        <div className="lib-list">
          <h4 className="lib-sub">Assistentes</h4>
          {data.templates.assistants.map(t => (
            <div className="lib-item" key={t.id}>
              <span className={`project-dot big ${t.color}`} />
              <div className="lib-text"><strong>{t.name}</strong><small>{t.description}</small><small className="muted">Inclui: {t.skills.map(n => `/${n}`).join(' ')}</small></div>
              <button className="secondary-button" disabled={t.installed || busy === `assistant-${t.id}`} onClick={() => install('assistant', t.id)}>{t.installed ? 'Já adicionado' : <><Download size={13} /> Adicionar</>}</button>
            </div>
          ))}
          <h4 className="lib-sub">Skills</h4>
          {data.templates.skills.map(t => (
            <div className="lib-item" key={t.id}>
              <span className="slash-badge">/</span>
              <div className="lib-text"><strong>/{t.name}</strong><small>{t.description}</small></div>
              <button className="secondary-button" disabled={t.installed || busy === `skill-${t.id}`} onClick={() => install('skill', t.id)}>{t.installed ? 'Já adicionada' : <><Download size={13} /> Adicionar</>}</button>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
