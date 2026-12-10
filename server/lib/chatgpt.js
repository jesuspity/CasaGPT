// Conversa com o ChatGPT usando o login da sua conta (assinatura), sem chave de API.
// Usa o Codex CLI oficial da OpenAI com um login PRÓPRIO do Casa GPT (pasta
// ~/.casagpt/codex-home, fora do Google Drive), separado do app Codex do computador: entrar ou sair aqui não
// mexe no login do Codex. Todas as ferramentas do Codex (terminal, arquivos,
// navegador, plugins) ficam desligadas: ele só responde texto.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { DATA_DIR } from './storage.js';

const require = createRequire(import.meta.url);
const WORK_DIR = path.join(DATA_DIR, 'chatgpt-work');
const CODEX_HOME = process.env.CASA_CODEX_HOME || path.join(os.homedir(), '.casagpt', 'codex-home');
const AUTH_FILE = path.join(CODEX_HOME, 'auth.json');
const AUTH_BACKUP = path.join(CODEX_HOME, 'auth.json.backup');
const codexEnv = () => ({ ...process.env, CODEX_HOME, NO_COLOR: '1' });
const DISABLED_FEATURES = [
  'shell_tool', 'unified_exec', 'shell_snapshot', 'apps', 'plugins', 'remote_plugin', 'browser_use', 'browser_use_external',
  'in_app_browser', 'computer_use', 'hooks', 'view_image', 'multi_agent', 'image_generation', 'tool_suggest', 'sleep_tool',
  'code_mode_host', 'memories'
];
const TIMEOUT_MS = 15 * 60 * 1000;

function codexScript() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  try { return require.resolve('@openai/codex/bin/codex.js'); } catch { return null; }
}

export function codexInstalled() {
  return Boolean(codexScript());
}

function run(args, { input, signal, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const script = codexScript();
    if (!script) return reject(new Error('Codex não instalado. Rode "npm install" na pasta do Casa GPT.'));
    const isJs = script.endsWith('.js');
    const child = spawn(isJs ? process.execPath : script, isJs ? [script, ...args] : args, {
      cwd: WORK_DIR, env: codexEnv(), stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeout);
    const onAbort = () => child.kill('SIGTERM');
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout, stderr });
    });
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
  });
}

fs.mkdirSync(WORK_DIR, { recursive: true });
fs.mkdirSync(CODEX_HOME, { recursive: true, mode: 0o700 });

// ---------- Login ----------
let statusCache = { at: 0, value: null };

export async function loginStatus({ force = false } = {}) {
  if (!force && statusCache.value && Date.now() - statusCache.at < 30000) return statusCache.value;
  let value;
  if (!codexInstalled()) value = { installed: false, loggedIn: false, method: '' };
  else {
    const { stdout, stderr } = await run(['login', 'status']).catch(e => ({ stdout: '', stderr: e.message }));
    const text = `${stdout}\n${stderr}`;
    const loggedIn = /logged in/i.test(text) && !/not logged in/i.test(text);
    value = { installed: true, loggedIn, method: /chatgpt/i.test(text) ? 'ChatGPT' : (/api key/i.test(text) ? 'chave de API' : ''), detail: text.trim().split('\n').at(-1) };
  }
  statusCache = { at: Date.now(), value };
  return value;
}

let loginProcess = null;
let loginState = { status: 'idle', url: '', code: '', error: '' };

