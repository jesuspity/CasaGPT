// Pasta de trabalho de cada conversa no modo Agente. Fica fora do Google Drive
// (~/.casagpt/workspaces/<conversa>) para não sincronizar node_modules, ambientes
// Python etc. Todo acesso passa por resolvePath, que impede sair da pasta,
// inclusive por links simbólicos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const WORKSPACES_DIR = path.resolve(process.env.CASA_WORKSPACES_DIR || path.join(os.homedir(), '.casagpt', 'workspaces'));
const HIDDEN = new Set(['.home', '.tmp', '.DS_Store']);
const HEAVY = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.cache', '.next', 'dist', 'build', 'target', '.home', '.tmp']);

export function workspaceDir(chatId, { create = true } = {}) {
  if (!/^[\w-]+$/.test(String(chatId))) throw new Error('Conversa inválida.');
  const dir = path.join(WORKSPACES_DIR, chatId);
  if (create) {
    fs.mkdirSync(path.join(dir, '.home'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.tmp'), { recursive: true });
  }
  return fs.existsSync(dir) ? fs.realpathSync(dir) : dir;
}

export function removeWorkspace(chatId) {
  try { fs.rmSync(path.join(WORKSPACES_DIR, chatId), { recursive: true, force: true }); } catch { /* ignore */ }
}

/** Caminho absoluto seguro dentro da pasta; lança erro se tentar sair dela. */
export function resolvePath(root, relative = '.') {
  const clean = String(relative || '.').replace(/\\/g, '/').replace(/^\/+/, '');
  const target = path.resolve(root, clean);
  const inside = p => p === root || p.startsWith(root + path.sep);
  if (!inside(target)) throw new Error(`Caminho fora da pasta de trabalho: ${relative}`);
  // Confere o caminho real (links simbólicos) da parte que já existe.
  let probe = target;
  while (!fs.existsSync(probe) && probe !== root) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  if (!inside(real)) throw new Error(`Caminho aponta para fora da pasta de trabalho: ${relative}`);
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) {
    const resolved = fs.realpathSync(target);
    if (!inside(resolved)) throw new Error(`Link aponta para fora da pasta de trabalho: ${relative}`);
  }
  return target;
}

export function relativePath(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join('/') || '.';
}

/** Lista arquivos (recursivo), pulando pastas pesadas como node_modules. */
export function listTree(root, relative = '.', { depth = 6, limit = 2000 } = {}) {
  const base = resolvePath(root, relative);
  const out = [];
  const skipped = [];
  const walk = (dir, level) => {
    if (out.length >= limit) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    for (const entry of entries) {
      if (out.length >= limit) return;
      if (HIDDEN.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const rel = relativePath(root, abs);
      if (entry.isSymbolicLink()) { out.push({ path: rel, type: 'link' }); continue; }
      if (entry.isDirectory()) {
        out.push({ path: rel, type: 'dir' });
        if (HEAVY.has(entry.name)) { skipped.push(rel); continue; }
        if (level < depth) walk(abs, level + 1);
      } else if (entry.isFile()) {
        const stat = fs.statSync(abs);
        out.push({ path: rel, type: 'file', size: stat.size, modified: stat.mtimeMs });
      }
    }
  };
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) walk(base, 0);
  return { files: out, skipped, truncated: out.length >= limit };
}

/** Compacta a pasta (sem pastas pesadas nem links) em um .zip. */
export async function zipWorkspace(root, relative = '.') {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const { files } = listTree(root, relative, { depth: 20, limit: 20000 });
  let total = 0;
  for (const file of files) {
    if (file.type !== 'file') continue;
    total += file.size;
    if (total > 500 * 1024 * 1024) throw new Error('A pasta passa de 500 MB; baixe os arquivos separadamente.');
    zip.file(file.path, fs.readFileSync(path.join(root, file.path)), { unixPermissions: fs.statSync(path.join(root, file.path)).mode & 0o777 });
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' });
}
