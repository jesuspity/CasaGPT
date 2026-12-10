// Interface do modo Agente: lista de ações de cada resposta e painel da pasta de trabalho.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle, Check, ChevronDown, ChevronRight, Download, Eye, File, FileArchive, FilePlus, FileText, Folder,
  FolderOpen, FolderPlus, Globe, Link2, Loader2, Pencil, RefreshCw, Search, Terminal, Trash2, Upload, X, ArrowRightLeft, Square
} from 'lucide-react';
import { api, fileUrl, prettySize } from './api.js';

const TOOL_ICONS = {
  list_files: FolderOpen, read_file: Eye, write_file: FilePlus, edit_file: Pencil, delete_path: Trash2,
  move_path: ArrowRightLeft, make_dir: FolderPlus, search_files: Search, run_command: Terminal,
  create_document: FileText, download_url: Download, web_search: Globe, read_url: Link2
};

function StepDetails({ step }) {
  const args = step.args || {};
  return (
    <div className="step-details">
      {step.name === 'run_command' && args.command && <pre className="step-command">$ {args.command}</pre>}
      {step.name !== 'run_command' && Object.keys(args).length > 0 && (
        <div className="step-args">{Object.entries(args).map(([k, v]) => <div key={k}><span>{k}</span><code>{typeof v === 'string' ? v : JSON.stringify(v)}</code></div>)}</div>
      )}
      {step.stdout && <pre className="step-output">{step.stdout}</pre>}
      {step.stderr && <pre className="step-output err">{step.stderr}</pre>}
      {!step.stdout && !step.stderr && step.preview && <pre className="step-output">{step.preview}</pre>}
      {step.error && <div className="step-error"><AlertCircle size={12} /> {step.error}</div>}
      {step.ms !== undefined && <div className="step-time">{(step.ms / 1000).toFixed(1)} s{step.exitCode !== undefined && step.exitCode !== null ? ` · código de saída ${step.exitCode}` : ''}</div>}
    </div>
  );
}

/** Lista recolhível "Ações (N)" com o que o agente fez. */
export function ToolSteps({ steps, live }) {
  const [open, setOpen] = useState(Boolean(live));
  const [expanded, setExpanded] = useState({});
  const endRef = useRef(null);
  useEffect(() => { if (live) setOpen(true); }, [live]);
  if (!steps?.length) return null;
  const errors = steps.filter(s => s.status === 'error').length;
  const running = steps.find(s => s.status === 'running');
  return (
    <div className={`tool-steps ${open ? 'open' : ''}`}>
      <button className="tool-steps-head" onClick={() => setOpen(o => !o)}>
        {running ? <Loader2 size={13} className="spin" /> : <Terminal size={13} />}
        <span>{running ? (running.summary && running.status !== 'running' ? running.summary : `Executando ${running.name.replace('_', ' ')}…`) : `Ações (${steps.length})`}</span>
        {!running && errors > 0 && <span className="tool-steps-badge">{errors} com erro</span>}
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && (
        <ol className="tool-step-list">
          {steps.map(step => {
            const Icon = TOOL_ICONS[step.name] || File;
            const isOpen = expanded[step.id];
            return (
              <li key={step.id} className={`tool-step ${step.status}`}>
                <button onClick={() => setExpanded(e => ({ ...e, [step.id]: !e[step.id] }))}>
                  <span className="step-status">
                    {step.status === 'running' ? <Loader2 size={12} className="spin" /> : step.status === 'error' ? <X size={12} /> : step.status === 'stopped' ? <Square size={10} /> : <Check size={12} />}
                  </span>
                  <Icon size={13} className="step-icon" />
                  <span className="step-summary">{step.status === 'running' ? `${step.name.replace('_', ' ')}${step.args?.path ? ` · ${step.args.path}` : step.args?.command ? ` · ${step.args.command}` : ''}` : step.summary || step.name}</span>
                  {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                {isOpen && <StepDetails step={step} />}
              </li>
            );
          })}
          <span ref={endRef} />
        </ol>
      )}
    </div>
  );
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonc|ya?ml|toml|ini|cfg|conf|env\.example|xml|html?|css|scss|js|jsx|mjs|cjs|ts|tsx|py|rb|php|java|kt|c|h|cpp|hpp|cs|go|rs|swift|sh|bash|zsh|sql|r|lua|pl|vue|svelte|log|gitignore|dockerfile|makefile)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