/** Inicia o login por código de dispositivo: funciona inclusive pelo celular, fora de casa. */
export function startLogin() {
  if (loginProcess) return loginState;
  const script = codexScript();
  if (!script) throw new Error('Codex não instalado. Rode "npm install" na pasta do Casa GPT.');
  loginState = { status: 'starting', url: '', code: '', error: '' };
  // O Codex apaga o login atual ao iniciar um novo: guarda uma cópia para restaurar se o novo não for concluído.
  try { if (fs.existsSync(AUTH_FILE)) fs.copyFileSync(AUTH_FILE, AUTH_BACKUP); } catch { /* sem login anterior */ }
  const isJs = script.endsWith('.js');
  const child = spawn(isJs ? process.execPath : script, [...(isJs ? [script] : []), 'login', '--device-auth'], {
    cwd: WORK_DIR, env: codexEnv(), stdio: ['ignore', 'pipe', 'pipe']
  });
  loginProcess = child;
  let output = '';
  const onData = data => {
    output += String(data).replace(/\x1b\[[0-9;]*m/g, '');
    const url = output.match(/https:\/\/\S+/);
    const code = output.match(/\b([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/);
    if (url) loginState.url = url[0].replace(/[.)]+$/, '');
    if (code) loginState.code = code[1];
    if (loginState.url && loginState.code) loginState.status = 'waiting';
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const timer = setTimeout(() => child.kill('SIGTERM'), 15 * 60 * 1000);
  child.on('close', code => {
    clearTimeout(timer);
    loginProcess = null;
    statusCache = { at: 0, value: null };
    modelsCache = { at: 0, value: null };
    restoreBackup(code === 0);
    loginState = child.cancelled ? { status: 'idle', url: '', code: '', error: '' } : code === 0
      ? { status: 'done', url: '', code: '', error: '' }
      : { status: 'error', url: '', code: '', error: output.trim().split('\n').filter(Boolean).at(-1) || 'O login não foi concluído.' };
  });
  return loginState;
}

function restoreBackup(succeeded) {
  try {
    if (!fs.existsSync(AUTH_BACKUP)) return;
    if (!succeeded && !fs.existsSync(AUTH_FILE)) fs.renameSync(AUTH_BACKUP, AUTH_FILE);
    else fs.rmSync(AUTH_BACKUP, { force: true });
  } catch { /* ignore */ }
}

export function cancelLogin() {
  if (loginProcess) { loginProcess.cancelled = true; loginProcess.kill('SIGTERM'); }
  loginProcess = null;
  loginState = { status: 'idle', url: '', code: '', error: '' };
  return loginState;
}

export function getLoginState() {
  return loginState;
}

// ---------- Modelos ----------
let modelsCache = { at: 0, value: null };

export async function listModels() {
  if (modelsCache.value && Date.now() - modelsCache.at < 30 * 60 * 1000) return modelsCache.value;
  const { stdout, code } = await run(['debug', 'models'], { timeout: 30000 });
  if (code !== 0) throw new Error('Não foi possível listar os modelos do ChatGPT.');
  const json = JSON.parse(stdout);
  const list = (Array.isArray(json) ? json : json.models || [])
    .filter(m => m && m.slug && m.visibility !== 'hide' && !/review/i.test(m.slug))
    .map(m => ({ id: m.slug, name: m.display_name || m.slug, description: m.description || '', vision: (m.input_modalities || []).includes('image') }));
  modelsCache = { at: Date.now(), value: list };
  return list;
}

// ---------- Conversa ----------
function textOf(content) {
  if (typeof content === 'string') return content;
  return (content || []).filter(p => p.type === 'text').map(p => p.text).join('\n');
}

function writeImages(messages, dir) {
  const files = [];
  const last = messages.at(-1);
  if (!Array.isArray(last?.content)) return files;
  for (const part of last.content) {
    const url = part.type === 'image_url' ? part.image_url?.url : null;
    const match = url && url.match(/^data:image\/([\w+.-]+);base64,(.+)$/);
    if (!match) continue;
    const ext = match[1].replace('jpeg', 'jpg').replace(/\+.*/, '');
    const file = path.join(dir, `imagem-${files.length + 1}.${ext}`);
    fs.writeFileSync(file, Buffer.from(match[2], 'base64'));
    files.push(file);
  }
  return files;
}

function buildPrompt(messages) {
  const system = messages.filter(m => m.role === 'system').map(m => textOf(m.content)).join('\n\n');
  const chat = messages.filter(m => m.role !== 'system');
  const last = chat.at(-1);
  const history = chat.slice(0, -1).map(m => `### ${m.role === 'user' ? 'Usuário' : 'Assistente'}\n${textOf(m.content)}`).join('\n\n');
  return [
    'Você está respondendo dentro do Casa GPT, um aplicativo de chat. Responda apenas com texto (Markdown). Você não tem acesso a terminal, arquivos ou internet nesta conversa; não tente usar ferramentas.',
    system ? `<instrucoes_do_sistema>\n${system}\n</instrucoes_do_sistema>` : '',
    history ? `<historico_da_conversa>\n${history}\n</historico_da_conversa>` : '',
    `<mensagem_atual_do_usuario>\n${textOf(last?.content)}\n</mensagem_atual_do_usuario>`,
    'Responda à mensagem atual do usuário.'
  ].filter(Boolean).join('\n\n');
}

export async function streamChatGPT({ model, messages, signal, onEvent, reasoningEffort }) {
  const status = await loginStatus();
  if (!status.installed) throw new Error('ChatGPT: o Codex não está instalado. Rode "npm install" na pasta do Casa GPT.');
  if (!status.loggedIn) throw new Error('ChatGPT: entre com sua conta em Configurações → Provedores → ChatGPT.');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'casagpt-img-'));
  const images = writeImages(messages, tmp);
  const args = [
    'exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
    '--sandbox', 'read-only', '-c', 'approval_policy="never"',
    ...(reasoningEffort ? ['-c', `model_reasoning_effort="${reasoningEffort}"`] : []),
    ...DISABLED_FEATURES.flatMap(f => ['--disable', f]),
    ...(model ? ['-m', model] : []),
    ...images.flatMap(file => ['-i', file]),
    '-C', WORK_DIR, '-'
  ];

  const script = codexScript();
  const isJs = script.endsWith('.js');
  const child = spawn(isJs ? process.execPath : script, isJs ? [script, ...args] : args, {
    cwd: WORK_DIR, env: codexEnv(), stdio: ['pipe', 'pipe', 'pipe']
  });
  const onAbort = () => child.kill('SIGTERM');
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MS);
  child.stdin.end(buildPrompt(messages));
  onEvent({ type: 'model', model });

  let buffer = '';
  let pending = null; // última mensagem do agente: só no fim sabemos se é a resposta final
  let failure = '';
  let stderr = '';
  child.stderr.on('data', d => { stderr += d; });

  const handle = event => {
    const item = event.item || {};
    if (event.type === 'item.completed' && item.type === 'agent_message' && item.text) {
      // Mensagens intermediárias ("vou verificar…") viram raciocínio; a última é a resposta.
      if (pending) onEvent({ type: 'reasoning', delta: `${pending}\n\n` });
      pending = item.text;
    } else if (event.type === 'item.completed' && item.type === 'reasoning' && item.text) {
      onEvent({ type: 'reasoning', delta: `${item.text}\n\n` });
    } else if (event.type === 'turn.completed' && event.usage) {
      const u = event.usage;
      onEvent({ type: 'usage', usage: { prompt_tokens: u.input_tokens, completion_tokens: u.output_tokens, total_tokens: (u.input_tokens || 0) + (u.output_tokens || 0) } });
    } else if (event.type === 'turn.failed') {
      failure = event.error?.message || 'falha ao gerar a resposta';
    } else if (event.type === 'error') {
      failure = event.message || failure;
    }
  };

  await new Promise(resolve => {
    child.stdout.on('data', data => {
      buffer += data;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim().startsWith('{')) continue;
        try { handle(JSON.parse(line)); } catch { /* linha que não é JSON */ }
      }
    });
    child.on('close', resolve);
    child.on('error', error => { failure = error.message; resolve(); });
  });
  clearTimeout(timer);
  signal?.removeEventListener('abort', onAbort);
  fs.rmSync(tmp, { recursive: true, force: true });

  if (pending) onEvent({ type: 'text', delta: pending });
  if (signal?.aborted) return;
  if (!pending) {
    const reason = failure || stderr.trim().split('\n').filter(l => !/^WARNING|^- /.test(l)).at(-1) || 'sem resposta';
    if (/usage limit|rate limit|quota/i.test(reason)) throw new Error(`ChatGPT: limite de uso da sua assinatura atingido. ${reason}`);
    if (/log ?in|auth|401|unauthorized/i.test(reason)) { statusCache = { at: 0, value: null }; throw new Error(`ChatGPT: é preciso entrar de novo com sua conta. ${reason}`); }
    throw new Error(`ChatGPT: ${reason}`);
  }
}
