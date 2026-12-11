import React, { useRef, useState } from 'react';
import { FolderKanban, LoaderCircle, Paperclip, Trash2, X } from 'lucide-react';
import { Dialog, fileIcon } from './common.jsx';
import { api, prettySize } from './api.js';

export const PROJECT_COLORS = ['', 'violet', 'blue', 'green', 'amber', 'rose', 'teal'];

export default function ProjectModal({ project: initial, onClose, onChanged, onDeleted, notify }) {
  const [project, setProject] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description || '');
  const [instructions, setInstructions] = useState(initial.instructions || '');
  const [color, setColor] = useState(initial.color || '');
  const [busy, setBusy] = useState('');
  const input = useRef(null);
  const dirty = name !== project.name || description !== project.description || instructions !== project.instructions || color !== project.color;

  async function save() {
    if (!name.trim()) { notify('O projeto precisa de um nome.'); return; }
    setBusy('save');
    try {
      const { project: saved } = await api(`/projects/${project.id}`, { method: 'PATCH', json: { name, description, instructions, color } });
      setProject(saved);
      onChanged(saved);
      onClose();
    } catch (error) { notify(error.message); } finally { setBusy(''); }
  }

  async function upload(list) {
    const files = Array.from(list || []);
    if (!files.length) return;
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    setBusy('upload');
    try {
      const { project: next } = await api(`/projects/${project.id}/files`, { method: 'POST', body: form });
      setProject(next);
      onChanged(next);
    } catch (error) { notify(error.message); } finally { setBusy(''); if (input.current) input.current.value = ''; }
  }

  async function removeFile(stored) {
    try {
      const { project: next } = await api(`/projects/${project.id}/files/${stored}`, { method: 'DELETE' });
      setProject(next);
      onChanged(next);
    } catch (error) { notify(error.message); }
  }

  async function remove() {
    if (!window.confirm(`Excluir o projeto “${project.name}”?\n\nAs conversas dele continuam existindo (ficam sem projeto). Os arquivos de referência são apagados.`)) return;
    try { await api(`/projects/${project.id}`, { method: 'DELETE' }); onDeleted(project.id); onClose(); } catch (error) { notify(error.message); }
  }

  return (
    <Dialog title="Projeto" subtitle="Instruções e arquivos que valem para todas as conversas dele" icon={FolderKanban} onClose={onClose} wide
      footer={<>
        <button className="danger-button" onClick={remove}><Trash2 size={14} /> Excluir</button>
        <span className="spacer" />
        <button className="secondary-button" onClick={onClose}>{dirty ? 'Descartar' : 'Fechar'}</button>
        <button className="primary-button" onClick={save} disabled={!dirty || busy === 'save'}>Salvar</button>
      </>}>
      <label className="field"><span>Nome</span><input className="text-input" value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
      <label className="field"><span>Descrição (opcional)</span><input className="text-input" value={description} maxLength={300} onChange={e => setDescription(e.target.value)} placeholder="Para que serve este projeto" /></label>
      <div className="field"><span>Cor</span>
        <div className="color-row">{PROJECT_COLORS.map(c => <button key={c || 'none'} className={`project-dot big ${c} ${color === c ? 'on' : ''}`} onClick={() => setColor(c)} aria-label={c || 'sem cor'} />)}</div>
      </div>
      <label className="field"><span>Instruções do projeto</span>
        <textarea className="text-area" rows={7} value={instructions} maxLength={20000} onChange={e => setInstructions(e.target.value)}
          placeholder={'Ex.: Você é meu assistente de engenharia elétrica. Cite sempre a norma aplicável (NBR 5410, NR-10), use unidades do SI e termine com uma lista de verificação.'} />
        <small className="muted">O modelo segue estas instruções em todas as conversas do projeto.</small>
      </label>
      <div className="field"><span>Arquivos de referência ({project.files.length}/30)</span>
        <div className="project-files">
          {project.files.map(file => (
            <div className="project-file" key={file.stored}>
              {fileIcon(file)}<span className="pf-name">{file.name}</span>
              <small>{prettySize(file.size)}{file.hasText ? ` · ${Math.round((file.chars || 0) / 1000)}k caracteres` : ' · sem texto'}{file.ocr ? ' · OCR' : ''}</small>
              <button onClick={() => removeFile(file.stored)} aria-label={`Remover ${file.name}`}><X size={13} /></button>
            </div>
          ))}
          {!project.files.length && <small className="muted">Nenhum arquivo. Anexe normas, manuais, planilhas ou contratos para a IA consultar nas conversas deste projeto.</small>}
        </div>
        <input ref={input} type="file" multiple hidden onChange={e => upload(e.target.files)} />
        <button className="secondary-button" onClick={() => input.current?.click()} disabled={busy === 'upload'}>
          {busy === 'upload' ? <><LoaderCircle size={14} className="spin" /> Lendo arquivos…</> : <><Paperclip size={14} /> Adicionar arquivos</>}
        </button>
        <small className="muted">O texto dos arquivos (até cerca de 40 mil caracteres no total) é enviado ao modelo junto com cada mensagem do projeto.</small>
      </div>
    </Dialog>
  );
}
