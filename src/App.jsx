import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check, Download, FileText, FolderOpen, Menu, Paperclip, Pencil, Plus, Settings2, Sparkles, Zap, Code2, Bot, Command, PanelRight, Wand2
} from 'lucide-react';
import { ToolSteps, WorkspacePanel } from './AgentUI.jsx';
import MarkdownMessage from './MarkdownMessage.jsx';
import ModelPicker from './ModelPicker.jsx';
import { effortLabel } from './EffortPicker.jsx';
import { joinDictation } from './VoiceButton.jsx';
import { speak, stopSpeaking, loadNeuralStatus } from './speech.js';
import SettingsModal from './SettingsModal.jsx';
import ConnectScreen from './ConnectScreen.jsx';
import LoginScreen from './LoginScreen.jsx';
import Sidebar, { MOD } from './Sidebar.jsx';
import MessageItem from './MessageItem.jsx';
import Composer, { MAX_FILES, MAX_FILE_BYTES } from './Composer.jsx';
import Palette from './Palette.jsx';
import ProjectModal from './ProjectModal.jsx';
import PersonalizeModal from './PersonalizeModal.jsx';
import AccountModal from './AccountModal.jsx';
import LibraryModal from './LibraryModal.jsx';
import ArtifactPanel from './ArtifactPanel.jsx';
import { ArtifactContext } from './ArtifactContext.js';
import { extractArtifacts, scanArtifacts } from './artifacts.js';
import { TagsDialog, MoveDialog } from './ChatPropsModal.jsx';
import { DownloadMenu, Reasoning, storage, store } from './common.jsx';
import { api, getServer, setToken, IS_HOSTED, OfflineError, AuthError, streamPost } from './api.js';

const EMPTY_VIEW = { mode: 'all', projectId: '', tag: '' };

