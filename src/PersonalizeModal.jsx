import React, { useEffect, useState } from 'react';
import { AudioLines, Brain, Check, Pencil, Plus, Trash2, UserRound, X } from 'lucide-react';
import { Dialog } from './common.jsx';
import { api } from './api.js';
import { getVoicePrefs, setVoicePrefs, listBrowserVoices, loadNeuralStatus, speak, stopSpeaking, speechSupported } from './speech.js';

function VoiceTab() {
  const [prefs, setPrefs] = useState(getVoicePrefs());
  const [neural, setNeural] = useState(null);
  const [voices, setVoices] = useState(listBrowserVoices());
  useEffect(() => {
    loadNeuralStatus(true).then(setNeural);
    if (speechSupported) { const update = () => setVoices(listBrowserVoices()); window.speechSynthesis.addEventListener?.('voiceschanged', update); return () => window.speechSynthesis.removeEventListener?.('voiceschanged', update); }
    return undefined;
  }, []);
  const set = patch => setPrefs(setVoicePrefs(patch));
  const sample = 'Olá! Esta é a voz que vai ler as respostas. Se ela soar robótica, tente outra voz ou ative a voz neural.';
  return (
    <div className="voice-tab">
      <label className="field"><span>Motor de voz</span>
        <select className="text-input" value={prefs.engine} onChange={e => set({ engine: e.target.value })}>
          <option value="auto">Automático (neural se estiver configurada, senão a do navegador)</option>
          <option value="neural">Voz neural (API)</option>
          <option value="browser">Voz do navegador (offline, nada sai do computador)</option>
        </select>
        <small className="muted">{neural?.ready ? `Voz neural pronta: ${neural.provider} · ${neural.model} · ${neural.voice}.` : `Voz neural não configurada. ${neural?.reason || 'O administrador define em Configurações → Geral → Voz neural.'}`}</small>
      </label>
      <label className="field"><span>Voz do navegador</span>
        <select className="text-input" value={prefs.voice} onChange={e => set({ voice: e.target.value })} disabled={!speechSupported}>
          <option value="">Melhor disponível (automático)</option>
          {voices.map(v => <option key={v.name} value={v.name}>{v.name} ({v.lang}){v.score >= 130 ? ' ★ natural' : ''}</option>)}
        </select>
        <small className="muted">Dica: no Edge, as vozes “Natural” são bem melhores; no Mac, baixe vozes “Premium” ou “Aprimorada” em Ajustes do Sistema → Acessibilidade → Conteúdo falado → Voz do sistema → Gerenciar vozes.</small>
      </label>
      <label className="field"><span>Velocidade: {Number(prefs.rate).toFixed(2)}×</span><input type="range" min="0.7" max="1.6" step="0.05" value={prefs.rate} onChange={e => set({ rate: Number(e.target.value) })} /></label>
      <div className="lib-actions"><button className="primary-button" onClick={() => speak(sample, { onFallback: m => window.alert(`A voz neural falhou (${m}); usei a do navegador.`) })}>Ouvir exemplo</button> <button className="secondary-button" onClick={stopSpeaking}>Parar</button></div>
    </div>
  );
}

