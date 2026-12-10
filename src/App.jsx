import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowUp, Brain, Check, ChevronDown, ChevronRight, Clipboard, Download, File, FileImage, FileText,
  Menu, MessageSquare, Moon, MoreHorizontal, Paperclip, Pencil, Pin, PinOff, Plus, RefreshCw, RotateCcw,
  Search, Settings2, Sparkles, Square, Sun, Trash2, X, Zap, LogOut, Code2, FileSpreadsheet, FileArchive, Presentation, FileCode,
  Bot, FolderOpen, Globe
} from 'lucide-react';
import { ToolSteps, WorkspacePanel } from './AgentUI.jsx';
import MarkdownMessage from './MarkdownMessage.jsx';
import { extractCodeBlocks } from './codefiles.js';
import ModelPicker from './ModelPicker.jsx';
import EffortPicker, { effortLabel } from './EffortPicker.jsx';
import VoiceButton, { joinDictation } from './VoiceButton.jsx';
import SettingsModal from './SettingsModal.jsx';
import ConnectScreen from './ConnectScreen.jsx';
import LoginScreen from './LoginScreen.jsx';
import { api, fileUrl, getServer, setToken, IS_HOSTED, OfflineError, AuthError, streamPost, formatTime, prettySize, groupChats } from './api.js';

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 20;
const ACCEPT_HINT = 'PDF (inclusive digitalizado), Word, Excel, PowerPoint, LibreOffice, imagens, texto, código e .zip';

