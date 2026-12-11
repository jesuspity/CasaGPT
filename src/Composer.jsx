import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, AlertCircle, ArrowUp, Bot, Code2, Globe, MessageSquare, Paperclip, Plug, Square, Telescope, Volume2, X } from 'lucide-react';
import ModelPicker from './ModelPicker.jsx';
import EffortPicker from './EffortPicker.jsx';
import VoiceButton, { joinDictation } from './VoiceButton.jsx';
import { speechSupported } from './speech.js';
import { fileIcon } from './common.jsx';
import { prettySize } from './api.js';

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 20;
const ACCEPT_HINT = 'PDF (inclusive digitalizado), Word, Excel, PowerPoint, LibreOffice, imagens, texto, código e .zip';

const MODES = [
  { id: 'chat', label: 'Chat', icon: MessageSquare, title: 'Conversa normal' },
  { id: 'code', label: 'Programador', icon: Code2, title: 'Respostas com código completo, um arquivo por bloco, prontos para baixar' },
  { id: 'agent', label: 'Agente', icon: Bot, title: 'A IA cria, lê, edita e apaga arquivos e executa programas numa pasta de trabalho desta conversa' }
];

const PLACEHOLDERS = {
  chat: 'Envie uma mensagem…',
  code: 'Descreva o programa ou o código que você quer…',
  agent: 'Peça uma tarefa: criar e testar um programa, organizar planilhas, gerar documentos…'
};

function ModeSwitch({ mode, onChange, allowAgent, disabled }) {
  return (
    <div className="mode-switch" role="radiogroup" aria-label="Modo">
      {MODES.filter(m => m.id !== 'agent' || allowAgent).map(({ id, label, icon: Icon, title }) => (
        <button key={id} role="radio" aria-checked={mode === id} className={`mode-option ${id} ${mode === id ? 'active' : ''}`}
          onClick={() => onChange(id)} disabled={disabled} title={title}><Icon size={14} /><span>{label}</span></button>
      ))}
    </div>
  );
}