export default function App() {
  const [status, setStatus] = useState({ loading: true, models: [], providers: [], favorites: [] });
  const [chats, setChats] = useState([]);
  const [tags, setTags] = useState([]);
  const [projects, setProjects] = useState([]);
  const [view, setView] = useState(EMPTY_VIEW);
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState(null);
  const [activeMeta, setActiveMeta] = useState(null); // { title, projectId }
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [dictationInterim, setDictationInterim] = useState('');
  const voiceRef = useRef(null);
  const [attachments, setAttachments] = useState([]);
  const [selectedModel, setSelectedModel] = useState(() => storage('casa-gpt-model', ''));
  // Esforço de raciocínio escolhido para cada modelo ({ "provedor::modelo": "high" }).
  const [efforts, setEfforts] = useState(() => { try { return JSON.parse(storage('casa-gpt-effort', '{}')) || {}; } catch { return {}; } });
  // Internet ligada ou desligada (vale para todos os modelos; fica salvo neste navegador).
  const [webOn, setWebOn] = useState(() => storage('casa-gpt-web', '0') === '1');
  const [favorites, setFavorites] = useState([]);
  const [streaming, setStreaming] = useState(null); // { text, reasoning, servedBy, status }
  const [mode, setMode] = useState('chat');
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [artifactId, setArtifactId] = useState(null);
  const [artifactEdits, setArtifactEdits] = useState({});
  const [filesVersion, setFilesVersion] = useState(0);
  const [theme, setTheme] = useState(() => storage('casa-gpt-theme', 'dark'));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [personalizeOpen, setPersonalizeOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [researchOn, setResearchOn] = useState(false);
  const [speakOn, setSpeakOn] = useState(() => storage('casa-gpt-speak', '0') === '1');
  const [voiceChat, setVoiceChat] = useState(false);
  const voiceChatRef = useRef(false);
  const speakOnRef = useRef(speakOn);
  const sendRef = useRef(null);
  voiceChatRef.current = voiceChat;
  speakOnRef.current = speakOn;
  const [connectorsOn, setConnectorsOn] = useState(() => storage('casa-gpt-connectors', '0') === '1');
  const [connectorCount, setConnectorCount] = useState(0);
  const [libraryOpen, setLibraryOpen] = useState(null); // aba inicial ou null
  const [library, setLibrary] = useState({ skills: [], assistants: [] });
  const [projectModal, setProjectModal] = useState(null);
  const [tagsFor, setTagsFor] = useState(null);
  const [moveFor, setMoveFor] = useState(null);
  const [toast, setToast] = useState('');
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [dragging, setDragging] = useState(false);
  const [offline, setOffline] = useState(null);
  const [user, setUser] = useState(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [loginMessage, setLoginMessage] = useState('');

  // Artefatos da conversa (versões da IA + edições do usuário) e o que está sendo escrito agora.
  const artifacts = React.useMemo(() => extractArtifacts(messages, artifactEdits), [messages, artifactEdits]);
  const liveArtifact = React.useMemo(() => {
    const items = streaming?.text ? scanArtifacts(streaming.text) : [];
    const last = items[items.length - 1];
    return last && !last.closed ? last : null;
  }, [streaming?.text]);
  const panelArtifacts = React.useMemo(() => (
    liveArtifact && !artifacts.some(a => a.id === liveArtifact.id)
      ? [...artifacts, { id: liveArtifact.id, type: liveArtifact.type, title: liveArtifact.title, lang: liveArtifact.lang, aiCount: 0, versions: [{ content: '', by: 'ia' }] }]
      : artifacts
  ), [artifacts, liveArtifact]);
  const artifactContext = React.useMemo(() => ({
    open: setArtifactId, activeId: artifactId, byId: Object.fromEntries(artifacts.map(a => [a.id, a]))
  }), [artifacts, artifactId]);
  useEffect(() => { if (liveArtifact?.id) setArtifactId(liveArtifact.id); }, [liveArtifact?.id]);

  function saveArtifactEdit(id, content, base) {
    if (!activeId) return;
    const next = { ...artifactEdits, [id]: [...(artifactEdits[id] || []), { content, at: Date.now(), base }] };
    setArtifactEdits(next);
    api(`/chats/${activeId}`, { method: 'PATCH', json: { artifactEdits: next } }).catch(error => notify(error.message));
    notify('Nova versão salva.');
  }
  const textareaRef = useRef(null);
  const scrollRef = useRef(null);
  const abortRef = useRef(null);
  const sendingRef = useRef(false);
  const stickToBottom = useRef(true);
  const toastTimer = useRef(null);

  const sending = streaming !== null;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    store('casa-gpt-theme', theme);
  }, [theme]);

  useEffect(() => { if (selectedModel) store('casa-gpt-model', selectedModel); }, [selectedModel]);

  const notify = useCallback(message => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4000);
  }, []);

  const refreshStatus = useCallback(async (force = false) => {
    setStatus(s => ({ ...s, loading: true }));
    try {
      const data = await api(`/status${force ? '?force=1' : ''}`);
      setStatus({ ...data, loading: false });
      setFavorites(data.favorites || []);
      setSelectedModel(current => {
        if (data.models.some(m => m.key === current)) return current;
        const preferred = [data.defaultModel, 'freellmapi::auto', 'openrouter::openrouter/free', 'groq::openai/gpt-oss-120b'];
        return preferred.map(key => data.models.find(m => m.key === key)).find(Boolean)?.key || data.models[0]?.key || current;
      });
      setOffline(null);
      return true;
    } catch (error) {
      setStatus(s => ({ ...s, loading: false, error: error.message }));
      if (error instanceof AuthError) setNeedLogin(true);
      else if (error instanceof OfflineError || IS_HOSTED) setOffline(error.message);
      return false;
    }
  }, []);

  const refreshChats = useCallback(async () => {
    const params = new URLSearchParams();
    if (view.mode === 'archived') params.set('archived', '1');
    if (view.projectId) params.set('project', view.projectId);
    if (view.tag) params.set('tag', view.tag);
    if (query.trim()) params.set('q', query.trim());
    try {
      const data = await api(`/chats?${params}`);
      setChats(data.chats || []);
      setTags(data.tags || []);
    } catch (error) {
      if (!(error instanceof AuthError)) notify(error.message);
    }
  }, [notify, view, query]);

  const refreshLibrary = useCallback(async () => {
    try { const data = await api('/library'); setLibrary({ skills: data.skills || [], assistants: data.assistants || [] }); } catch { /* ignora */ }
    try { const data = await api('/connectors'); setConnectorCount(data.connectors.filter(c => c.enabled).length); } catch { setConnectorCount(0); }
  }, []);
  const refreshProjects = useCallback(async () => {
    try { setProjects((await api('/projects')).projects || []); } catch { /* ignora */ }
  }, []);

  // Recarrega a lista quando o filtro ou a busca mudam (a busca espera o usuário parar de digitar).
  useEffect(() => {
    if (!user) return undefined;
    const timer = setTimeout(refreshChats, query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [refreshChats, user, query]);

  // Conecta ao programa: verifica a sessão; sem sessão, mostra a tela de login.
  const connect = useCallback(async () => {
    setStatus(s => ({ ...s, loading: true }));
    try {
      const { user: me } = await api('/auth/me');
      setUser(me);
      setNeedLogin(false);
      setOffline(null);
      if (await refreshStatus()) { refreshProjects(); refreshLibrary(); }
    } catch (error) {
      setStatus(s => ({ ...s, loading: false }));
      if (error instanceof AuthError) { setUser(null); setNeedLogin(true); setOffline(null); }
      else setOffline(error.message);
    }
  }, [refreshStatus, refreshProjects, refreshLibrary]);
  useEffect(() => { connect(); }, [connect]);

  function resetView() {
    abortRef.current?.abort();
    setChats([]); setProjects([]); setTags([]); setView(EMPTY_VIEW); setQuery('');
    setActiveId(null); setActiveMeta(null); setMessages([]); setDraft(''); setAttachments([]);
    setArtifactEdits({}); setArtifactId(null); stopSpeaking(); setVoiceChat(false);
    setSettingsOpen(false); setPersonalizeOpen(false); setAccountOpen(false); setProjectModal(null); setPaletteOpen(false);
  }

  // Sessão expirada ou senha trocada: volta para o login.
  useEffect(() => {
    const onLogout = () => { resetView(); setUser(null); setNeedLogin(true); setLoginMessage('Sua sessão terminou. Entre novamente.'); };
    window.addEventListener('casa-gpt-logout', onLogout);
    return () => window.removeEventListener('casa-gpt-logout', onLogout);
  }, []);

  async function signOut() {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setToken('');
    resetView();
    setUser(null);
    setLoginMessage('');
    setNeedLogin(true);
  }

  function openSettings() {
    setSettingsOpen(true);
  }

  // Atalhos: ⌘/Ctrl+K paleta de comandos, ⌘/Ctrl+Shift+O nova conversa, ⌘/Ctrl+, configurações.
  useEffect(() => {
    const onKey = event => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === 'k' && !event.shiftKey) { event.preventDefault(); setPaletteOpen(o => !o); }
      else if (key === 'o' && event.shiftKey) { event.preventDefault(); newChat(); }
      else if (event.key === ',') { event.preventDefault(); openSettings(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  function onScroll() {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  const modelInfo = useCallback(key => status.models.find(m => m.key === key), [status.models]);
  const currentModel = modelInfo(selectedModel);
  const currentEffort = currentModel?.effort?.levels?.includes(efforts[selectedModel]) ? efforts[selectedModel] : '';
  function chooseEffort(level) {
    setEfforts(prev => {
      const next = { ...prev };
      if (level) next[selectedModel] = level; else delete next[selectedModel];
      store('casa-gpt-effort', JSON.stringify(next));
      return next;
    });
  }

  function toggleWeb() {
    setWebOn(on => {
      store('casa-gpt-web', on ? '0' : '1');
      notify(on ? 'Internet desligada: o modelo responde só com o que sabe.' : 'Internet ligada: o modelo pode pesquisar e ler páginas e PDFs para responder.');
      return !on;
    });
  }

  useEffect(() => { if (user) loadNeuralStatus(true); }, [user]);

  function toggleSpeak() {
    setSpeakOn(on => { store('casa-gpt-speak', on ? '0' : '1'); if (on) stopSpeaking(); else notify('Respostas faladas ligadas (voz do navegador).'); return !on; });
  }
  function toggleVoiceChat() {
    if (voiceChatRef.current) {
      setVoiceChat(false);
      stopSpeaking();
      voiceRef.current?.stopAndFlush?.();
      notify('Conversa por voz desligada.');
    } else {
      stopSpeaking();
      if (voiceRef.current?.canListen && !voiceRef.current.canListen()) {
        notify('Este navegador não reconhece fala contínua. Use o Chrome, o Edge ou o Safari para conversar por voz.');
        return;
      }
      setVoiceChat(true);
      notify('Conversa por voz ligada: fale e faça uma pausa para enviar. Desligue o botão para parar.');
      if (!sendingRef.current) voiceRef.current?.start?.();
    }
  }

  function toggleResearch() {
    setResearchOn(on => { if (!on) notify('Pesquisa profunda ligada para a próxima mensagem (leva alguns minutos).'); return !on; });
  }
  function toggleConnectors() {
    setConnectorsOn(on => { store('casa-gpt-connectors', on ? '0' : '1'); notify(on ? 'Conectores desligados.' : 'Conectores ligados (funcionam com o ChatGPT).'); return !on; });
  }

  function startAssistantChat(assistant) {
    if (newChat() === false) return;
    setActiveMeta(m => ({ ...(m || { title: '', projectId: '' }), assistantId: assistant.id }));
    if (assistant.model && modelInfo(assistant.model)) setSelectedModel(assistant.model);
    notify(`Assistente: ${assistant.name}`);
  }

  function newChat(forProject) {
    if (sending) { notify('Aguarde a resposta atual terminar (ou interrompa).'); return false; }
    setActiveId(null);
    setActiveMeta({ title: '', projectId: typeof forProject === 'string' ? forProject : '', assistantId: '' });
    setMessages([]);
    setDraft('');
    setAttachments([]);
    setEditing(null);
    setMode(m => (m === 'agent' && user?.agent ? 'agent' : 'chat'));
    setWorkspaceOpen(false);
    setArtifactId(null);
    setArtifactEdits({});
    setSidebarOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }

  async function openChat(id) {
    if (sending) { notify('Aguarde a resposta atual terminar (ou interrompa).'); return; }
    setSidebarOpen(false);
    setEditing(null);
    try {
      const { chat } = await api(`/chats/${id}`);
      setActiveId(id);
      setActiveMeta({ title: chat.title, projectId: chat.projectId || '', assistantId: chat.assistantId || '' });
      setMessages(chat.messages || []);
      setArtifactEdits(chat.artifactEdits || {});
      setArtifactId(null);
      const chatMode = chat.mode === 'agent' && !user?.agent ? 'chat' : (chat.mode || 'chat');
      setMode(chatMode);
      setWorkspaceOpen(chatMode === 'agent' && window.innerWidth > 1100);
      setFilesVersion(v => v + 1);
      stickToBottom.current = true;
      if (chat.model && modelInfo(chat.model)) setSelectedModel(chat.model);
    } catch (error) {
      notify(error.message);
    }
  }

  function addFiles(list) {
    const incoming = Array.from(list || []).filter(file => {
      if (file.size > MAX_FILE_BYTES) { notify(`${file.name} excede o limite de 50 MB.`); return false; }
      return true;
    });
    setAttachments(prev => {
      const next = [...prev, ...incoming];
      if (next.length > MAX_FILES) notify(`Máximo de ${MAX_FILES} arquivos por mensagem.`);
      return next.slice(0, MAX_FILES);
    });
  }

  async function runStream(chatId, form) {
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming({ text: '', reasoning: '', steps: [] });
    stickToBottom.current = true;
    let finalMessage = null;
    try {
      await streamPost(`/chats/${chatId}/messages`, form, {
        signal: controller.signal,
        onEvent: event => {
          if (event.type === 'chat') {
            setMessages(event.chat.messages);
            setActiveMeta(meta => ({ ...(meta || { projectId: '' }), title: event.chat.title }));
            setChats(prev => prev.map(c => c.id === chatId ? { ...c, title: event.chat.title, updatedAt: Date.now() } : c));
          } else if (event.type === 'text') {
            setStreaming(s => s && ({ ...s, text: s.text + event.delta }));
          } else if (event.type === 'reasoning') {
            setStreaming(s => s && ({ ...s, reasoning: s.reasoning + event.delta }));
          } else if (event.type === 'status') {
            setStreaming(s => s && ({ ...s, status: event.status }));
          } else if (event.type === 'tool') {
            setStreaming(s => {
              if (!s) return s;
              const steps = [...s.steps];
              const index = steps.findIndex(x => x.id === event.step.id);
              if (index >= 0) steps[index] = event.step; else steps.push(event.step);
              return { ...s, steps };
            });
          } else if (event.type === 'files') {
            setFilesVersion(v => v + 1);
            if (window.innerWidth > 1100) setWorkspaceOpen(true);
          } else if (event.type === 'model') {
            setStreaming(s => s && ({ ...s, servedBy: event.model }));
          } else if (event.type === 'connectors' && event.unsupported) {
            notify('Os conectores só funcionam com o ChatGPT (pela conta). Respondi sem eles.');
          } else if (event.type === 'web' && event.unsupported) {
            notify('Este modelo não aceita ferramentas, então respondeu sem internet. Para pesquisar, use o ChatGPT, Groq · GPT OSS ou Gemini.');
          } else if (event.type === 'effort') {
            setStreaming(s => s && ({ ...s, effortIgnored: event.ignored }));
            notify(`Este modelo não aceitou o esforço “${effortLabel(event.ignored)}”; respondendo no padrão dele.`);
          } else if (event.type === 'done') {
            finalMessage = event.message;
          }
        }
      });
    } catch (error) {
      if (error.name !== 'AbortError') {
        finalMessage = { id: `err-${Date.now()}`, role: 'assistant', text: '', error: error.message, createdAt: Date.now() };
      }
    }
    if (controller.signal.aborted && !finalMessage) {
      // O servidor salva a resposta parcial; recarrega a conversa para exibi-la.
      await new Promise(r => setTimeout(r, 300));
      try { const { chat } = await api(`/chats/${chatId}`); setMessages(chat.messages); } catch { /* ignore */ }
    } else if (finalMessage) {
      setMessages(prev => [...prev, finalMessage]);
      if (finalMessage.error) notify(finalMessage.error);
      const made = scanArtifacts(finalMessage.text || '').filter(a => a.hasContent);
      if (made.length) setArtifactId(made[made.length - 1].id);
    }
    abortRef.current = null;
    sendingRef.current = false;
    setStreaming(null);
    if ((speakOnRef.current || voiceChatRef.current) && finalMessage?.text && !finalMessage.error) {
      speak(finalMessage.text, { onFallback: m => notify(`Voz neural indisponível (${m}); usei a voz do navegador.`), onEnd: () => { if (voiceChatRef.current) voiceRef.current?.start?.(); } });
    } else if (voiceChatRef.current) voiceRef.current?.start?.();
    setFilesVersion(v => v + 1);
    refreshChats();
    refreshProjects();
  }

  sendRef.current = (...a) => sendMessage(...a);

  async function sendMessage(textOverride, { includeComposer = true } = {}) {
    if (sendingRef.current) return;
    stopSpeaking();
    // Se o ditado estiver ligado, para e inclui o trecho que ainda estava sendo reconhecido.
    const spoken = textOverride === undefined ? voiceRef.current?.stopAndFlush?.() || '' : '';
    const text = (textOverride ?? joinDictation(draft, spoken)).trim();
    const files = includeComposer ? attachments : [];
    const relisten = () => { if (voiceChatRef.current) voiceRef.current?.start?.(); };
    if (!text && !files.length) { relisten(); return; }
    if (!selectedModel) { openSettings(); notify('Selecione um modelo ou ative um provedor.'); relisten(); return; }
    sendingRef.current = true;
    let chatId = activeId;
    if (!chatId) {
      try {
        const { chat } = await api('/chats', { method: 'POST', json: { title: 'Nova conversa', projectId: activeMeta?.projectId || '', assistantId: activeMeta?.assistantId || '' } });
        chatId = chat.id;
        setActiveId(chatId);
        setActiveMeta({ title: chat.title, projectId: chat.projectId || '', assistantId: chat.assistantId || '' });
      } catch (error) { notify(error.message); sendingRef.current = false; relisten(); return; }
    }
    const form = new FormData();
    form.append('text', text);
    form.append('model', selectedModel);
    form.append('mode', mode);
    if (currentEffort) form.append('effort', currentEffort);
    if (webOn) form.append('web', '1');
    if (researchOn && mode !== 'agent') form.append('research', '1');
    if (connectorsOn && connectorCount) form.append('connectors', '1');
    if (researchOn) setResearchOn(false);
    files.forEach(file => form.append('files', file));
    setMessages(prev => [...prev, { id: `local-${Date.now()}`, role: 'user', text, files: files.map(f => ({ name: f.name, mime: f.type, size: f.size })), createdAt: Date.now() }]);
    if (includeComposer) { setDraft(''); setAttachments([]); }
    await runStream(chatId, form);
  }

  // Refaz a última resposta (com o modelo escolhido, se informado); a anterior fica guardada como outra versão.
  async function regenerate(modelKey) {
    if (sendingRef.current || !activeId) return;
    sendingRef.current = true;
    const key = typeof modelKey === 'string' ? modelKey : selectedModel;
    if (key !== selectedModel) setSelectedModel(key);
    const effort = modelInfo(key)?.effort?.levels?.includes(efforts[key]) ? efforts[key] : '';
    setMessages(prev => {
      const copy = [...prev];
      while (copy.length && copy.at(-1).role === 'assistant') copy.pop();
      return copy;
    });
    const form = new FormData();
    form.append('model', key);
    form.append('mode', mode);
    if (effort) form.append('effort', effort);
    if (webOn) form.append('web', '1');
    form.append('regenerate', '1');
    await runStream(activeId, form);
  }

  async function submitEdit(message) {
    const text = editValue.trim();
    if (!text) return;
    try {
      const { chat } = await api(`/chats/${activeId}/truncate`, { method: 'POST', json: { messageId: message.id } });
      setMessages(chat.messages);
      setEditing(null);
      await sendMessage(text, { includeComposer: false });
    } catch (error) {
      notify(error.message);
    }
  }

  function stop() { abortRef.current?.abort(); }

  async function branchFrom(messageId) {
    if (sending || !activeId) return;
    try {
      const { chat } = await api(`/chats/${activeId}/branch`, { method: 'POST', json: { messageId } });
      await refreshChats();
      await openChat(chat.id);
      notify('Conversa ramificada: a original continua como estava.');
    } catch (error) { notify(error.message); }
  }

  async function rememberText(text) {
    try { await api('/memory', { method: 'POST', json: { text: text.slice(0, 300) } }); notify('Guardado na memória. Veja e edite em Personalização.'); } catch (error) { notify(error.message); }
  }

  async function useVersion(messageId, index) {
    try {
      const { message } = await api(`/chats/${activeId}/messages/${messageId}/version`, { method: 'POST', json: { index } });
      setMessages(prev => prev.map(m => m.id === messageId ? message : m));
    } catch (error) { notify(error.message); }
  }

  async function patchChat(id, body) {
    try {
      const { chat } = await api(`/chats/${id}`, { method: 'PATCH', json: body });
      if (id === activeId) setActiveMeta(m => ({ ...m, title: chat.title, projectId: chat.projectId || '' }));
      await Promise.all([refreshChats(), refreshProjects()]);
    } catch (error) { notify(error.message); }
  }

  async function chatAction(kind, chat, extra) {
    if (kind === 'pin') return patchChat(chat.id, { pinned: !chat.pinned });
    if (kind === 'rename') return patchChat(chat.id, { title: extra });
    if (kind === 'archive') { await patchChat(chat.id, { archived: !chat.archived }); notify(chat.archived ? 'Conversa desarquivada.' : 'Conversa arquivada. Veja em “Arquivadas”.'); return undefined; }
    if (kind === 'tags') return setTagsFor(chat);
    if (kind === 'move') return setMoveFor(chat);
    if (kind === 'delete') {
      if (!window.confirm('Excluir esta conversa e seus anexos permanentemente?')) return undefined;
      try {
        await api(`/chats/${chat.id}`, { method: 'DELETE' });
        if (activeId === chat.id) { setActiveId(null); setActiveMeta(null); setMessages([]); setArtifactEdits({}); setArtifactId(null); }
        await Promise.all([refreshChats(), refreshProjects()]);
      } catch (error) { notify(error.message); }
    }
    return undefined;
  }

  async function newProject() {
    try {
      const { project } = await api('/projects', { method: 'POST', json: { name: 'Novo projeto' } });
      await refreshProjects();
      setProjectModal(project);
    } catch (error) { notify(error.message); }
  }

  function openProject(project) {
    newChat(project.id);
    setSidebarOpen(true);
  }

  async function toggleFavorite(key) {
    const next = favorites.includes(key) ? favorites.filter(k => k !== key) : [...favorites, key];
    setFavorites(next);
    api('/settings', { method: 'PUT', json: { favorites: next } }).catch(e => notify(e.message));
  }

  function copy(text) {
    navigator.clipboard.writeText(text).then(() => notify('Copiado.')).catch(() => notify('Não foi possível copiar.'));
  }

  const isEmpty = !activeId && messages.length === 0;
  const lastAssistantIndex = messages.map(m => m.role).lastIndexOf('assistant');
  const enabledProviders = status.providers.filter(p => p.ok);
  const activeAssistant = activeMeta?.assistantId ? library.assistants.find(a => a.id === activeMeta.assistantId) : null;
  const activeProject = activeMeta?.projectId ? projects.find(p => p.id === activeMeta.projectId) : null;

  if (offline) return <ConnectScreen error={offline} checking={status.loading} onRetry={connect} />;
  if (needLogin || !user) {
    if (!needLogin) return <div className="connect-screen"><div className="thinking-label"><span className="thinking-pulse" /> Conectando…</div></div>;
    return <LoginScreen message={loginMessage} onLogin={me => { setLoginMessage(''); setUser(me); setNeedLogin(false); connect(); }} />;
  }

  const paletteActions = [
    { label: 'Nova conversa', shortcut: `${MOD} ⇧ O`, keywords: 'novo chat', run: newChat },
    { label: 'Novo projeto', keywords: 'criar projeto pasta', run: newProject },
    { label: webOn ? 'Desligar a internet' : 'Ligar a internet', keywords: 'pesquisar web', run: toggleWeb },
    { label: theme === 'dark' ? 'Tema claro' : 'Tema escuro', keywords: 'aparencia cor', run: () => setTheme(t => (t === 'dark' ? 'light' : 'dark')) },
    { label: view.mode === 'archived' ? 'Mostrar conversas ativas' : 'Mostrar conversas arquivadas', keywords: 'arquivo', run: () => { setView(v => ({ ...v, mode: v.mode === 'archived' ? 'all' : 'archived' })); setSidebarOpen(true); } },
    { label: 'Assistentes e skills', keywords: 'biblioteca skill comando assistente modelos', run: () => setLibraryOpen('assistants') },
    ...library.assistants.slice(0, 10).map(a => ({ label: `Conversar com ${a.name}`, keywords: 'assistente novo chat', run: () => startAssistantChat(a) })),
    { label: 'Personalização e memória', keywords: 'instrucoes lembrar sobre mim', run: () => setPersonalizeOpen(true) },
    { label: 'Minha conta (trocar senha)', keywords: 'senha', run: () => setAccountOpen(true) },
    { label: user.admin ? 'Configurações' : 'Uso e agendamentos', shortcut: `${MOD} ,`, keywords: 'provedores usuarios chaves uso custo tokens agendar tarefas', run: openSettings },
    { label: 'Sair', keywords: 'logout', run: signOut }
  ];

  return (
    <ArtifactContext.Provider value={artifactContext}>
    <div className="app-shell"
      onDragOver={e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={e => { if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}>
      <Sidebar
        open={sidebarOpen} onClose={() => setSidebarOpen(false)} version={status.version} user={user} theme={theme}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')} status={status} enabledProviders={enabledProviders}
        chats={chats} tags={tags} projects={projects} view={view} onView={setView} query={query} onQuery={setQuery} activeId={activeId}
        onNewChat={newChat} onNewProjectChat={id => { newChat(id); setSidebarOpen?.(false); }} onOpenChat={openChat} onChatAction={chatAction} onNewProject={newProject} onEditProject={setProjectModal}
        onOpenSettings={openSettings} onOpenPersonalize={() => setPersonalizeOpen(true)} onOpenAccount={() => setAccountOpen(true)} onSignOut={signOut} onOpenLibrary={() => setLibraryOpen('assistants')} library={library} />

      {sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu" />}

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Abrir menu"><Menu size={19} /></button>
            <div className="mobile-brand"><span className="brand-mark small-mark"><Sparkles size={15} /></span></div>
            <ModelPicker status={status} selected={selectedModel} onSelect={setSelectedModel} favorites={favorites} canTest={user.admin}
              onToggleFavorite={toggleFavorite} onRefresh={() => refreshStatus(true)} onOpenSettings={() => openSettings()} />
          </div>
          <div className="topbar-title">
            {activeAssistant && <button className="project-chip assistant-chip" onClick={() => setLibraryOpen('assistants')} title="Assistente desta conversa"><Wand2 size={12} />{activeAssistant.name}</button>}
            {activeProject && <button className="project-chip" onClick={() => setProjectModal(activeProject)} title="Instruções e arquivos do projeto"><span className={`project-dot ${activeProject.color || ''}`} />{activeProject.name}</button>}
            <span className="topbar-title-text">{activeMeta?.title || (activeId ? 'Conversa' : '')}</span>
          </div>
          <div className="topbar-right">
            <button className="icon-button" onClick={() => setPaletteOpen(true)} title={`Paleta de comandos (${MOD} K)`}><Command size={16} /></button>
            {artifacts.length > 0 && (
              <button className={`icon-button ${artifactId ? 'active' : ''}`} onClick={() => setArtifactId(id => (id ? null : artifacts[artifacts.length - 1].id))} title="Artefatos desta conversa"><PanelRight size={17} /></button>
            )}
            {activeId && user.agent && (mode === 'agent' || workspaceOpen) && (
              <button className={`icon-button ws-toggle ${workspaceOpen ? 'active' : ''}`} onClick={() => setWorkspaceOpen(o => !o)} title="Arquivos da pasta de trabalho"><FolderOpen size={17} /></button>
            )}
            {activeId && <DownloadMenu compact chatId={activeId} texts={messages.filter(m => m.role === 'assistant').map(m => m.text || '')} />}
            <button className="icon-button" onClick={newChat} title={`Nova conversa (${MOD} ⇧ O)`}><Plus size={18} /></button>
            <button className="icon-button" onClick={() => openSettings()} title={`${user.admin ? 'Configurações' : 'Uso e agendamentos'} (${MOD} ,)`}><Settings2 size={17} /></button>
          </div>
        </header>

        <section className={`conversation-area ${isEmpty ? 'conversation-empty' : ''}`} ref={scrollRef} onScroll={onScroll}>
          {isEmpty ? (
            <div className="welcome-content">
              <div className="welcome-orb"><Sparkles size={27} /></div>
              <div className="eyebrow">{activeAssistant ? `ASSISTENTE · ${activeAssistant.name.toUpperCase()}` : activeProject ? `PROJETO · ${activeProject.name.toUpperCase()}` : 'SEU ASSISTENTE PESSOAL'}</div>
              <h1>O que vamos <span>explorar</span> hoje?</h1>
              <p>{activeProject
                ? (activeProject.description || 'Esta conversa segue as instruções e usa os arquivos de referência do projeto.')
                : 'Converse com modelos do FreeLLM API, OpenRouter, Groq, Google AI Studio, Ollama e outros. Envie documentos e mantenha tudo salvo no seu computador.'}</p>
              {library.assistants.length > 0 && !activeMeta?.assistantId && (
                <div className="assistant-row"><span>Começar com um assistente:</span>
                  {library.assistants.slice(0, 6).map(a => <button key={a.id} onClick={() => startAssistantChat(a)}><span className={`project-dot ${a.color}`} />{a.name}</button>)}
                </div>
              )}
              <div className="suggestion-grid">
                <button onClick={() => setDraft('Explique este assunto de forma didática, com exemplos práticos: ')}><span className="suggestion-icon violet"><Zap size={17} /></span><span><strong>Aprender algo novo</strong><small>Explicações e exemplos didáticos</small></span></button>
                <button onClick={() => setDraft('Analise este documento e apresente os principais pontos, riscos e conclusões.')}><span className="suggestion-icon blue"><FileText size={17} /></span><span><strong>Analisar documentos</strong><small>PDF, Word, Excel, LibreOffice e imagens</small></span></button>
                {user.agent
                  ? <button onClick={() => { setMode('agent'); setDraft('Crie e teste um programa que '); }}><span className="suggestion-icon amber"><Bot size={17} /></span><span><strong>Criar e testar um programa</strong><small>Modo Agente: cria os arquivos, executa e corrige</small></span></button>
                  : <button onClick={() => { setMode('code'); setDraft('Crie um programa completo que '); }}><span className="suggestion-icon amber"><Code2 size={17} /></span><span><strong>Criar um programa</strong><small>Código completo para baixar em .zip</small></span></button>}
                <button onClick={() => setDraft('Revise o texto abaixo, mantendo o sentido e melhorando a clareza:\n\n')}><span className="suggestion-icon green"><Pencil size={17} /></span><span><strong>Escrever e revisar</strong><small>Textos, e-mails e apresentações</small></span></button>
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message, index) => (
                <MessageItem key={message.id || index} message={message} isLastAssistant={message.role === 'assistant' && index === lastAssistantIndex}
                  user={user} activeId={activeId} modelInfo={modelInfo} currentModel={currentModel} models={status.models} favorites={favorites} sending={sending}
                  editing={editing === message.id} editValue={editValue}
                  onEditStart={m => { setEditing(m.id); setEditValue(m.text); }} onEditChange={setEditValue} onEditCancel={() => setEditing(null)} onEditSubmit={submitEdit}
                  onCopy={copy} onRegenerate={regenerate} onBranch={branchFrom} onRemember={rememberText} onUseVersion={useVersion} />
              ))}
              {sending && (
                <article className="message-row assistant streaming-row">
                  <div className="message-avatar assistant-avatar"><Sparkles size={16} /></div>
                  <div className="message-content">
                    <div className="message-meta"><strong>Casa GPT</strong><span className="model-tag">{currentModel?.name || selectedModel}{streaming.servedBy && streaming.servedBy !== currentModel?.id ? ` → ${streaming.servedBy}` : ''}{currentEffort && !streaming.effortIgnored ? ` · esforço ${effortLabel(currentEffort).toLowerCase()}` : ''}{webOn ? ' · internet' : ''}</span><span>gerando…</span></div>
                    <Reasoning text={streaming.reasoning} live={!streaming.text && !streaming.steps.length} />
                    <ToolSteps steps={streaming.steps} live />
                    {streaming.text && <MarkdownMessage content={streaming.text} chatId={activeId} streaming />}
                    {(!streaming.text || streaming.status) && <div className="thinking-label"><span className="thinking-pulse" /> {streaming.status || (streaming.steps.some(st => st.status === 'running') ? (streaming.steps.some(st => st.status === 'running' && ['web_search', 'read_url'].includes(st.name)) ? 'Pesquisando na internet…' : 'Trabalhando na pasta…') : streaming.steps.length ? 'Analisando o resultado…' : streaming.reasoning ? 'Raciocinando…' : 'Pensando…')}</div>}
                  </div>
                </article>
              )}
            </div>
          )}
        </section>

        <Composer
          draft={draft} setDraft={setDraft} attachments={attachments} setAttachments={setAttachments} addFiles={addFiles} dragging={dragging}
          mode={mode} onMode={next => { setMode(next); if (next === 'agent' && activeId && window.innerWidth > 1100) setWorkspaceOpen(true); }}
          user={user} sending={sending} status={status} selectedModel={selectedModel} onSelectModel={setSelectedModel} favorites={favorites}
          onToggleFavorite={toggleFavorite} onRefresh={() => refreshStatus(true)} onOpenSettings={openSettings}
          currentModel={currentModel} currentEffort={currentEffort} onEffort={chooseEffort} webOn={webOn} onToggleWeb={toggleWeb} speakOn={speakOn} onToggleSpeak={toggleSpeak} voiceChat={voiceChat} onToggleVoiceChat={toggleVoiceChat} onVoiceSend={() => sendRef.current?.()} researchOn={researchOn} onToggleResearch={toggleResearch}
          connectorsAvailable={user.admin && connectorCount > 0} canTestModels={user.admin} connectorsOn={connectorsOn} onToggleConnectors={toggleConnectors}
          skills={[{ id: 'builtin-imagem', name: 'imagem', description: 'Gera uma imagem (configure o provedor em Configurações → Geral)' }, ...library.skills]}
          dictationInterim={dictationInterim} setDictationInterim={setDictationInterim} voiceRef={voiceRef} notify={notify}
          onSend={sendMessage} onStop={stop} textareaRef={textareaRef} />
      </main>

      {artifactId && panelArtifacts.length > 0 && (
        <ArtifactPanel artifacts={panelArtifacts} activeId={artifactId} live={liveArtifact} sending={sending}
          onSelect={setArtifactId} onClose={() => setArtifactId(null)} onSaveEdit={saveArtifactEdit} notify={notify} />
      )}
      {workspaceOpen && activeId && user.agent && (
        <WorkspacePanel chatId={activeId} version={filesVersion} busy={sending && mode === 'agent'} notify={notify} onClose={() => setWorkspaceOpen(false)} />
      )}
      {settingsOpen && <SettingsModal status={status} models={status.models} user={user} notify={notify} onConnectorsChanged={refreshLibrary} onOpenChat={id => { setSettingsOpen(false); openChat(id); }} onClose={() => setSettingsOpen(false)} onSaved={() => refreshStatus(true)} />}
      {paletteOpen && (
        <Palette actions={paletteActions} projects={projects} models={status.models} chats={chats} onOpenChat={openChat}
          onOpenProject={openProject} onUseModel={m => { setSelectedModel(m.key); notify(`Modelo: ${m.name}`); }} onClose={() => setPaletteOpen(false)} />
      )}
      {libraryOpen && (
        <LibraryModal models={status.models} notify={notify} initialTab={libraryOpen} onClose={() => setLibraryOpen(null)} onChanged={refreshLibrary} onUseAssistant={startAssistantChat} />
      )}
      {personalizeOpen && <PersonalizeModal notify={notify} onClose={() => setPersonalizeOpen(false)} />}
      {accountOpen && <AccountModal user={user} notify={notify} onClose={() => setAccountOpen(false)} />}
      {projectModal && (
        <ProjectModal project={projectModal} notify={notify} onClose={() => setProjectModal(null)}
          onChanged={() => { refreshProjects(); refreshChats(); }}
          onDeleted={id => { if (view.projectId === id) setView(v => ({ ...v, projectId: '' })); if (activeMeta?.projectId === id) setActiveMeta(m => ({ ...m, projectId: '' })); refreshProjects(); refreshChats(); }} />
      )}
      {tagsFor && <TagsDialog chat={tagsFor} allTags={tags} onClose={() => setTagsFor(null)} onSave={list => { patchChat(tagsFor.id, { tags: list }); setTagsFor(null); }} />}
      {moveFor && <MoveDialog chat={moveFor} projects={projects} onClose={() => setMoveFor(null)} onMove={projectId => { patchChat(moveFor.id, { projectId }); setMoveFor(null); }} />}
      {dragging && <div className="drop-overlay"><Paperclip size={28} /> Solte para anexar</div>}
      {toast && <div className="toast-message"><Check size={15} />{toast}</div>}
    </div>
    </ArtifactContext.Provider>
  );
}