export default function PersonalizeModal({ onClose, notify }) {
  const [tab, setTab] = useState('instructions');
  const [prefs, setPrefs] = useState(null);
  const [memories, setMemories] = useState([]);
  const [newMemory, setNewMemory] = useState('');
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState('');
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    api('/memory').then(d => { setPrefs(d.prefs); setMemories(d.memories); }).catch(e => notify(e.message));
  }, [notify]);

  async function savePrefs() {
    try { const { prefs: next } = await api('/prefs', { method: 'PUT', json: prefs }); setPrefs(next); setSaved(true); notify('Instruções salvas.'); } catch (e) { notify(e.message); }
  }
  async function toggleMemoryUse(enabled) {
    setPrefs(p => ({ ...p, memoryEnabled: enabled }));
    try { await api('/prefs', { method: 'PUT', json: { memoryEnabled: enabled } }); } catch (e) { notify(e.message); }
  }
  async function add() {
    if (!newMemory.trim()) return;
    try { const { memory } = await api('/memory', { method: 'POST', json: { text: newMemory } }); setMemories(m => [memory, ...m]); setNewMemory(''); } catch (e) { notify(e.message); }
  }
  async function patch(id, body) {
    try { const { memory } = await api(`/memory/${id}`, { method: 'PATCH', json: body }); setMemories(m => m.map(x => x.id === id ? memory : x)); } catch (e) { notify(e.message); }
  }
  async function remove(id) {
    try { await api(`/memory/${id}`, { method: 'DELETE' }); setMemories(m => m.filter(x => x.id !== id)); } catch (e) { notify(e.message); }
  }

  return (
    <Dialog title="Personalização" subtitle="O que o Casa GPT deve saber sobre você" icon={UserRound} onClose={onClose} wide
      footer={tab === 'instructions' ? <><span className="muted">Valem para todas as suas conversas.</span><button className="primary-button" onClick={savePrefs} disabled={saved || !prefs}>Salvar</button></> : null}>
      <div className="settings-tabs inner">
        <button className={tab === 'instructions' ? 'active' : ''} onClick={() => setTab('instructions')}><UserRound size={14} /> Instruções</button>
        <button className={tab === 'memory' ? 'active' : ''} onClick={() => setTab('memory')}><Brain size={14} /> Memória <span className="count-pill">{memories.length}</span></button>
        <button className={tab === 'voice' ? 'active' : ''} onClick={() => setTab('voice')}><AudioLines size={14} /> Voz</button>
      </div>
      {tab === 'voice' ? <VoiceTab /> : !prefs ? <div className="settings-loading">Carregando…</div> : tab === 'instructions' ? (
        <>
          <label className="field"><span>O que devo saber sobre você?</span>
            <textarea className="text-area" rows={5} maxLength={3000} value={prefs.about} onChange={e => { setPrefs({ ...prefs, about: e.target.value }); setSaved(false); }}
              placeholder="Ex.: Sou engenheiro eletricista, moro em Santos, trabalho com instalações industriais e NR-10." /></label>
          <label className="field"><span>Como você quer que eu responda?</span>
            <textarea className="text-area" rows={5} maxLength={3000} value={prefs.style} onChange={e => { setPrefs({ ...prefs, style: e.target.value }); setSaved(false); }}
              placeholder="Ex.: Respostas diretas, em português do Brasil, com exemplos numéricos. Sem enrolação no começo." /></label>
        </>
      ) : (
        <>
          <label className="check-line"><input type="checkbox" checked={prefs.memoryEnabled} onChange={e => toggleMemoryUse(e.target.checked)} />
            <span><strong>Usar a memória nas conversas</strong><small>Os itens ativos abaixo são enviados ao modelo no começo de cada conversa. Nada é guardado sem você ver: só entra aqui o que você adicionar ou pedir com “Lembrar”.</small></span></label>
          <div className="memory-add">
            <input className="text-input" value={newMemory} maxLength={500} placeholder="Ex.: Prefiro unidades do SI e normas brasileiras" onChange={e => setNewMemory(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
            <button className="primary-button" onClick={add} disabled={!newMemory.trim()}><Plus size={14} /> Adicionar</button>
          </div>
          <div className="memory-list">
            {memories.map(m => (
              <div className={`memory-item ${m.enabled ? '' : 'off'}`} key={m.id}>
                <input type="checkbox" checked={m.enabled} onChange={e => patch(m.id, { enabled: e.target.checked })} title="Usar este item" />
                {editing === m.id ? (
                  <>
                    <input className="text-input" autoFocus value={editText} maxLength={500} onChange={e => setEditText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { patch(m.id, { text: editText }); setEditing(null); } if (e.key === 'Escape') setEditing(null); }} />
                    <button onClick={() => { patch(m.id, { text: editText }); setEditing(null); }} aria-label="Salvar"><Check size={14} /></button>
                    <button onClick={() => setEditing(null)} aria-label="Cancelar"><X size={14} /></button>
                  </>
                ) : (
                  <>
                    <span>{m.text}</span>
                    <button onClick={() => { setEditing(m.id); setEditText(m.text); }} aria-label="Editar"><Pencil size={13} /></button>
                    <button onClick={() => remove(m.id)} aria-label="Apagar"><Trash2 size={13} /></button>
                  </>
                )}
              </div>
            ))}
            {!memories.length && <small className="muted">A memória está vazia. Adicione fatos que a IA deve lembrar sempre, ou use o botão “Lembrar” numa das suas mensagens.</small>}
          </div>
        </>
      )}
    </Dialog>
  );
}