function storage(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function store(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function fileIcon(file) {
  const mime = file.type || file.mime || '';
  const name = String(file.name || '').toLowerCase();
  if (mime.startsWith('image/') || file.kind === 'image') return <FileImage size={15} />;
  if (file.kind === 'sheet' || /\.(xlsx?|xlsm|ods|csv|tsv|numbers)$/.test(name)) return <FileSpreadsheet size={15} />;
  if (/\.(pptx?|odp|key)$/.test(name)) return <Presentation size={15} />;
  if (file.kind === 'zip' || name.endsWith('.zip')) return <FileArchive size={15} />;
  if (mime.includes('pdf') || mime.startsWith('text/') || ['text', 'pdf', 'office', 'doc'].includes(file.kind) || /\.(docx?|odt|rtf|pdf|txt|md)$/.test(name)) return <FileText size={15} />;
  return <File size={15} />;
}

const DOWNLOADS = [
  { format: 'docx', label: 'Word (.docx)', icon: FileText },
  { format: 'odt', label: 'LibreOffice Writer (.odt)', icon: FileText },
  { format: 'pdf', label: 'PDF', icon: FileText },
  { format: 'xlsx', label: 'Excel (.xlsx)', icon: FileSpreadsheet, needs: 'table' },
  { format: 'ods', label: 'LibreOffice Calc (.ods)', icon: FileSpreadsheet, needs: 'table' },
  { format: 'pptx', label: 'PowerPoint (.pptx)', icon: Presentation },
  { format: 'odp', label: 'LibreOffice Impress (.odp)', icon: Presentation },
  { format: 'md', label: 'Markdown (.md)', icon: FileCode },
  { format: 'zip', label: 'Códigos (.zip)', icon: FileArchive, needs: 'code' }
];

/** Menu "Baixar" de uma resposta (messageId) ou da conversa inteira. */
function DownloadMenu({ chatId, messageId, text, texts, compact }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const all = texts || [text || ''];
  const hasCode = all.some(t => extractCodeBlocks(t).some(b => b.code.trim()));
  const hasTable = all.some(t => /^\s*\|.*\|\s*$/m.test(t) && /^\s*\|?\s*:?-{3,}/m.test(t));
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  if (!chatId) return null;
  const items = DOWNLOADS.filter(d => !d.needs || (d.needs === 'code' ? hasCode : hasTable));
  return (
    <span className={`download-menu ${compact ? 'compact' : ''}`} ref={ref}>
      {compact
        ? <button className="icon-button" onClick={() => setOpen(o => !o)} title="Baixar conversa"><Download size={17} /></button>
        : <button onClick={() => setOpen(o => !o)}><Download size={13} /> Baixar <ChevronDown size={12} /></button>}
      {open && (
        <div className="download-dropdown">
          <div className="download-title">{messageId ? 'Baixar esta resposta como' : 'Baixar a conversa como'}</div>
          {items.map(({ format, label, icon: Icon }) => (
            <a key={format} href={fileUrl(`/chats/${chatId}/download?format=${format}${messageId ? `&message=${encodeURIComponent(messageId)}` : ''}`)} onClick={() => setOpen(false)}>
              <Icon size={14} /> {format === 'zip' && !messageId ? 'Projeto com todos os códigos (.zip)' : label}
            </a>
          ))}
        </div>
      )}
    </span>
  );
}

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

function Reasoning({ text, live }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <div className={`reasoning ${open ? 'open' : ''}`}>
      <button onClick={() => setOpen(o => !o)}>
        <Brain size={13} /> {live ? 'Raciocinando…' : 'Raciocínio do modelo'} {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && <div className="reasoning-text">{text}</div>}
    </div>
  );
}

export default function App() {
  const [status, setStatus] = useState({ loading: true, models: [], providers: [], favorites: [] });
  const [chats, setChats] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [dictationInterim, setDictationInterim] = useState('');
  const voiceRef = useRef(null);
  const [attachments, setAttachments] = useState([]);
  const [selectedModel, setSelectedModel] = useState(() => storage('casa-gpt-model', ''));
  // Esforço de raciocínio escolhido para cada modelo ({ "provedor::modelo": "high" }).
  // Internet ligada ou desligada (vale para todos os modelos; fica salvo neste navegador).
  const [webOn, setWebOn] = useState(() => storage('casa-gpt-web', '0') === '1');
  const [efforts, setEfforts] = useState(() => { try { return JSON.parse(storage('casa-gpt-effort', '{}')) || {}; } catch { return {}; } });
  const [favorites, setFavorites] = useState([]);
  const [streaming, setStreaming] = useState(null); // { text, reasoning, servedBy, status }
  const [mode, setMode] = useState('chat');
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [filesVersion, setFilesVersion] = useState(0);
  const [search, setSearch] = useState('');
  const [theme, setTheme] = useState(() => storage('casa-gpt-theme', 'dark'));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [menuChat, setMenuChat] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [dragging, setDragging] = useState(false);
  const [offline, setOffline] = useState(null);
  const [user, setUser] = useState(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [loginMessage, setLoginMessage] = useState('');
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const scrollRef = useRef(null);
  const abortRef = useRef(null);
  const stickToBottom = useRef(true);
  const toastTimer = useRef(null);

  const sending = streaming !== null;
  const activeChat = chats.find(c => c.id === activeId);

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
    try {
      const data = await api('/chats');
      setChats(data.chats || []);
    } catch (error) {
      if (!(error instanceof AuthError)) notify(error.message);
    }
  }, [notify]);

  // Conecta ao programa: verifica a sessão; sem sessão, mostra a tela de login.
  const connect = useCallback(async () => {
    setStatus(s => ({ ...s, loading: true }));
    try {
      const { user: me } = await api('/auth/me');
      setUser(me);
      setNeedLogin(false);
      setOffline(null);
      if (await refreshStatus()) refreshChats();
    } catch (error) {
      setStatus(s => ({ ...s, loading: false }));
      if (error instanceof AuthError) { setUser(null); setNeedLogin(true); setOffline(null); }
      else setOffline(error.message);
    }
  }, [refreshStatus, refreshChats]);
  useEffect(() => { connect(); }, [connect]);

  function resetView() {
    abortRef.current?.abort();
    setChats([]); setActiveId(null); setMessages([]); setDraft(''); setAttachments([]); setSettingsOpen(false);
  }

  // Sessão expirada ou senha trocada no users.json: volta para o login.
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
    if (user?.admin) setSettingsOpen(true);
    else notify('Apenas administradores podem alterar as configurações.');
  }

  // Atalhos: ⌘/Ctrl+K nova conversa, ⌘/Ctrl+, configurações.
  useEffect(() => {
    const onKey = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); newChat(); }
      if ((event.metaKey || event.ctrlKey) && event.key === ',') { event.preventDefault(); openSettings(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Fecha o menu de contexto ao clicar fora.
  useEffect(() => {
    if (!menuChat) return;
    const close = () => setMenuChat(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuChat]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  // Ajusta a altura do campo de texto ao conteúdo.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);

  function onScroll() {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  const visibleChats = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return groupChats(term ? chats.filter(c => (c.title || '').toLocaleLowerCase('pt-BR').includes(term)) : chats);
  }, [chats, search]);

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

  function newChat() {
    if (sending) { notify('Aguarde a resposta atual terminar (ou interrompa).'); return; }
    setActiveId(null);
    setMessages([]);
    setDraft('');
    setAttachments([]);
    setEditing(null);
    setMode(m => (m === 'agent' && user?.agent ? 'agent' : 'chat'));
    setWorkspaceOpen(false);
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
      setMessages(chat.messages || []);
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
            setChats(prev => {
              const exists = prev.some(c => c.id === chatId);
              const entry = { id: chatId, title: event.chat.title, updatedAt: Date.now(), pinned: false };
              return exists ? prev.map(c => c.id === chatId ? { ...c, title: event.chat.title, updatedAt: Date.now() } : c) : [entry, ...prev];
            });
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
    }
    abortRef.current = null;
    setStreaming(null);
    setFilesVersion(v => v + 1);
    refreshChats();
  }

  async function sendMessage(textOverride) {
    // Se o ditado estiver ligado, para e inclui o trecho que ainda estava sendo reconhecido.
    const spoken = textOverride === undefined ? voiceRef.current?.stopAndFlush?.() || '' : '';
    const text = (textOverride ?? joinDictation(draft, spoken)).trim();
    if ((!text && !attachments.length) || sending) return;
    if (!selectedModel) { openSettings(); notify('Selecione um modelo ou ative um provedor.'); return; }
    let chatId = activeId;
    if (!chatId) {
      try {
        const { chat } = await api('/chats', { method: 'POST', json: { title: 'Nova conversa' } });
        chatId = chat.id;
        setActiveId(chatId);
      } catch (error) { notify(error.message); return; }
    }
    const form = new FormData();
    form.append('text', text);
    form.append('model', selectedModel);
    form.append('mode', mode);
    if (currentEffort) form.append('effort', currentEffort);
    if (webOn) form.append('web', '1');
    attachments.forEach(file => form.append('files', file));
    setMessages(prev => [...prev, { id: `local-${Date.now()}`, role: 'user', text, files: attachments.map(f => ({ name: f.name, mime: f.type, size: f.size })), createdAt: Date.now() }]);
    setDraft('');
    setAttachments([]);
    await runStream(chatId, form);
  }

  async function regenerate() {
    if (sending || !activeId) return;
    setMessages(prev => {
      const copy = [...prev];
      while (copy.length && copy.at(-1).role === 'assistant') copy.pop();
      return copy;
    });
    const form = new FormData();
    form.append('model', selectedModel);
    form.append('mode', mode);
    if (currentEffort) form.append('effort', currentEffort);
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
      await sendMessage(text);
    } catch (error) {
      notify(error.message);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function deleteChat(id) {
    if (!window.confirm('Excluir esta conversa e seus anexos permanentemente?')) return;
    try {
      await api(`/chats/${id}`, { method: 'DELETE' });
      if (activeId === id) { setActiveId(null); setMessages([]); }
      await refreshChats();
    } catch (error) { notify(error.message); }
  }

  async function togglePin(chat) {
    await api(`/chats/${chat.id}`, { method: 'PATCH', json: { pinned: !chat.pinned } }).catch(e => notify(e.message));
    refreshChats();
  }

  async function saveRename(id) {
    const title = renameValue.trim();
    setRenaming(null);
    if (!title) return;
    await api(`/chats/${id}`, { method: 'PATCH', json: { title } }).catch(e => notify(e.message));
    refreshChats();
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

  if (offline) return <ConnectScreen error={offline} checking={status.loading} onRetry={connect} />;
  if (needLogin || !user) {
    if (!needLogin) return <div className="connect-screen"><div className="thinking-label"><span className="thinking-pulse" /> Conectando…</div></div>;
    return <LoginScreen message={loginMessage} onLogin={me => { setLoginMessage(''); setUser(me); setNeedLogin(false); connect(); }} />;
  }

  return (
    <div className="app-shell"
      onDragOver={e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={e => { if (e.currentTarget === e.target || !e.relatedTarget) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}>
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Sparkles size={19} strokeWidth={2.1} /></div>
          <div className="brand-copy"><strong>Casa GPT</strong><span>Seu espaço de IA · v{status.version || '2'}</span></div>
          <button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu"><X size={18} /></button>
        </div>

        <button className="new-chat-button" onClick={newChat}>
          <Plus size={17} /> <span>Nova conversa</span> <span className="shortcut">⌘ K</span>
        </button>

        <div className="history-heading"><span>Conversas</span><span className="count">{chats.length}</span></div>
        <div className="history-search">
          <Search size={15} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar conversas" />
          {search && <button onClick={() => setSearch('')} aria-label="Limpar busca"><X size={13} /></button>}
        </div>
        <div className="history-list">
          {visibleChats.length === 0 ? (
            <div className="history-empty">{search ? 'Nenhuma conversa encontrada.' : 'Suas conversas aparecerão aqui.'}</div>
          ) : visibleChats.map(([group, items]) => (
            <div className="history-group" key={group}>
              <div className="history-group-label">{group}</div>
              {items.map(chat => (
                <div className={`history-item-wrap ${activeId === chat.id ? 'active' : ''}`} key={chat.id}>
                  {renaming === chat.id ? (
                    <form className="rename-form" onSubmit={e => { e.preventDefault(); saveRename(chat.id); }}>
                      <input autoFocus value={renameValue} onChange={e => setRenameValue(e.target.value)} onBlur={() => saveRename(chat.id)} onKeyDown={e => e.key === 'Escape' && setRenaming(null)} />
                      <button type="submit" aria-label="Salvar nome"><Check size={14} /></button>
                    </form>
                  ) : (
                    <>
                      <button className="history-item" onClick={() => openChat(chat.id)} onDoubleClick={() => { setRenaming(chat.id); setRenameValue(chat.title); }}>
                        {chat.pinned ? <Pin size={14} /> : <MessageSquare size={14} />}
                        <span>{chat.title}</span>
                      </button>
                      <button className="history-more" onClick={e => { e.stopPropagation(); setMenuChat(menuChat === chat.id ? null : chat.id); }} aria-label="Opções"><MoreHorizontal size={16} /></button>
                      {menuChat === chat.id && (
                        <div className="chat-context-menu" onClick={e => e.stopPropagation()}>
                          <button onClick={() => { setMenuChat(null); togglePin(chat); }}>{chat.pinned ? <><PinOff size={14} /> Desafixar</> : <><Pin size={14} /> Fixar</>}</button>
                          <button onClick={() => { setMenuChat(null); setRenaming(chat.id); setRenameValue(chat.title); }}><Pencil size={14} /> Renomear</button>
                          <a href={fileUrl(`/chats/${chat.id}/export`)} onClick={() => setMenuChat(null)}><Download size={14} /> Exportar (.md)</a>
                          <button className="danger-item" onClick={() => { setMenuChat(null); deleteChat(chat.id); }}><Trash2 size={14} /> Excluir</button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="sidebar-bottom">
          <button className={`connection-card ${enabledProviders.length ? 'connected' : 'disconnected'}`} onClick={() => openSettings()}>
            <span className="connection-dot" />
            <div>
              <strong>{status.loading ? 'Verificando provedores…' : enabledProviders.length ? `${enabledProviders.length} provedor(es) · ${status.models.length} modelos` : 'Nenhum provedor ativo'}</strong>
              <span>{enabledProviders.length ? enabledProviders.map(p => p.name).join(', ') : 'Clique para configurar'}</span>
            </div>
            <Settings2 size={15} />
          </button>
          <div className="user-card">
            <span className="user-avatar-sm">{(user.name || user.username).slice(0, 1).toUpperCase()}</span>
            <div><strong>{user.name}</strong><small>{user.username}{user.admin ? ' · admin' : ''}</small></div>
            <button className="icon-button small" onClick={signOut} title="Sair"><LogOut size={15} /></button>
          </div>
          <div className="sidebar-footer">
            <span title={IS_HOSTED ? `Conectado ao programa em ${getServer()}` : 'Rodando no seu computador'}>{IS_HOSTED ? 'SITE · PROGRAMA LOCAL' : 'CASA GANZÁ · LOCAL'}</span>
            <button className="icon-button small" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Alternar tema">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
          </div>
        </div>
      </aside>

      {sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu" />}

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Abrir menu"><Menu size={19} /></button>
            <div className="mobile-brand"><span className="brand-mark small-mark"><Sparkles size={15} /></span></div>
            <ModelPicker status={status} selected={selectedModel} onSelect={setSelectedModel} favorites={favorites}
              onToggleFavorite={toggleFavorite} onRefresh={() => refreshStatus(true)} onOpenSettings={() => openSettings()} />
          </div>
          <div className="topbar-title">{activeChat?.title || (activeId ? 'Conversa' : '')}</div>
          <div className="topbar-right">
            {activeId && user.agent && (mode === 'agent' || workspaceOpen) && (
              <button className={`icon-button ws-toggle ${workspaceOpen ? 'active' : ''}`} onClick={() => setWorkspaceOpen(o => !o)} title="Arquivos da pasta de trabalho"><FolderOpen size={17} /></button>
            )}
            {activeId && <DownloadMenu compact chatId={activeId} texts={messages.filter(m => m.role === 'assistant').map(m => m.text || '')} />}
            <button className="icon-button" onClick={newChat} title="Nova conversa"><Plus size={18} /></button>
            {user.admin && <button className="icon-button" onClick={() => openSettings()} title="Configurações (⌘ ,)"><Settings2 size={17} /></button>}
          </div>
        </header>

        <section className={`conversation-area ${isEmpty ? 'conversation-empty' : ''}`} ref={scrollRef} onScroll={onScroll}>
          {isEmpty ? (
            <div className="welcome-content">
              <div className="welcome-orb"><Sparkles size={27} /></div>
              <div className="eyebrow">SEU ASSISTENTE PESSOAL</div>
              <h1>O que vamos <span>explorar</span> hoje?</h1>
              <p>Converse com modelos do FreeLLM API, OpenRouter, Groq, Google AI Studio, Ollama e outros. Envie documentos e mantenha tudo salvo no seu computador.</p>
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
              {messages.map((message, index) => {
                const info = message.role === 'assistant' ? modelInfo(`${message.providerID}::${message.model}`) : null;
                return (
                  <article className={`message-row ${message.role}`} key={message.id || index}>
                    <div className={`message-avatar ${message.role === 'assistant' ? 'assistant-avatar' : 'user-avatar'}`}>{message.role === 'assistant' ? <Sparkles size={16} /> : <span>{(user.name || user.username).slice(0, 1).toUpperCase()}</span>}</div>
                    <div className="message-content">
                      <div className="message-meta">
                        <strong>{message.role === 'assistant' ? 'Casa GPT' : 'Você'}</strong>
                        {message.role === 'assistant' && message.model && <span className="model-tag">{info?.name || message.model}{message.servedBy ? ` → ${message.servedBy}` : ''} · {message.providerName || message.providerID}{message.effort ? ` · esforço ${effortLabel(message.effort).toLowerCase()}` : ''}{message.web ? ' · internet' : ''}</span>}
                        {message.role === 'assistant' && message.webIgnored && <span className="effort-note" title="O modelo não aceita ferramentas; a resposta veio sem pesquisar na internet.">sem internet (modelo não aceita)</span>}
                        {message.role === 'assistant' && message.effortIgnored && <span className="effort-note" title="O provedor recusou o esforço escolhido; a resposta veio no padrão do modelo.">esforço {effortLabel(message.effortIgnored).toLowerCase()} não aceito</span>}
                        {message.createdAt && <span>{formatTime(message.createdAt)}</span>}
                      </div>
                      {message.reasoning && <Reasoning text={message.reasoning} />}
                      {message.steps?.length > 0 && <ToolSteps steps={message.steps} />}
                      {editing === message.id ? (
                        <div className="edit-box">
                          <textarea autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} rows={Math.min(10, editValue.split('\n').length + 1)} />
                          <div><button className="secondary-button" onClick={() => setEditing(null)}>Cancelar</button><button className="primary-button" onClick={() => submitEdit(message)}>Enviar</button></div>
                        </div>
                      ) : message.text ? <MarkdownMessage content={message.text} chatId={activeId} /> : null}
                      {message.files?.length > 0 && (
                        <div className="message-files">
                          {message.files.map((file, i) => file.kind === 'image' && file.stored && activeId
                            ? <a key={i} href={fileUrl(`/chats/${activeId}/files/${file.stored}`)} target="_blank" rel="noreferrer" className="message-image"><img src={fileUrl(`/chats/${activeId}/files/${file.stored}`)} alt={file.name} /></a>
                            : <span className="message-file" key={i} title={file.note || (file.ocr ? 'Texto reconhecido por OCR' : '')}>{fileIcon(file)}{file.name}{file.ocr && <span className="ocr-badge">OCR</span>}{file.note && <AlertCircle size={12} className="warn" />}</span>)}
                        </div>
                      )}
                      {message.stopped && <div className="message-note">Resposta interrompida.</div>}
                      {message.error && <div className="message-error"><AlertCircle size={14} /><span>{message.error}</span></div>}
                      {editing !== message.id && (
                        <div className="message-actions">
                          {message.text && <button onClick={() => copy(message.text)}><Clipboard size={13} /> Copiar</button>}
                          {message.role === 'assistant' && message.text && activeId && !String(message.id).startsWith('err-') && <DownloadMenu chatId={activeId} messageId={message.id} text={message.text} />}
                          {message.role === 'user' && !sending && !String(message.id).startsWith('local-') && <button onClick={() => { setEditing(message.id); setEditValue(message.text); }}><Pencil size={13} /> Editar</button>}
                          {message.role === 'assistant' && index === lastAssistantIndex && !sending && <button onClick={regenerate}><RotateCcw size={13} /> Refazer{currentModel && info?.key !== currentModel.key ? ` com ${currentModel.name}` : ''}</button>}
                          {message.role === 'assistant' && (message.durationMs || message.usage) && (
                            <span className="message-stats">{message.durationMs ? `${(message.durationMs / 1000).toFixed(1)} s` : ''}{message.usage?.total_tokens ? ` · ${message.usage.total_tokens} tokens` : ''}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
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

        <footer className="composer-area">
          {!status.loading && !status.models.length && (
            <button className="connect-inline" onClick={() => openSettings()}><AlertCircle size={15} /> Nenhum modelo disponível. <span>Configurar provedores</span></button>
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
            {dictationInterim && <div className="dictation-live" aria-live="polite"><span className="thinking-pulse" /> {dictationInterim}</div>}
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(); } }}
              onPaste={e => { const files = Array.from(e.clipboardData?.files || []); if (files.length) { e.preventDefault(); addFiles(files); } }}
              placeholder={dragging ? 'Solte os arquivos aqui…' : PLACEHOLDERS[mode]}
              rows={1}
            />
            <div className="composer-toolbar">
              <div className="composer-tools">
                <input ref={fileInputRef} type="file" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
                <button className="composer-tool" onClick={() => fileInputRef.current?.click()} disabled={attachments.length >= MAX_FILES || sending} title={`Anexar até ${MAX_FILES} arquivos: ${ACCEPT_HINT}`}><Paperclip size={17} /><span>Anexar</span></button>
                <ModeSwitch mode={mode} onChange={next => { setMode(next); if (next === 'agent' && activeId && window.innerWidth > 1100) setWorkspaceOpen(true); }} allowAgent={user.agent} disabled={sending} />
                <span className="composer-divider" />
                <ModelPicker variant="composer" status={status} selected={selectedModel} onSelect={setSelectedModel} favorites={favorites}
                  onToggleFavorite={toggleFavorite} onRefresh={() => refreshStatus(true)} onOpenSettings={() => openSettings()} />
                <EffortPicker model={currentModel} value={currentEffort} onChange={chooseEffort} disabled={sending} />
                <button className={`web-toggle ${webOn ? 'on' : ''}`} disabled={sending} aria-pressed={webOn}
                  onClick={() => setWebOn(on => { store('casa-gpt-web', on ? '0' : '1'); notify(on ? 'Internet desligada: o modelo responde só com o que sabe.' : 'Internet ligada: o modelo pode pesquisar e ler páginas e PDFs para responder.'); return !on; })}
                  title={webOn ? 'Internet ligada: o modelo pesquisa e lê páginas quando precisa. Clique para desligar.' : 'Ligar a internet: o modelo pode pesquisar e ler páginas e PDFs para responder.'}>
                  <Globe size={14} /><span>Internet</span>
                </button>
              </div>
              <div className="composer-actions">
                <span className="enter-hint">Enter envia · Shift + Enter quebra linha</span>
                <VoiceButton ref={voiceRef} disabled={sending} notify={notify}
                  onAppend={text => setDraft(current => joinDictation(current, text))} onInterim={setDictationInterim} />
                {sending
                  ? <button className="send-button stop-button" onClick={stop} title="Interromper resposta"><Square size={14} fill="currentColor" /></button>
                  : <button className="send-button" onClick={() => sendMessage()} disabled={!selectedModel || (!draft.trim() && !attachments.length)} title="Enviar"><ArrowUp size={18} /></button>}
              </div>
            </div>
          </div>
          <div className="composer-disclaimer">A IA pode cometer erros. Confira informações importantes. O uso segue as regras e os limites de cada provedor.</div>
        </footer>
      </main>

      {workspaceOpen && activeId && user.agent && (
        <WorkspacePanel chatId={activeId} version={filesVersion} busy={sending && mode === 'agent'} notify={notify} onClose={() => setWorkspaceOpen(false)} />
      )}
      {settingsOpen && <SettingsModal status={status} models={status.models} notify={notify} onClose={() => setSettingsOpen(false)} onSaved={() => refreshStatus(true)} />}
      {dragging && <div className="drop-overlay"><Paperclip size={28} /> Solte para anexar</div>}
      {toast && <div className="toast-message"><Check size={15} />{toast}</div>}
    </div>
  );
}
