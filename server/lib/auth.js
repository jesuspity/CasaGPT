import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, DATA_DIR, readJSON, writeJSON } from './storage.js';

export const USERS_FILE = process.env.CASA_USERS_FILE || path.join(ROOT, 'users.json');
const EXAMPLE_FILE = path.join(ROOT, 'users.example.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const SESSION_DAYS = 30;

// Primeira execução: cria users.json a partir do exemplo para que o usuário possa editar.
if (!fs.existsSync(USERS_FILE) && fs.existsSync(EXAMPLE_FILE)) {
  fs.copyFileSync(EXAMPLE_FILE, USERS_FILE);
  try { fs.chmodSync(USERS_FILE, 0o600); } catch { /* Windows */ }
  console.log(`Arquivo de usuários criado em ${USERS_FILE}. Troque as senhas padrão!`);
}

/** Lê users.json a cada chamada (com cache por data de modificação) para que edições valham na hora. */
let usersCache = { mtime: 0, users: [] };
export function loadUsers() {
  try {
    const { mtimeMs } = fs.statSync(USERS_FILE);
    if (mtimeMs !== usersCache.mtime) {
      const json = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
      const list = Array.isArray(json) ? json : (json.usuarios || json.users || []);
      usersCache = {
        mtime: mtimeMs,
        users: list
          .map(u => ({
            username: String(u.usuario ?? u.username ?? '').trim().toLowerCase(),
            password: String(u.senha ?? u.password ?? ''),
            name: String(u.nome ?? u.name ?? u.usuario ?? u.username ?? ''),
            admin: Boolean(u.admin),
            // Modo Agente (arquivos e comandos): administradores por padrão; outros só com "agente": true.
            agent: Boolean(u.agente ?? u.agent ?? u.admin)
          }))
          .filter(u => u.username && u.password)
      };
    }
  } catch (error) {
    if (usersCache.mtime !== -1) console.error(`Não foi possível ler ${USERS_FILE}: ${error.message}`);
    usersCache = { mtime: -1, users: [] };
  }
  return usersCache.users;
}

const fingerprint = user => crypto.createHash('sha256').update(`${user.username}\0${user.password}`).digest('hex').slice(0, 24);

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// Sessões: o token fica no navegador; aqui guardamos só o hash dele.
let sessions = readJSON(SESSIONS_FILE, {});
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
function persist() {
  const now = Date.now();
  for (const [key, s] of Object.entries(sessions)) if (s.expires < now) delete sessions[key];
  writeJSON(SESSIONS_FILE, sessions);
}

// Senhas de exemplo publicadas no GitHub: não valem para acesso de fora.
function defaultPasswords() {
  try {
    const json = JSON.parse(fs.readFileSync(EXAMPLE_FILE, 'utf8'));
    return new Set((json.usuarios || []).map(u => String(u.senha || '')).filter(Boolean));
  } catch {
    return new Set();
  }
}

// Proteção contra tentativa e erro: 5 falhas seguidas bloqueiam o IP por 60 s;
// mais de 30 falhas em 10 min (de qualquer lugar) bloqueiam logins remotos por 10 min.
const failures = new Map();
let globalFailures = [];
let globalLockUntil = 0;
function checkThrottle(ip, remote) {
  if (remote && globalLockUntil > Date.now()) {
    throw Object.assign(new Error('Muitas tentativas de login. Acesso remoto pausado por alguns minutos.'), { status: 429 });
  }
  const f = failures.get(ip);
  if (f && f.until > Date.now()) {
    const wait = Math.ceil((f.until - Date.now()) / 1000);
    throw Object.assign(new Error(`Muitas tentativas. Aguarde ${wait} s.`), { status: 429 });
  }
}
function registerFailure(ip) {
  const now = Date.now();
  globalFailures = globalFailures.filter(t => t > now - 600_000).concat(now);
  if (globalFailures.length > 30) { globalLockUntil = now + 600_000; globalFailures = []; }
  const f = failures.get(ip) || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= 5) { f.until = Date.now() + 60_000; f.count = 0; }
  failures.set(ip, f);
}

export function login(username, password, ip, { remote = false } = {}) {
  checkThrottle(ip, remote);
  const name = String(username || '').trim().toLowerCase();
  const user = loadUsers().find(u => u.username === name);
  // Compara mesmo quando o usuário não existe, para não revelar quais usuários existem.
  const ok = safeEqual(user ? user.password : crypto.randomUUID(), String(password || '')) && Boolean(user);
  if (!ok) {
    registerFailure(ip);
    throw Object.assign(new Error('Usuário ou senha incorretos.'), { status: 401 });
  }
  failures.delete(ip);
  if (remote && defaultPasswords().has(user.password)) {
    throw Object.assign(new Error('Esta conta ainda usa a senha padrão. Troque-a no users.json para entrar de fora de casa.'), { status: 403 });
  }
  const token = crypto.randomBytes(32).toString('base64url');
  sessions[hashToken(token)] = { username: user.username, fp: fingerprint(user), created: Date.now(), expires: Date.now() + SESSION_DAYS * 86400000 };
  persist();
  return { token, user: publicUser(user) };
}

export function logout(token) {
  if (!token) return;
  delete sessions[hashToken(token)];
  persist();
}

/** Valida o token. A sessão cai se o usuário foi removido ou trocou de senha no users.json. */
export function authenticate(token) {
  if (!token) return null;
  const session = sessions[hashToken(token)];
  if (!session || session.expires < Date.now()) return null;
  const user = loadUsers().find(u => u.username === session.username);
  if (!user || fingerprint(user) !== session.fp) {
    delete sessions[hashToken(token)];
    persist();
    return null;
  }
  return publicUser(user);
}

export function publicUser(user) {
  return { username: user.username, name: user.name || user.username, admin: user.admin, agent: Boolean(user.agent) };
}

export function tokenFrom(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  // Imagens e downloads (<img>, <a href>) não enviam cabeçalhos: aceitam ?token=.
  if (req.method === 'GET' && typeof req.query?.token === 'string') return req.query.token;
  return '';
}
