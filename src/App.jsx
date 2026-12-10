import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Archive, ArrowDown, ArrowUp, Check, ChevronDown, CircleHelp,
  Clipboard, File, FileImage, FileText, LoaderCircle, Menu, MessageSquare,
  Moon, MoreHorizontal, Paperclip, Pencil, Plus, Search, Send, Settings2,
  Sparkles, Square, Sun, Trash2, X, Zap
} from 'lucide-react';
import MarkdownMessage from './MarkdownMessage.jsx';

const API = '/api';
const MAX_FILE_BYTES = 20 * 1024 * 1024;

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, options);
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(payload?.error || payload?.message || `Erro HTTP ${response.status}`);
  return payload;
}

function formatTime(value) {
  if (!value) return '';
  const date = typeof value === 'number' ? new Date(value < 1e12 ? value * 1000 : value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function fileIcon(file) {
  const mime = file.type || file.mime || '';
  if (mime.startsWith('image/')) return <FileImage size={16} />;
  if (mime.includes('pdf') || mime.startsWith('text/')) return <FileText size={16} />;
  return <File size={16} />;
}

function prettySize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function groupChats(chats) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86400000;
  const weekStart = todayStart - 7 * 86400000;
  const groups = { Hoje: [], Ontem: [], 'Últimos 7 dias': [], Anteriores: [] };
  chats.forEach(chat => {
    const timestamp = Number(chat.updatedAt || chat.createdAt || 0);
    const millis = timestamp < 1e12 ? timestamp * 1000 : timestamp;
    if (millis >= todayStart) groups.Hoje.push(chat);
    else if (millis >= yesterdayStart) groups.Ontem.push(chat);
    else if (millis >= weekStart) groups['Últimos 7 dias'].push(chat);
    else groups.Anteriores.push(chat);
  });
  return Object.entries(groups).filter(([, items]) => items.length);
}

export default function App() {
  const [status, setStatus] = useState({ loading: true, ok: false, authenticated: false, models: [] });
  const [chats, setChats] = useState([]);
  const [activeChat, setActiveChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [sending, setSending] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [search, setSearch] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('casa-gpt-theme') || 'dark');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [menuChat, setMenuChat] = useState(null);
  const [renamingChat, setRenamingChat] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const messagesEndRef = useRef(null);
  const eventSourceRef = useRef(null);
  const sendingRef = useRef(false);
  const activeChatRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('casa-gpt-theme', theme);
  }, [theme]);

  const notify = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3600);
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const data = await api('/status');
      setStatus({ ...data, loading: false });
      const selectedStillAvailable = data.models?.some(model => `${model.providerID}/${model.id}` === selectedModel);
      if (data.models?.length && (!selectedModel || !selectedStillAvailable)) {
        const defaultModel = data.models.find(model => `${model.providerID}/${model.id}` === data.defaultModel);
        const first = defaultModel || data.models[0];
        setSelectedModel(`${first.providerID}/${first.id}`);
      } else if (!data.models?.length && selectedModel) {
        setSelectedModel('');
      }
      return data;
    } catch (error) {
      setStatus({ loading: false, ok: false, authenticated: false, models: [], message: error.message });
      return null;
    }
  }, [selectedModel]);

  const refreshChats = useCallback(async () => {
    try {
      const data = await api('/chats');
      setChats(data.chats || []);
      return data.chats || [];
    } catch (error) {
      if (!String(error.message).includes('OpenCode')) notify(error.message);
      return [];
    }
  }, [notify]);

  const loadMessages = useCallback(async (chatID) => {
    if (!chatID) return [];
    const data = await api(`/chats/${encodeURIComponent(chatID)}/messages`);
    const loaded = data.messages || [];
    setMessages(loaded);
    return loaded;
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshChats();
  }, []);

  useEffect(() => {
    activeChatRef.current = activeChat;
  }, [activeChat]);

  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  useEffect(() => {
    const events = new EventSource(`${API}/events`);
    eventSourceRef.current = events;
    events.onmessage = (messageEvent) => {
      try {
        const event = JSON.parse(messageEvent.data);
        const type = event.type || event.event || '';
        const data = event.data || event.properties || event;
        const sessionID = data.sessionID || data.session?.id || data.sessionId || event.sessionID;
        if (sessionID && sessionID !== activeChatRef.current) return;

        if (type === 'session.text.delta') {
          const delta = data.delta || data.textDelta || data.text || data.content || '';
          if (typeof delta === 'string' && delta) setStreamText(previous => previous + delta);
        }
        if (type === 'session.execution.succeeded' || type === 'session.execution.failed' || type === 'session.execution.interrupted' || type === 'session.idle') {
          const chatID = sessionID || activeChatRef.current;
          if (chatID) {
            loadMessages(chatID).catch(() => {});
            refreshChats();
          }
          setSending(false);
        }
      } catch {
        // Eventos desconhecidos são ignorados; o polling de mensagens continua funcionando.
      }
    };
    events.onerror = () => {
      // EventSource tenta reconectar automaticamente.
    };
    return () => events.close();
  }, [loadMessages, refreshChats]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, streamText, sending]);

  useEffect(() => {
    if (!sending || !activeChat) return;
    let cancelled = false;
    let attempts = 0;
    const poll = async () => {
      while (!cancelled && attempts < 300) {
        attempts += 1;
        await new Promise(resolve => window.setTimeout(resolve, 900));
        if (cancelled) break;
        try {
          const [messageData, activeData] = await Promise.all([
            api(`/chats/${encodeURIComponent(activeChat)}/messages`),
            api(`/chats/${encodeURIComponent(activeChat)}/active`)
          ]);
          const loaded = messageData.messages || [];
          if (loaded.length) setMessages(loaded);
          if (!activeData.active && attempts > 1) {
            if (loaded.length) setMessages(loaded);
            setSending(false);
            setStreamText('');
            refreshChats();
            break;
          }
        } catch {
          // Falhas transitórias durante uma resposta não encerram o polling.
        }
      }
      if (attempts >= 300 && !cancelled) {
        setSending(false);
        notify('A resposta ainda pode estar sendo processada. Atualize a conversa para conferir.');
      }
    };
    poll();
    return () => { cancelled = true; };
  }, [sending, activeChat, refreshChats, notify]);

  const visibleChats = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    const filtered = term ? chats.filter(chat => (chat.title || '').toLocaleLowerCase('pt-BR').includes(term)) : chats;
    return groupChats(filtered);
  }, [chats, search]);

  const selectedModelInfo = useMemo(() => {
    const [providerID, ...rest] = selectedModel.split('/');
    const id = rest.join('/');
    return status.models?.find(model => model.providerID === providerID && model.id === id) || null;
  }, [selectedModel, status.models]);

  async function createChat() {
    try {
      const data = await api('/chats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Nova conversa' }) });
      const chat = data.chat;
      if (!chat?.id) throw new Error('O OpenCode não retornou o identificador da conversa.');
      setActiveChat(chat.id);
      setMessages([]);
      setStreamText('');
      setSending(false);
      setDraft('');
      setAttachments([]);
      setSidebarOpen(false);
      await refreshChats();
      textareaRef.current?.focus();
    } catch (error) {
      notify(error.message);
    }
  }

  async function openChat(chatID) {
    if (sending && activeChat !== chatID) {
      notify('Aguarde a resposta atual terminar antes de trocar de conversa.');
      return;
    }
    setActiveChat(chatID);
    setStreamText('');
    setSidebarOpen(false);
    try {
      await loadMessages(chatID);
    } catch (error) {
      notify(error.message);
    }
  }

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []);
    const valid = incoming.filter(file => {
      if (file.size > MAX_FILE_BYTES) {
        notify(`${file.name} excede o limite de 20 MB.`);
        return false;
      }
      return true;
    });
    setAttachments(previous => [...previous, ...valid].slice(0, 5));
  }

  async function sendMessage() {
    const text = draft.trim();
    if ((!text && attachments.length === 0) || sending) return;
    if (!selectedModel) {
      setHelpOpen(true);
      notify('Nenhum modelo disponível. Conecte um provedor e selecione um modelo.');
      return;
    }

    let chatID = activeChat;
    if (!chatID) {
      try {
        const created = await api('/chats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Nova conversa' }) });
        chatID = created.chat.id;
        setActiveChat(chatID);
      } catch (error) {
        notify(error.message);
        return;
      }
    }

    const pendingFiles = attachments.map(file => ({ name: file.name, type: file.type, size: file.size }));
    const optimisticUser = { id: `local-${Date.now()}`, role: 'user', text, files: pendingFiles, createdAt: Date.now() };
    setMessages(previous => [...previous, optimisticUser, { id: `pending-${Date.now()}`, role: 'assistant', text: '', files: [], pending: true }]);
    setDraft('');
    setAttachments([]);
    setSending(true);
    setStreamText('');

    try {
      const form = new FormData();
      form.append('text', text);
      const [providerID, ...modelParts] = selectedModel.split('/');
      form.append('providerID', providerID || 'openai');
      form.append('modelID', modelParts.join('/'));
      pendingFiles.forEach((_file, index) => form.append('files', attachments[index]));
      const response = await api(`/chats/${encodeURIComponent(chatID)}/messages`, { method: 'POST', body: form });
      if (!response.queued) throw new Error('A mensagem não foi encaminhada ao OpenCode.');
      refreshChats();
    } catch (error) {
      setSending(false);
      setMessages(previous => [...previous.filter(message => !message.pending), { id: `error-${Date.now()}`, role: 'assistant', text: `Não consegui enviar a mensagem.\n\n**Detalhe:** ${error.message}`, error: true }]);
      notify(error.message);
    }
  }

  async function stopGeneration() {
    if (!activeChat) return;
    try {
      await api(`/chats/${encodeURIComponent(activeChat)}/stop`, { method: 'POST' });
    } catch (error) {
      notify(error.message);
    }
    setSending(false);
    setStreamText('');
    loadMessages(activeChat).catch(() => {});
  }

  async function deleteChat(chatID) {
    if (!window.confirm('Excluir esta conversa permanentemente?')) return;
    try {
      await api(`/chats/${encodeURIComponent(chatID)}`, { method: 'DELETE' });
      if (activeChat === chatID) {
        setActiveChat(null);
        setMessages([]);
        setSending(false);
      }
      setMenuChat(null);
      await refreshChats();
    } catch (error) {
      notify(error.message);
    }
  }

  function beginRename(chat) {
    setRenamingChat(chat.id);
    setRenameValue(chat.title || '');
    setMenuChat(null);
  }

  async function saveRename(chatID) {
    if (!renameValue.trim()) return;
    try {
      await api(`/chats/${encodeURIComponent(chatID)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: renameValue.trim() })
      });
      setRenamingChat(null);
      await refreshChats();
    } catch (error) {
      notify(error.message);
    }
  }

  function handleComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      sendMessage();
    }
  }

  function copyMessage(text) {
    navigator.clipboard.writeText(text).then(() => notify('Resposta copiada.')).catch(() => notify('Não foi possível copiar.'));
  }

  const messagesForDisplay = messages.filter(message => !message.pending);
  const isEmpty = !activeChat || messages.length === 0;

  return (
    <div className="app-shell" data-theme={theme}>
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Sparkles size={19} strokeWidth={2.1} /></div>
          <div className="brand-copy"><strong>Casa GPT</strong><span>Seu espaço de IA</span></div>
          <button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu"><X size={18} /></button>
        </div>

        <button className="new-chat-button" onClick={createChat}>
          <Plus size={17} /> <span>Nova conversa</span> <span className="shortcut">⌘ K</span>
        </button>

        <div className="history-heading">
          <span>Conversas</span>
          <button className="icon-button small" onClick={refreshChats} title="Atualizar histórico"><Archive size={15} /></button>
        </div>
        <div className="history-search">
          <Search size={15} />
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar conversas" />
          {search && <button onClick={() => setSearch('')} aria-label="Limpar busca"><X size={13} /></button>}
        </div>
        <div className="history-list">
          {visibleChats.length === 0 ? (
            <div className="history-empty">{search ? 'Nenhuma conversa encontrada.' : 'Suas conversas aparecerão aqui.'}</div>
          ) : visibleChats.map(([group, items]) => (
            <div className="history-group" key={group}>
              <div className="history-group-label">{group}</div>
              {items.map(chat => (
                <div className={`history-item-wrap ${activeChat === chat.id ? 'active' : ''}`} key={chat.id}>
                  {renamingChat === chat.id ? (
                    <form className="rename-form" onSubmit={event => { event.preventDefault(); saveRename(chat.id); }}>
                      <input autoFocus value={renameValue} onChange={event => setRenameValue(event.target.value)} onBlur={() => saveRename(chat.id)} />
                      <button type="submit" aria-label="Salvar nome"><Check size={14} /></button>
                    </form>
                  ) : (
                    <>
                      <button className="history-item" onClick={() => openChat(chat.id)}>
                        <MessageSquare size={15} />
                        <span>{chat.title}</span>
                      </button>
                      <button className="history-more" onClick={() => setMenuChat(menuChat === chat.id ? null : chat.id)} aria-label="Opções da conversa"><MoreHorizontal size={16} /></button>
                      {menuChat === chat.id && (
                        <div className="chat-context-menu">
                          <button onClick={() => beginRename(chat)}><Pencil size={14} /> Renomear</button>
                          <button className="danger-item" onClick={() => deleteChat(chat.id)}><Trash2 size={14} /> Excluir</button>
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
          <div className={`connection-card ${status.authenticated ? 'connected' : 'disconnected'}`}>
            <span className="connection-dot" />
            <div><strong>{status.authenticated ? 'Provedor conectado' : 'Nenhum provedor'}</strong><span>{status.authenticated ? (status.connectedProviders || []).join(', ') : 'Configure um provedor de IA'}</span></div>
            <button className="icon-button small" onClick={() => setHelpOpen(true)} title="Ajuda de conexão"><CircleHelp size={15} /></button>
          </div>
          <div className="sidebar-footer">
            <span>CASA GANZÁ · LOCAL</span>
            <button className="icon-button small" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Alternar tema">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
          </div>
        </div>
      </aside>

      {sidebarOpen && <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu" />}

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Abrir menu"><Menu size={19} /></button>
            <div className="mobile-brand"><span className="brand-mark small-mark"><Sparkles size={15} /></span><strong>Casa GPT</strong></div>
            <div className="topbar-title">{activeChat ? (chats.find(chat => chat.id === activeChat)?.title || 'Conversa') : 'Novo chat'}</div>
          </div>
          <div className="topbar-right">
            <div className="model-select-wrap">
              <button className="model-select" onClick={() => setModelMenuOpen(open => !open)} disabled={!status.models?.length}>
                <span className="model-status-dot" />
                <span>{selectedModelInfo?.name || (status.models?.length ? 'Selecionar modelo' : 'Modelos indisponíveis')}</span>
                <ChevronDown size={14} />
              </button>
              {modelMenuOpen && (
                <div className="model-menu">
                  <div className="model-menu-title">Modelos disponíveis</div>
                  {(status.models || []).map(model => {
                    const key = `${model.providerID}/${model.id}`;
                    return <button key={key} className={selectedModel === key ? 'selected' : ''} onClick={() => { setSelectedModel(key); setModelMenuOpen(false); }}>
                      <span><strong>{model.name}</strong><small>{model.providerName || model.providerID} · {model.id}</small></span>
                      {selectedModel === key && <Check size={15} />}
                    </button>;
                  })}
                  {!status.models?.length && <div className="model-menu-empty">Nenhum modelo disponível. Configure um provedor nas opções de conexão.</div>}
                </div>
              )}
            </div>
            <button className="icon-button" onClick={() => setHelpOpen(true)} title="Ajuda e conexão"><Settings2 size={17} /></button>
          </div>
        </header>

        <section className={`conversation-area ${isEmpty ? 'conversation-empty' : ''}`}>
          {isEmpty ? (
            <div className="welcome-content">
              <div className="welcome-orb"><Sparkles size={27} /></div>
              <div className="eyebrow">SEU ASSISTENTE PESSOAL</div>
              <h1>O que vamos <span>explorar</span> hoje?</h1>
              <p>Converse com seus modelos favoritos, envie documentos e mantenha tudo organizado no seu computador.</p>
              <div className="suggestion-grid">
                <button onClick={() => setDraft('Explique este assunto de forma didática, com exemplos práticos.') }><span className="suggestion-icon violet"><Zap size={17} /></span><span><strong>Aprender algo novo</strong><small>Explicações e exemplos didáticos</small></span></button>
                <button onClick={() => setDraft('Analise este documento e apresente os principais pontos, riscos e conclusões.') }><span className="suggestion-icon blue"><FileText size={17} /></span><span><strong>Analisar documentos</strong><small>Resumos, tabelas e interpretações</small></span></button>
                <button onClick={() => setDraft('Ajude-me a estruturar um plano de trabalho, com etapas e prioridades.') }><span className="suggestion-icon amber"><Clipboard size={17} /></span><span><strong>Organizar ideias</strong><small>Planejamento e produtividade</small></span></button>
                <button onClick={() => setDraft('Revise o texto abaixo, mantendo o sentido e melhorando a clareza:') }><span className="suggestion-icon green"><Pencil size={17} /></span><span><strong>Escrever e revisar</strong><small>Textos, e-mails e apresentações</small></span></button>
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messagesForDisplay.map((message, index) => (
                <article className={`message-row ${message.role}`} key={message.id || index}>
                  <div className={`message-avatar ${message.role === 'assistant' ? 'assistant-avatar' : 'user-avatar'}`}>{message.role === 'assistant' ? <Sparkles size={16} /> : <span>G</span>}</div>
                  <div className="message-content">
                    <div className="message-meta"><strong>{message.role === 'assistant' ? 'Casa GPT' : 'Você'}</strong>{message.createdAt && <span>{formatTime(message.createdAt)}</span>}</div>
                    {message.text ? <MarkdownMessage content={message.text} /> : message.role === 'assistant' && <div className="typing-dots"><i /><i /><i /></div>}
                    {message.files?.length > 0 && <div className="message-files">{message.files.map((file, fileIndex) => <span className="message-file" key={`${file.name}-${fileIndex}`}>{fileIcon(file)}{file.name}</span>)}</div>}
                    {message.role === 'assistant' && message.text && <div className="message-actions"><button onClick={() => copyMessage(message.text)}><Clipboard size={13} /> Copiar</button></div>}
                  </div>
                </article>
              ))}
              {sending && (
                <article className="message-row assistant streaming-row">
                  <div className="message-avatar assistant-avatar"><Sparkles size={16} /></div>
                  <div className="message-content">
                    <div className="message-meta"><strong>Casa GPT</strong><span>Gerando resposta</span></div>
                    {streamText ? <MarkdownMessage content={streamText} /> : <div className="thinking-label"><span className="thinking-pulse" /> Pensando...</div>}
                  </div>
                </article>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </section>

        <footer className="composer-area">
          {(!status.authenticated || !status.models?.length) && (
            <button className="connect-inline" onClick={() => setHelpOpen(true)}><AlertCircle size={15} /> {status.message || 'Conecte um provedor para enviar mensagens'} <span>Configurar</span></button>
          )}
          <div className="composer-box">
            {attachments.length > 0 && <div className="attachment-preview-list">{attachments.map((file, index) => <div className="attachment-preview" key={`${file.name}-${index}`}>
              <span className="attachment-file-icon">{fileIcon(file)}</span>
              <span className="attachment-info"><strong>{file.name}</strong><small>{prettySize(file.size)}</small></span>
              <button onClick={() => setAttachments(previous => previous.filter((_, i) => i !== index))} aria-label={`Remover ${file.name}`}><X size={14} /></button>
            </div>)}</div>}
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              onPaste={event => {
                const files = Array.from(event.clipboardData?.files || []);
                if (files.length) addFiles(files);
              }}
              placeholder="Envie uma mensagem..."
              rows={1}
              disabled={sending}
            />
            <div className="composer-toolbar">
              <div className="composer-tools">
                <input ref={fileInputRef} type="file" multiple hidden onChange={event => { addFiles(event.target.files); event.target.value = ''; }} />
                <button className="composer-tool" onClick={() => fileInputRef.current?.click()} disabled={attachments.length >= 5 || sending} title="Anexar arquivos"><Paperclip size={17} /><span>Anexar</span></button>
                <span className="composer-divider" />
                <span className="model-hint"><span className="model-status-dot" />{selectedModelInfo ? `${selectedModelInfo.providerName || selectedModelInfo.providerID} · ${selectedModelInfo.name}` : 'Digite sua mensagem; conecte um modelo para enviar'}</span>
              </div>
              <div className="composer-actions">
                <span className="enter-hint">Enter para enviar · Shift + Enter para quebrar linha</span>
                {sending ? <button className="send-button stop-button" onClick={stopGeneration} title="Interromper resposta"><Square size={15} fill="currentColor" /></button> : <button className="send-button" onClick={sendMessage} disabled={!selectedModel || (!draft.trim() && attachments.length === 0)} title={selectedModel ? 'Enviar mensagem' : 'Conecte um provedor e selecione um modelo'}><ArrowUp size={18} /></button>}
              </div>
            </div>
          </div>
          <div className="composer-disclaimer">A IA pode cometer erros. Confira informações importantes. O uso segue as regras e os limites do provedor selecionado.</div>
        </footer>
      </main>

      {helpOpen && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setHelpOpen(false); }}>
        <div className="help-modal">
          <div className="modal-heading"><div className="modal-icon"><Sparkles size={19} /></div><button className="icon-button" onClick={() => setHelpOpen(false)} aria-label="Fechar"><X size={18} /></button></div>
          <h2>Conectar um provedor de IA</h2>
          <p>O Casa GPT utiliza o OpenCode para conectar diferentes provedores. Você pode manter o ChatGPT ou configurar outro serviço, como Google Gemini, Anthropic ou OpenRouter, conforme os métodos oferecidos pelo OpenCode.</p>
          <div className="connection-steps">
            <div><span>1</span><section><strong>Abra um terminal na pasta Casa GPT</strong><small>Use o PowerShell no Windows ou Terminal no macOS.</small></section></div>
            <div><span>2</span><section><strong>Para escolher outro provedor, execute</strong><code>npm run auth:provider</code><small>O OpenCode abrirá a lista de provedores e os métodos de autenticação disponíveis.</small></section></div>
            <div><span>3</span><section><strong>Selecione o provedor e conclua a autenticação</strong><small>Alguns provedores oferecem login; outros exigem uma chave de API. Para ChatGPT Plus/Pro, use <code>npm run auth</code> e escolha “Sign in with ChatGPT”.</small></section></div>
            <div><span>4</span><section><strong>Volte aqui e atualize a conexão</strong><small>Os modelos dos provedores conectados aparecerão no seletor no topo da tela.</small></section></div>
          </div>
          <div className="modal-note"><AlertCircle size={15} /> O uso do ChatGPT segue os limites da sua assinatura. Outros provedores podem exigir chave de API e ter cobrança ou limites próprios; verifique as condições antes de usar.</div>
          <div className="modal-actions"><button className="secondary-button" onClick={() => setHelpOpen(false)}>Fechar</button><button className="primary-button" onClick={async () => { await refreshStatus(); await refreshChats(); }}> <LoaderCircle size={15} /> Verificar conexão</button></div>
          <div className="modal-status">{status.authenticated ? <><Check size={14} /> {status.message || 'Provedor conectado.'}</> : <><AlertCircle size={14} /> {status.message || 'Aguardando autenticação.'}</>}</div>
          {status.diagnostics && <div className="modal-diagnostics">API de provedores: {status.diagnostics.providerEndpoint} · API de modelos: {status.diagnostics.modelEndpoint} · Modelos encontrados: {status.diagnostics.catalogModelCount}</div>}
        </div>
      </div>}

      {toast && <div className="toast-message"><Check size={15} />{toast}</div>}
    </div>
  );
}