function buildTree(files) {
  const root = { name: '', path: '', type: 'dir', children: [] };
  const index = { '': root };
  const ensureDir = dirPath => {
    if (index[dirPath]) return index[dirPath];
    const parentPath = dirPath.includes('/') ? dirPath.slice(0, dirPath.lastIndexOf('/')) : '';
    const node = { name: dirPath.split('/').pop(), path: dirPath, type: 'dir', children: [] };
    ensureDir(parentPath).children.push(node);
    index[dirPath] = node;
    return node;
  };
  for (const f of files) {
    if (f.type === 'dir') ensureDir(f.path);
    else {
      const parentPath = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
      ensureDir(parentPath).children.push({ ...f, name: f.path.split('/').pop() });
    }
  }
  const sort = node => {
    node.children.sort((a, b) => (a.type === 'dir') !== (b.type === 'dir') ? (a.type === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, 'pt-BR'));
    node.children.forEach(c => c.children && sort(c));
  };
  sort(root);
  return root;
}

function TreeNode({ node, depth, chatId, collapsed, toggle, onPreview, onDelete, selected, skipped }) {
  if (node.type === 'dir') {
    const heavy = skipped?.includes(node.path);
    const isCollapsed = heavy || collapsed[node.path];
    return (
      <>
        <div className="ws-row ws-dir" style={{ paddingLeft: 8 + depth * 14 }}>
          <button className="ws-name" onClick={() => toggle(node.path)}>
            {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
            {isCollapsed ? <Folder size={14} /> : <FolderOpen size={14} />}<span>{node.name}</span>{heavy && <small>não listada</small>}
          </button>
          <span className="ws-actions">
            <a href={fileUrl(`/chats/${chatId}/workspace/zip?path=${encodeURIComponent(node.path)}`)} title="Baixar a pasta (.zip)"><FileArchive size={13} /></a>
            <button onClick={() => onDelete(node.path, true)} title="Apagar pasta"><Trash2 size={13} /></button>
          </span>
        </div>
        {!isCollapsed && node.children.map(child => (
          <TreeNode key={child.path} node={child} depth={depth + 1} chatId={chatId} collapsed={collapsed} toggle={toggle} onPreview={onPreview} onDelete={onDelete} selected={selected} skipped={skipped} />
        ))}
      </>
    );
  }
  return (
    <div className={`ws-row ws-file ${selected === node.path ? 'selected' : ''}`} style={{ paddingLeft: 22 + depth * 14 }}>
      <button className="ws-name" onClick={() => onPreview(node)} title={node.path}>
        <File size={14} /><span>{node.name}</span><small>{node.type === 'link' ? 'link' : prettySize(node.size || 0)}</small>
      </button>
      <span className="ws-actions">
        <a href={fileUrl(`/chats/${chatId}/workspace/file?path=${encodeURIComponent(node.path)}&download=1`)} title="Baixar"><Download size={13} /></a>
        <button onClick={() => onDelete(node.path, false)} title="Apagar"><Trash2 size={13} /></button>
      </span>
    </div>
  );
}

/** Painel lateral com a pasta de trabalho da conversa. */
export function WorkspacePanel({ chatId, version, onClose, notify, busy }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const [preview, setPreview] = useState(null);
  const uploadRef = useRef(null);

  const load = useCallback(async () => {
    if (!chatId) return;
    setLoading(true);
    try {
      setData(await api(`/chats/${chatId}/workspace`));
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  useEffect(() => { setPreview(null); setData(null); }, [chatId]);
  useEffect(() => { load(); }, [load, version]);

  async function openPreview(node) {
    if (IMAGE_EXT.test(node.name)) { setPreview({ path: node.path, image: true }); return; }
    if (!TEXT_EXT.test(node.name) && !/^[^.]+$/.test(node.name)) { setPreview({ path: node.path, other: true, size: node.size }); return; }
    try {
      const result = await api(`/chats/${chatId}/workspace/file?path=${encodeURIComponent(node.path)}&preview=1`);
      setPreview(result.binary ? { path: node.path, other: true, size: result.size } : { path: node.path, text: result.text, truncated: result.truncated });
    } catch (e) { notify(e.message); }
  }

  async function remove(path, isDir) {
    if (!window.confirm(`Apagar ${isDir ? 'a pasta' : 'o arquivo'} "${path}"${isDir ? ' e todo o conteúdo' : ''}? Não dá para desfazer.`)) return;
    try {
      await api(`/chats/${chatId}/workspace/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
      if (preview?.path === path || preview?.path?.startsWith(`${path}/`)) setPreview(null);
      load();
    } catch (e) { notify(e.message); }
  }

  async function upload(list) {
    const files = Array.from(list || []);
    if (!files.length) return;
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    try {
      const result = await api(`/chats/${chatId}/workspace/upload`, { method: 'POST', body: form });
      notify(`${result.saved.length} arquivo(s) enviados para a pasta.`);
      load();
    } catch (e) { notify(e.message); }
  }

  const files = data?.files || [];
  const tree = buildTree(files);
  const fileCount = files.filter(f => f.type === 'file').length;

  return (
    <aside className="workspace-panel" onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); upload(e.dataTransfer.files); }}>
      <div className="ws-head">
        <FolderOpen size={16} />
        <div><strong>Arquivos</strong><small>{data ? `${fileCount} arquivo(s)` : 'Pasta de trabalho'}{busy ? ' · agente trabalhando…' : ''}</small></div>
        <button className="icon-button small" onClick={load} title="Atualizar"><RefreshCw size={14} className={loading ? 'spin' : ''} /></button>
        <button className="icon-button small" onClick={onClose} title="Fechar painel"><X size={15} /></button>
      </div>
      <div className="ws-toolbar">
        <input ref={uploadRef} type="file" multiple hidden onChange={e => { upload(e.target.files); e.target.value = ''; }} />
        <button onClick={() => uploadRef.current?.click()}><Upload size={13} /> Enviar</button>
        {fileCount > 0 && <a href={fileUrl(`/chats/${chatId}/workspace/zip`)}><FileArchive size={13} /> Baixar tudo (.zip)</a>}
      </div>
      {data && (
        <div className="ws-flags">
          <span className={data.sandbox && data.commands ? 'on' : 'off'}><Terminal size={11} /> Comandos {data.sandbox ? (data.commands ? 'ativados' : 'desativados') : 'indisponíveis'}</span>
          <span className={data.network ? 'on' : 'off'}><Globe size={11} /> Internet {data.network ? 'ativada' : 'desativada'}</span>
        </div>
      )}
      <div className="ws-tree">
        {error && <div className="ws-empty err"><AlertCircle size={14} /> {error}</div>}
        {!error && data && !files.length && (
          <div className="ws-empty">A pasta está vazia. No modo <strong>Agente</strong>, peça para criar arquivos, programas ou documentos, ou arraste arquivos para cá.</div>
        )}
        {tree.children.map(node => (
          <TreeNode key={node.path} node={node} depth={0} chatId={chatId} collapsed={collapsed} selected={preview?.path} skipped={data?.skipped}
            toggle={p => setCollapsed(c => ({ ...c, [p]: !c[p] }))} onPreview={openPreview} onDelete={remove} />
        ))}
        {data?.skipped?.length > 0 && <div className="ws-note">Pastas pesadas (ambientes e dependências) não são listadas nem entram no .zip.</div>}
        {data?.truncated && <div className="ws-note">Lista parcial (muitos arquivos).</div>}
      </div>
      {preview && (
        <div className="ws-preview">
          <div className="ws-preview-head">
            <span title={preview.path}>{preview.path}</span>
            <a href={fileUrl(`/chats/${chatId}/workspace/file?path=${encodeURIComponent(preview.path)}&download=1`)} title="Baixar"><Download size={13} /></a>
            <button onClick={() => setPreview(null)} title="Fechar"><X size={13} /></button>
          </div>
          {preview.image && <div className="ws-preview-image"><img src={fileUrl(`/chats/${chatId}/workspace/file?path=${encodeURIComponent(preview.path)}`)} alt={preview.path} /></div>}
          {preview.text !== undefined && <pre className="ws-preview-text">{preview.text}{preview.truncated ? '\n\n[… arquivo grande; baixe para ver tudo]' : ''}</pre>}
          {preview.other && <div className="ws-empty">Pré-visualização indisponível para este tipo de arquivo ({prettySize(preview.size || 0)}). Use o botão de baixar.</div>}
        </div>
      )}
    </aside>
  );
}
