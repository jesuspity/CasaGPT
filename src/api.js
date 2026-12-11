// Quando a interface é aberta pelo próprio programa (localhost), usa caminhos relativos.
// Quando é aberta pelo site (GitHub Pages), conversa com o programa local pelo endereço salvo.
export const DEFAULT_SERVER = 'http://127.0.0.1:3210';
// Só o site do GitHub Pages fala com um programa em outro endereço; aberto pelo próprio
// programa (localhost ou endereço público do túnel), usa o mesmo endereço.
export const IS_HOSTED = /\.github\.io$/i.test(window.location.hostname);
export const DOWNLOAD_URL = 'https://github.com/jesuspity/CasaGPT/archive/refs/heads/main.zip';
export const REPO_URL = 'https://github.com/jesuspity/CasaGPT';

export function getServer() {
  if (!IS_HOSTED) return '';
  try { return localStorage.getItem('casa-gpt-server') || DEFAULT_SERVER; } catch { return DEFAULT_SERVER; }
}
export function setServer(url) {
  try { localStorage.setItem('casa-gpt-server', String(url || '').trim().replace(/\/+$/, '') || DEFAULT_SERVER); } catch { /* ignore */ }
}
export const apiUrl = path => `${getServer()}/api${path}`;

// Sessão: o token fica no navegador (um por endereço de servidor).
const tokenKey = () => `casa-gpt-token:${getServer() || 'local'}`;
export function getToken() {
  try { return localStorage.getItem(tokenKey()) || ''; } catch { return ''; }
}
export function setToken(token) {
  try { token ? localStorage.setItem(tokenKey(), token) : localStorage.removeItem(tokenKey()); } catch { /* ignore */ }
}
/** URL para <img>/<a> (não enviam cabeçalhos): leva o token na query. */
export const fileUrl = path => `${apiUrl(path)}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(getToken())}`;

export class OfflineError extends Error {}
export class AuthError extends Error {}

async function doFetch(path, init = {}) {
  const token = getToken();
  const headers = { ...(init.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let response;
  try {
    response = await fetch(apiUrl(path), { ...init, headers });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new OfflineError('Não foi possível falar com o programa Casa GPT no seu computador.');
  }
  if (response.status === 401 && !path.startsWith('/auth/login')) {
    setToken('');
    if (token) window.dispatchEvent(new Event('casa-gpt-logout'));
    const payload = await response.json().catch(() => null);
    throw new AuthError(payload?.error || 'Sessão expirada. Entre novamente.');
  }
  return response;
}

export async function api(path, options = {}) {
  const init = { ...options };
  if (init.json !== undefined) {
    init.body = JSON.stringify(init.json);
    init.headers = { 'Content-Type': 'application/json', ...(init.headers || {}) };
    delete init.json;
  }
  const response = await doFetch(path, init);
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(payload?.error || `Erro HTTP ${response.status}`);
  return payload;
}

/** POST que devolve um arquivo binário (ex.: áudio) como Blob. */
export async function apiBlob(path, { json, signal } = {}) {
  const response = await doFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json || {}), signal });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error || `Erro HTTP ${response.status}`);
  }
  return response.blob();
}

/** Faz POST e lê a resposta em streaming (eventos "data: {...}"). */
export async function streamPost(path, body, { signal, onEvent }) {
  const response = await doFetch(path, { method: 'POST', body, signal });
  if (!response.ok || !response.body) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error || `Erro HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';
    for (const block of blocks) {
      const line = block.split('\n').find(l => l.startsWith('data:'));
      if (!line) continue;
      try { onEvent(JSON.parse(line.slice(5))); } catch { /* ignora trechos inválidos */ }
    }
  }
}

export function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function prettySize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function groupChats(chats) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups = { Fixadas: [], Hoje: [], Ontem: [], 'Últimos 7 dias': [], 'Últimos 30 dias': [], Anteriores: [] };
  for (const chat of chats) {
    const t = Number(chat.updatedAt || chat.createdAt || 0);
    if (chat.pinned) groups.Fixadas.push(chat);
    else if (t >= todayStart) groups.Hoje.push(chat);
    else if (t >= todayStart - 86400000) groups.Ontem.push(chat);
    else if (t >= todayStart - 7 * 86400000) groups['Últimos 7 dias'].push(chat);
    else if (t >= todayStart - 30 * 86400000) groups['Últimos 30 dias'].push(chat);
    else groups.Anteriores.push(chat);
  }
  return Object.entries(groups).filter(([, items]) => items.length);
}
