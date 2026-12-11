import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive, ArchiveRestore, Brain, Check, ChevronDown, ChevronRight, Folder, FolderOpen, Download, FolderKanban, KeyRound, LogOut, MessageSquare, Moon, MoreHorizontal, Pencil, Pin, PinOff,
  Plus, Search, Settings2, Sparkles, Sun, Tag, Trash2, Wand2, X, Pencil as Edit
} from 'lucide-react';
import { fileUrl, groupChats, IS_HOSTED, getServer } from './api.js';

const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

export default function Sidebar({
  open, onClose, version, user, theme, onToggleTheme, status, enabledProviders,
  chats, tags, projects, view, onView, query, onQuery, activeId,
  onNewChat, onNewProjectChat, onOpenChat, onChatAction, onNewProject, onEditProject, onOpenSettings, onOpenPersonalize, onOpenAccount, onSignOut, onOpenLibrary, library
}) {
  const [menuChat, setMenuChat] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const archived = view.mode === 'archived';
  const nestProjects = !query && !archived;
  const rootChats = useMemo(() => (nestProjects ? chats.filter(c => !c.projectId || !projects.some(p => p.id === c.projectId)) : chats), [chats, projects, nestProjects]);
  const groups = useMemo(() => (query ? [['Resultados', chats]] : groupChats(rootChats)), [chats, rootChats, query]);
  const byProject = useMemo(() => {
    const map = new Map();
    for (const c of chats) if (c.projectId) { if (!map.has(c.projectId)) map.set(c.projectId, []); map.get(c.projectId).push(c); }
    return map;
  }, [chats]);
  const [openProjects, setOpenProjects] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('casa-gpt-open-projects') || '[]')); } catch { return new Set(); } });
  const [showAll, setShowAll] = useState(() => new Set());
  const toggleProject = id => setOpenProjects(prev => {
    const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id);
    try { localStorage.setItem('casa-gpt-open-projects', JSON.stringify([...next])); } catch { /* sem armazenamento */ }
    return next;
  });
  // Abre sozinho a pasta do projeto da conversa aberta.
  const activeProjectId = chats.find(c => c.id === activeId)?.projectId;
  useEffect(() => { if (activeProjectId) setOpenProjects(prev => (prev.has(activeProjectId) ? prev : new Set(prev).add(activeProjectId))); }, [activeProjectId]);

  React.useEffect(() => {
    if (!menuChat) return;
    const close = () => setMenuChat(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuChat]);

  function finishRename(id) {
    const title = renameValue.trim();
    setRenaming(null);
    if (title) onChatAction('rename', { id }, title);
  }

  const renderChat = (chat, nested) => {
                const project = !nested && chat.projectId ? projects.find(p => p.id === chat.projectId) : null;
                return (
                  <div className={`history-item-wrap ${nested ? 'nested' : ''} ${activeId === chat.id ? 'active' : ''}`} key={chat.id}>
                    {renaming === chat.id ? (
                      <form className="rename-form" onSubmit={e => { e.preventDefault(); finishRename(chat.id); }}>
                        <input autoFocus value={renameValue} onChange={e => setRenameValue(e.target.value)} onBlur={() => finishRename(chat.id)} onKeyDown={e => e.key === 'Escape' && setRenaming(null)} />
                        <button type="submit" aria-label="Salvar nome"><Check size={14} /></button>
                      </form>
                    ) : (
                      <>
                        <button className="history-item" onClick={() => onOpenChat(chat.id)} onDoubleClick={() => { setRenaming(chat.id); setRenameValue(chat.title); }}>
                          {chat.pinned ? <Pin size={14} /> : <MessageSquare size={14} />}
                          <span className="history-text">
                            <span className="history-title">{chat.title}</span>
                            {chat.snippet && <small className="history-snippet">{chat.snippet}</small>}
                            {(project || chat.tags?.length > 0) && !chat.snippet && (
                              <small className="history-meta">{project && <><span className={`project-dot ${project.color || ''}`} />{project.name}</>}{chat.tags?.slice(0, 2).map(t => <em key={t}>#{t}</em>)}</small>
                            )}
                          </span>
                        </button>
                        <button className="history-more" onClick={e => { e.stopPropagation(); setMenuChat(menuChat === chat.id ? null : chat.id); }} aria-label="Opções"><MoreHorizontal size={16} /></button>
                        {menuChat === chat.id && (
                          <div className="chat-context-menu" onClick={e => e.stopPropagation()}>
                            <button onClick={() => { setMenuChat(null); onChatAction('pin', chat); }}>{chat.pinned ? <><PinOff size={14} /> Desafixar</> : <><Pin size={14} /> Fixar</>}</button>
                            <button onClick={() => { setMenuChat(null); setRenaming(chat.id); setRenameValue(chat.title); }}><Pencil size={14} /> Renomear</button>
                            <button onClick={() => { setMenuChat(null); onChatAction('tags', chat); }}><Tag size={14} /> Etiquetas…</button>
                            <button onClick={() => { setMenuChat(null); onChatAction('move', chat); }}><FolderKanban size={14} /> Mover para projeto…</button>
                            <button onClick={() => { setMenuChat(null); onChatAction('archive', chat); }}>{chat.archived ? <><ArchiveRestore size={14} /> Desarquivar</> : <><Archive size={14} /> Arquivar</>}</button>
                            <a href={fileUrl(`/chats/${chat.id}/export`)} onClick={() => setMenuChat(null)}><Download size={14} /> Exportar (.md)</a>
                            <button className="danger-item" onClick={() => { setMenuChat(null); onChatAction('delete', chat); }}><Trash2 size={14} /> Excluir</button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
  };

  const activeProject = null;

  return (
    <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
      <div className="sidebar-brand">
        <div className="brand-mark"><Sparkles size={19} strokeWidth={2.1} /></div>
        <div className="brand-copy"><strong>Casa GPT</strong><span>Seu espaço de IA · v{version || '3'}</span></div>
        <button className="icon-button mobile-close" onClick={onClose} aria-label="Fechar menu"><X size={18} /></button>
      </div>

      <button className="new-chat-button" onClick={() => onNewChat()}>
        <Plus size={17} /> <span>Nova conversa</span> <span className="shortcut">{MOD} ⇧ O</span>
      </button>

      <div className="history-search">
        <Search size={15} />
        <input value={query} onChange={e => onQuery(e.target.value)} placeholder="Buscar nas conversas" />
        {query && <button onClick={() => onQuery('')} aria-label="Limpar busca"><X size={13} /></button>}
      </div>

      <div className="side-scroll">
        <button className="library-link" onClick={onOpenLibrary}>
          <Wand2 size={15} /><span>Assistentes e skills</span><em>{(library?.assistants?.length || 0) + (library?.skills?.length || 0) || ''}</em>
        </button>
        <div className="history-heading">
          <span>Projetos</span>
          <button className="icon-button small" onClick={onNewProject} title="Novo projeto"><Plus size={14} /></button>
        </div>
        <div className="project-list">
          {projects.map(p => {
            const list = byProject.get(p.id) || [];
            const expanded = nestProjects && openProjects.has(p.id);
            const full = showAll.has(p.id);
            const shown = full ? list : list.slice(0, 8);
            return (
              <div className="project-block" key={p.id}>
                <div className={`project-item ${expanded ? 'open' : ''}`}>
                  <button className="project-main" onClick={() => (nestProjects ? toggleProject(p.id) : onView({ ...view, mode: 'all', projectId: '' }))} title={p.description || p.name} aria-expanded={expanded}>
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    {expanded ? <FolderOpen size={15} className={`project-icon ${p.color || ''}`} /> : <Folder size={15} className={`project-icon ${p.color || ''}`} />}
                    <span className="project-name">{p.name}</span><span className="count">{list.length || ''}</span>
                  </button>
                  <button className="project-edit" onClick={() => onNewProjectChat(p.id)} aria-label={`Nova conversa em ${p.name}`} title="Nova conversa neste projeto"><Plus size={14} /></button>
                  <button className="project-edit" onClick={() => onEditProject(p)} aria-label={`Editar ${p.name}`} title="Instruções e arquivos do projeto"><Edit size={13} /></button>
                </div>
                {expanded && (
                  <div className="project-chats">
                    {shown.map(chat => renderChat(chat, true))}
                    {!list.length && <div className="history-empty small">Nenhuma conversa ainda. Use o + para começar.</div>}
                    {list.length > 8 && <button className="show-more" onClick={() => setShowAll(prev => { const next = new Set(prev); if (full) next.delete(p.id); else next.add(p.id); return next; })}>{full ? 'Mostrar menos' : `Ver todas (${list.length})`}</button>}
                  </div>
                )}
              </div>
            );
          })}
          {!projects.length && <div className="history-empty small">Projetos reúnem instruções, arquivos e conversas de um assunto.</div>}
        </div>

        {tags.length > 0 && (
          <div className="tag-filter">
            {tags.map(t => <button key={t.name} className={`chip ${view.tag === t.name ? 'on' : ''}`} onClick={() => onView({ ...view, tag: view.tag === t.name ? '' : t.name })}><Tag size={10} /> {t.name}</button>)}
          </div>
        )}

        <div className="view-tabs">
          <button className={!archived ? 'active' : ''} onClick={() => onView({ ...view, mode: 'all' })}>Conversas{!archived ? <span className="count">{rootChats.length}</span> : null}</button>
          <button className={archived ? 'active' : ''} onClick={() => onView({ ...view, mode: 'archived' })}><Archive size={12} /> Arquivadas{archived ? <span className="count">{chats.length}</span> : null}</button>
        </div>
        {view.tag && (
          <div className="filter-note">
            Filtro: {view.tag ? <strong> #{view.tag}</strong> : null}
            <button onClick={() => onView({ ...view, tag: '' })}>limpar</button>
          </div>
        )}

        <div className="history-list">
          {rootChats.length === 0 ? (
            <div className="history-empty">{query ? 'Nenhuma conversa encontrada.' : archived ? 'Nenhuma conversa arquivada.' : 'Suas conversas aparecerão aqui.'}</div>
          ) : groups.map(([group, items]) => (
            <div className="history-group" key={group}>
              <div className="history-group-label">{group}</div>
              {items.map(chat => renderChat(chat, false))}
            </div>
          ))}
        </div>
      </div>

      <div className="sidebar-bottom">
        <button className={`connection-card ${enabledProviders.length ? 'connected' : 'disconnected'}`} onClick={onOpenSettings}>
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
          <button className="icon-button small" onClick={onOpenPersonalize} title="Personalização e memória"><Brain size={15} /></button>
          <button className="icon-button small" onClick={onOpenAccount} title="Minha conta (trocar senha)"><KeyRound size={15} /></button>
          <button className="icon-button small" onClick={onSignOut} title="Sair"><LogOut size={15} /></button>
        </div>
        <div className="sidebar-footer">
          <span title={IS_HOSTED ? `Conectado ao programa em ${getServer()}` : 'Rodando no seu computador'}>{IS_HOSTED ? 'SITE · PROGRAMA LOCAL' : 'CASA GANZÁ · LOCAL'}</span>
          <button className="icon-button small" onClick={onToggleTheme} title="Alternar tema">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
        </div>
      </div>
    </aside>
  );
}
