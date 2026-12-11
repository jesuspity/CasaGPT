import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, DATA_DIR, readJSON, writeJSON } from './storage.js';
import { hashPassword, verifyPassword, verifyDummy, isHashed, validateNewPassword } from './passwords.js';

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

/** Estrutura do arquivo: lista de usuários + onde ela fica (para regravar sem perder o resto). */
function readUsersFile() {
  const json = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  if (Array.isArray(json)) return { json, list: json, wrap: false };
  const key = json.usuarios ? 'usuarios' : json.users ? 'users' : 'usuarios';
  json[key] ||= [];
  return { json, list: json[key], wrap: true };
}
const passwordKey = u => ('senha' in u ? 'senha' : 'password' in u ? 'password' : 'senha');

function writeUsersFile(json) {
  const tmp = `${USERS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(json, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, USERS_FILE);
  usersCache.mtime = 0;
}

/** Senhas escritas em texto no users.json viram hash (uma vez); quem edita o arquivo à mão pode continuar digitando a senha comum. */
function upgradePlainPasswords() {
  try {
    const { json, list } = readUsersFile();
    let changed = 0;
    for (const user of list) {
      const key = passwordKey(user);
      const value = user[key];
      if (value && !isHashed(value)) { user[key] = hashPassword(String(value)); changed += 1; }
    }
    if (changed) {
      writeUsersFile(json);
      console.log(`Segurança: ${changed} senha(s) do users.json passaram a ser guardadas em hash (ninguém consegue ler a senha no arquivo).`);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`Não foi possível proteger as senhas de ${USERS_FILE}: ${error.message}`);
  }
}

/** Lê users.json a cada chamada (com cache por data de modificação) para que edições valham na hora. */
let usersCache = { mtime: 0, users: [] };
export function loadUsers() {
  try {
    let { mtimeMs } = fs.statSync(USERS_FILE);
    if (mtimeMs !== usersCache.mtime) {
      upgradePlainPasswords();
      ({ mtimeMs } = fs.statSync(USERS_FILE));
      const { list } = readUsersFile();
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
    // Falha passageira (sincronização do Drive, JSON editado à mão): mantém a última lista boa e não derruba as sessões.
    usersCache = { mtime: -1, users: error.code === 'ENOENT' ? [] : usersCache.users, failed: error.code !== 'ENOENT' };
  }
  return usersCache.users;
}

const fingerprint = user => crypto.createHash('sha256').update(`${user.username}\0${user.password}`).digest('hex').slice(0, 24);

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
  // A pausa geral só vale para endereços que já erraram: quem acerta a senha de primeira continua entrando.
  if (remote && globalLockUntil > Date.now() && failures.has(ip)) {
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
  const f = failures.get(ip) || { count: 0, until: 0, locks: 0 };
  f.count += 1;
  // 5 erros: bloqueio de 1 min, que dobra a cada nova rodada (até 1 h) enquanto o endereço não acertar a senha.
  if (f.count >= 5) { f.until = Date.now() + Math.min(60_000 * 2 ** (f.locks || 0), 3_600_000); f.locks = (f.locks || 0) + 1; f.count = 0; }
  failures.set(ip, f);
}

export function login(username, password, ip, { remote = false } = {}) {
  checkThrottle(ip, remote);
  const name = String(username || '').trim().toLowerCase();
  const user = loadUsers().find(u => u.username === name);
  // Confere mesmo quando o usuário não existe, para não revelar quais usuários existem (nem pelo tempo de resposta).
  const ok = user ? verifyPassword(password, user.password) : verifyDummy(password);
  if (!ok) {
    registerFailure(ip);
    throw Object.assign(new Error('Usuário ou senha incorretos.'), { status: 401 });
  }
  failures.delete(ip);
  if (remote && [...defaultPasswords()].some(plain => verifyPassword(plain, user.password))) {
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
    if (usersCache.failed) return null;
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


// ---------- Gerenciamento de usuários (tela Usuários, só administradores) ----------
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export function listUsersAdmin() {
  const defaults = [...defaultPasswords()];
  return loadUsers().map(u => ({ ...publicUser(u), defaultPassword: defaults.some(plain => verifyPassword(plain, u.password)) }));
}

function findRaw(list, username) {
  return list.find(u => String(u.usuario ?? u.username ?? '').trim().toLowerCase() === username);
}
const adminCount = list => list.filter(u => u.admin).length;

export function createUser({ username, name, password, admin = false, agent = false }) {
  const login = String(username || '').trim().toLowerCase();
  if (!USERNAME_RE.test(login)) throw fail('Usuário: 2 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.');
  const problem = validateNewPassword(password);
  if (problem) throw fail(problem);
  const { json, list } = readUsersFile();
  if (findRaw(list, login)) throw fail('Já existe um usuário com esse nome.', 409);
  list.push({ usuario: login, senha: hashPassword(password), nome: String(name || login).trim().slice(0, 60) || login, admin: Boolean(admin), agente: Boolean(agent || admin) });
  writeUsersFile(json);
  return publicUser(loadUsers().find(u => u.username === login));
}

export function updateUser(username, patch, { actor } = {}) {
  const login = String(username || '').trim().toLowerCase();
  const { json, list } = readUsersFile();
  const raw = findRaw(list, login);
  if (!raw) throw fail('Usuário não encontrado.', 404);
  if (typeof patch.name === 'string') raw.nome = patch.name.trim().slice(0, 60) || login;
  if (patch.admin !== undefined) {
    if (!patch.admin && raw.admin && adminCount(list) <= 1) throw fail('Precisa existir pelo menos um administrador.');
    if (!patch.admin && login === actor) throw fail('Você não pode tirar o próprio acesso de administrador.');
    raw.admin = Boolean(patch.admin);
  }
  if (patch.agent !== undefined) raw.agente = Boolean(patch.agent);
  if (patch.password !== undefined && patch.password !== '') {
    const problem = validateNewPassword(patch.password);
    if (problem) throw fail(problem);
    raw[passwordKey(raw)] = hashPassword(patch.password);
  }
  writeUsersFile(json);
  return publicUser(loadUsers().find(u => u.username === login));
}

export function deleteUser(username, { actor } = {}) {
  const login = String(username || '').trim().toLowerCase();
  if (login === actor) throw fail('Você não pode excluir o próprio usuário.');
  const { json, list } = readUsersFile();
  const raw = findRaw(list, login);
  if (!raw) throw fail('Usuário não encontrado.', 404);
  if (raw.admin && adminCount(list) <= 1) throw fail('Precisa existir pelo menos um administrador.');
  list.splice(list.indexOf(raw), 1);
  writeUsersFile(json);
  return true;
}

/** Cada pessoa troca a própria senha (exige a senha atual). As outras sessões dela são encerradas. */
export function changeOwnPassword(username, current, next) {
  const user = loadUsers().find(u => u.username === username);
  if (!user || !verifyPassword(current, user.password)) throw fail('A senha atual não confere.', 403);
  const problem = validateNewPassword(next);
  if (problem) throw fail(problem);
  if (verifyPassword(next, user.password)) throw fail('A nova senha precisa ser diferente da atual.');
  updateUser(username, { password: next });
  return true;
}

/** Cria uma sessão nova para o usuário (usado depois de trocar a senha, já que a troca encerra as anteriores). */
export function startSession(username) {
  const user = loadUsers().find(u => u.username === username);
  if (!user) throw fail('Usuário não encontrado.', 404);
  const token = crypto.randomBytes(32).toString('base64url');
  sessions[hashToken(token)] = { username: user.username, fp: fingerprint(user), created: Date.now(), expires: Date.now() + SESSION_DAYS * 86400000 };
  persist();
  return { token, user: publicUser(user) };
}