export default function Composer({
  draft, setDraft, attachments, setAttachments, addFiles, dragging, mode, onMode, user, sending, status,
  selectedModel, onSelectModel, favorites, onToggleFavorite, onRefresh, onOpenSettings, currentModel, currentEffort, onEffort,
  webOn, onToggleWeb, researchOn, onToggleResearch, connectorsAvailable, canTestModels, connectorsOn, onToggleConnectors, skills = [], dictationInterim, setDictationInterim, voiceRef, voiceChat, onVoiceSend, speakOn, onToggleSpeak, speaking, onToggleVoiceChat, notify, onSend, onStop, textareaRef
}) {
  const fileInputRef = useRef(null);
  // Menu de skills: aparece quando a mensagem é só "/" ou "/pedaço-do-nome".
  const [slashIndex, setSlashIndex] = useState(0);
  const slash = /^\/([a-z0-9-]*)$/i.exec(draft);
  const slashMatches = slash ? skills.filter(s => s.name.includes(slash[1].toLowerCase())).slice(0, 8) : [];
  const slashOpen = slashMatches.length > 0 && !sending;
  useEffect(() => { setSlashIndex(0); }, [slash?.[1]]);
  const pickSkill = skill => { setDraft(`/${skill.name} `); setTimeout(() => textareaRef.current?.focus(), 0); };

  // Ajusta a altura do campo de texto ao conteúdo.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft, textareaRef]);

  return (
    <footer className="composer-area">
      {!status.loading && !status.models.length && (
        <button className="connect-inline" onClick={onOpenSettings}><AlertCircle size={15} /> Nenhum modelo disponível. <span>Configurar provedores</span></button>
      )}
      <div className={`composer-box ${dragging ? 'dragging' : ''}`}>
        {attachments.length > 0 && (
          <div className="attachment-preview-list">
            {attachments.map((file, index) => (
              <div className="attachment-preview" key={`${file.name}-${index}`}>
                <span className="attachment-file-icon">{fileIcon(file)}</span>
                <span className="attachment-info"><strong>{file.name}</strong><small>{prettySize(file.size)}</small></span>
                <button onClick={() => setAttachments(prev => prev.filter((_, i) => i !== index))} aria-label={`Remover ${file.name}`}><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
        {slashOpen && (
          <div className="slash-menu" role="listbox" aria-label="Skills">
            {slashMatches.map((skill, i) => (
              <button key={skill.id} role="option" aria-selected={i === slashIndex} className={i === slashIndex ? 'on' : ''}
                onMouseDown={e => { e.preventDefault(); pickSkill(skill); }} onMouseEnter={() => setSlashIndex(i)}>
                <b>/{skill.name}</b><small>{skill.description}</small>
              </button>
            ))}
          </div>
        )}
        {dictationInterim && <div className="dictation-live" aria-live="polite"><span className="thinking-pulse" /> {dictationInterim}</div>}
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (slashOpen) {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(i => (i + 1) % slashMatches.length); return; }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex(i => (i - 1 + slashMatches.length) % slashMatches.length); return; }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSkill(slashMatches[slashIndex]); return; }
              if (e.key === 'Escape') { e.preventDefault(); setDraft(''); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); }
          }}
          onPaste={e => { const files = Array.from(e.clipboardData?.files || []); if (files.length) { e.preventDefault(); addFiles(files); } }}
          placeholder={dragging ? 'Solte os arquivos aqui…' : PLACEHOLDERS[mode]}
          rows={1}
        />
        <div className="composer-toolbar">
          <div className="composer-tools">
            <input ref={fileInputRef} type="file" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
            <button className="composer-tool" onClick={() => fileInputRef.current?.click()} disabled={attachments.length >= MAX_FILES || sending} title={`Anexar até ${MAX_FILES} arquivos: ${ACCEPT_HINT}`}><Paperclip size={17} /><span>Anexar</span></button>
            <ModeSwitch mode={mode} onChange={onMode} allowAgent={user.agent} disabled={sending} />
            <span className="composer-divider" />
            <ModelPicker variant="composer" status={status} selected={selectedModel} onSelect={onSelectModel} favorites={favorites} canTest={canTestModels}
              onToggleFavorite={onToggleFavorite} onRefresh={onRefresh} onOpenSettings={onOpenSettings} />
            <EffortPicker model={currentModel} value={currentEffort} onChange={onEffort} disabled={sending} />
            <button className={`web-toggle ${webOn ? 'on' : ''}`} disabled={sending} aria-pressed={webOn} onClick={onToggleWeb}
              title={webOn ? 'Internet ligada: o modelo pesquisa e lê páginas quando precisa. Clique para desligar.' : 'Ligar a internet: o modelo pode pesquisar e ler páginas e PDFs para responder.'}>
              <Globe size={14} /><span>Internet</span>
            </button>
            {mode !== 'agent' && (
              <button className={`web-toggle research ${researchOn ? 'on' : ''}`} disabled={sending} aria-pressed={researchOn} onClick={onToggleResearch}
                title={researchOn ? 'Pesquisa profunda ligada para a próxima mensagem: planeja, pesquisa, lê várias fontes e escreve um relatório com citações (leva alguns minutos). Clique para desligar.' : 'Pesquisa profunda: para a próxima mensagem, pesquisa na internet em várias etapas e entrega um relatório com fontes.'}>
                <Telescope size={14} /><span>Pesquisa profunda</span>
              </button>
            )}
            {speechSupported && (
              <button className={`web-toggle ${speakOn ? 'on' : ''}`} aria-pressed={speakOn} onClick={onToggleSpeak}
                title={speakOn ? 'Respostas faladas ligadas (voz do navegador). Clique para desligar.' : 'Ler as respostas em voz alta.'}>
                <Volume2 size={14} /><span>Falar</span>
              </button>
            )}
            {speechSupported && (
              <button className={`web-toggle voice-chat ${voiceChat ? 'on' : ''}`} aria-pressed={voiceChat} onClick={onToggleVoiceChat}
                title={voiceChat ? 'Conversa por voz ligada: fale, faça uma pausa para enviar; a resposta é lida e o microfone volta sozinho. Clique para desligar.' : 'Conversa por voz contínua: você fala, ele responde em voz alta e volta a ouvir.'}>
                <AudioLines size={14} /><span>Conversa por voz</span>
              </button>
            )}
            {connectorsAvailable && (
              <button className={`web-toggle ${connectorsOn ? 'on' : ''}`} disabled={sending} aria-pressed={connectorsOn} onClick={onToggleConnectors}
                title={connectorsOn ? 'Conectores ligados (só no ChatGPT): o modelo pode usar os serviços conectados, como o Notion. Clique para desligar.' : 'Ligar os conectores (Notion e outros serviços) para o ChatGPT usar nesta conversa.'}>
                <Plug size={14} /><span>Conectores</span>
              </button>
            )}
          </div>
          <div className="composer-actions">
            <span className="enter-hint">Enter envia · Shift + Enter quebra linha</span>
            <VoiceButton ref={voiceRef} disabled={sending} notify={notify} onSilence={voiceChat ? onVoiceSend : undefined}
              onAppend={text => setDraft(current => joinDictation(current, text))} onInterim={setDictationInterim} />
            {sending
              ? <button className="send-button stop-button" onClick={onStop} title="Interromper resposta"><Square size={14} fill="currentColor" /></button>
              : <button className="send-button" onClick={() => onSend()} disabled={!selectedModel || (!draft.trim() && !dictationInterim && !attachments.length)} title="Enviar"><ArrowUp size={18} /></button>}
          </div>
        </div>
      </div>
      <div className="composer-disclaimer">A IA pode cometer erros. Confira informações importantes. O uso segue as regras e os limites de cada provedor.</div>
    </footer>
  );
}
