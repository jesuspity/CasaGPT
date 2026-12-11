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
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './storage.js';
import { displayArgs } from './agent.js';
import { normalizeEffort } from './effort.js';

import { codexConnectorArgs, connectorPrompt } from './connectors.js';
const require = createRequire(import.meta.url);
const WORK_DIR = path.join(DATA_DIR, 'chatgpt-work');
const CODEX_HOME = process.env.CASA_CODEX_HOME || path.join(os.homedir(), '.casagpt', 'codex-home');
const AUTH_FILE = path.join(CODEX_HOME, 'auth.json');
const AUTH_BACKUP = path.join(CODEX_HOME, 'auth.json.backup');
const codexEnv = () => ({ ...process.env, CODEX_HOME, NO_COLOR: '1' });
const DISABLED_FEATURES = [
  'shell_tool', 'unified_exec', 'shell_snapshot', 'apps', 'plugins', 'remote_plugin', 'browser_use', 'browser_use_external',
  'in_app_browser', 'computer_use', 'hooks', 'view_image', 'multi_agent', 'image_generation', 'tool_suggest', 'sleep_tool',
  'code_mode_host', 'code_mode', 'memories'
];
// A busca da OpenAI e as ferramentas MCP (modo Agente e conectores) precisam do "code_mode_host" (estrutura que
// executa as ferramentas do Codex). Ele só fica ligado nesses casos; terminal (shell_tool/unified_exec) e o "code_mode" continuam desligados.
const disabledFeatures = web => DISABLED_FEATURES.filter(f => !(web && f === 'code_mode_host'));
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
    child.stdin.on('error', () => { /* o Codex saiu antes de ler: o código de saída já informa a falha */ });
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
const IDLE = { status: 'idle', method: '', url: '', code: '', error: '', hint: '' };
let loginState = { ...IDLE };

/** O ChatGPT vem com o login por código de dispositivo desligado; o Codex avisa para ativar em Segurança. */
function friendlyLoginError(output) {
  const tail = output.trim().split('\n').filter(Boolean).slice(-3).join(' ');
  if (/(dispositivo|device)/i.test(tail) && /(seguran|security|settings|configura)/i.test(tail)) {
    return { error: 'Sua conta do ChatGPT está com o login por código de dispositivo desligado.', hint: 'device-auth-disabled' };
  }
  if (/address already in use|1455/i.test(tail)) {
    return { error: 'A porta 1455, usada pelo login pelo navegador, está ocupada (outro login do Codex aberto?). Feche-o e tente de novo.', hint: '' };
  }
  return { error: output.trim().split('\n').filter(Boolean).at(-1) || 'O login não foi concluído.', hint: '' };
}

/**
 * Inicia o login da conta do ChatGPT.
 * - 'device' (padrão): código de dispositivo; funciona de qualquer lugar, mas precisa estar ativado
 *   em chatgpt.com → Configurações → Segurança.
 * - 'browser': login pelo navegador com retorno para 127.0.0.1:1455; só funciona num navegador deste computador.
 */
export function startLogin({ method = 'device' } = {}) {
  if (loginProcess) return loginState;
  const script = codexScript();
  if (!script) throw new Error('Codex não instalado. Rode "npm install" na pasta do Casa GPT.');
  const browser = method === 'browser';
  loginState = { ...IDLE, status: 'starting', method: browser ? 'browser' : 'device' };
  // O Codex apaga o login atual ao iniciar um novo: guarda uma cópia para restaurar se o novo não for concluído.
  try { if (fs.existsSync(AUTH_FILE)) fs.copyFileSync(AUTH_FILE, AUTH_BACKUP); } catch { /* sem login anterior */ }
  const isJs = script.endsWith('.js');
  const args = browser ? ['login'] : ['login', '--device-auth'];
  const child = spawn(isJs ? process.execPath : script, [...(isJs ? [script] : []), ...args], {
    cwd: WORK_DIR, env: codexEnv(), stdio: ['ignore', 'pipe', 'pipe']
  });
  loginProcess = child;
  let output = '';
  const onData = data => {
    output += String(data).replace(/\x1b\[[0-9;]*m/g, '');
    if (browser) {
      const url = output.match(/https:\/\/auth\.openai\.com\/oauth\/authorize\S+/);
      if (url) { loginState.url = url[0]; loginState.status = 'waiting'; }
      return;
    }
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
    // Um login cancelado que termina depois de outro ter começado não mexe no estado do novo.
    if (child.cancelled || loginProcess !== child) return;
    loginProcess = null;
    statusCache = { at: 0, value: null };
    modelsCache = { at: 0, value: null };
    restoreBackup(code === 0);
    const method = loginState.method;
    loginState = child.cancelled ? { ...IDLE } : code === 0
      ? { ...IDLE, status: 'done', method }
      : { ...IDLE, status: 'error', method, ...friendlyLoginError(output) };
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
  loginState = { ...IDLE };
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
    .map(m => {
      const levels = (m.supported_reasoning_levels || []).map(level => level?.effort || level).filter(level => typeof level === 'string');
      return {
        id: m.slug, name: m.display_name || m.slug, description: m.description || '', vision: (m.input_modalities || []).includes('image'),
        effort: levels.length ? { levels, default: m.default_reasoning_level || '' } : undefined
      };
    });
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

function buildPrompt(messages, { agent = false, web = false, connectors = [] } = {}) {
  const system = messages.filter(m => m.role === 'system').map(m => textOf(m.content)).join('\n\n');
  const chat = messages.filter(m => m.role !== 'system');
  const last = chat.at(-1);
  const history = chat.slice(0, -1).map(m => `### ${m.role === 'user' ? 'Usuário' : 'Assistente'}\n${textOf(m.content)}`).join('\n\n');
  return [
    agent
      ? 'Você está respondendo dentro do Casa GPT, no modo Agente. Para trabalhar com arquivos, comandos, documentos e downloads use SOMENTE as ferramentas do servidor MCP "casa" (list_files, read_file, write_file, edit_file, delete_path, move_path, make_dir, search_files, run_command, create_document, download_url). Elas atuam na pasta de trabalho desta conversa. Responda em Markdown.'
      : connectors.length && !web
        ? 'Você está respondendo dentro do Casa GPT, um aplicativo de chat. Responda com texto (Markdown). Você não tem terminal, arquivos locais nem internet; as únicas ferramentas permitidas são as dos conectores descritos abaixo.'
      : web
        ? 'Você está respondendo dentro do Casa GPT, um aplicativo de chat. Responda com texto (Markdown). Nesta conversa você PODE pesquisar na internet com a ferramenta de busca (web search): use-a sempre que a pergunta depender de informações atuais, específicas ou que você não tem certeza, confira nas fontes (sites oficiais primeiro) e cite os links. Não invente dados. Você não tem acesso a terminal nem a arquivos nesta conversa.'
        : 'Você está respondendo dentro do Casa GPT, um aplicativo de chat. Responda apenas com texto (Markdown). Você não tem acesso a terminal, arquivos ou internet nesta conversa; não tente usar ferramentas.',
    connectors.length ? connectorPrompt(connectors) : '',
    agent && web ? 'Você também pode pesquisar na internet com a ferramenta de busca (web search) quando precisar; cite as fontes com links.' : '',
    web ? `Data de hoje: ${new Date().toLocaleDateString('pt-BR')}.` : '',
    system ? `<instrucoes_do_sistema>\n${system}\n</instrucoes_do_sistema>` : '',
    history ? `<historico_da_conversa>\n${history}\n</historico_da_conversa>` : '',
    `<mensagem_atual_do_usuario>\n${textOf(last?.content)}\n</mensagem_atual_do_usuario>`,
    'Responda à mensagem atual do usuário.'
  ].filter(Boolean).join('\n\n');
}

const MCP_SERVER = fileURLToPath(new URL('../mcp-server.js', import.meta.url));
const toml = value => JSON.stringify(value);

/**
 * Conversa com o ChatGPT. Com agent = { root, network, allowCommands }, o Codex recebe
 * as ferramentas do Casa GPT (servidor MCP) para trabalhar na pasta de trabalho.
 * oss = 'ollama' usa um modelo local no lugar do ChatGPT (usado em testes).
 */
export async function streamChatGPT({ model, messages, signal, onEvent, reasoningEffort, agent = null, oss = null, web = false, connectors = [] }) {
  const status = oss ? { installed: true, loggedIn: true } : await loginStatus();
  if (!status.installed) throw new Error('ChatGPT: o Codex não está instalado. Rode "npm install" na pasta do Casa GPT.');
  if (!status.loggedIn) throw new Error('ChatGPT: entre com sua conta em Configurações → Provedores → ChatGPT.');
  const workDir = agent ? agent.root : WORK_DIR;
  const steps = [];

  const script = codexScript();
  if (!script) throw new Error('ChatGPT: o Codex não está instalado. Rode "npm install" na pasta do Casa GPT.');
  if (signal?.aborted) throw Object.assign(new Error('Interrompido'), { name: 'AbortError' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'casagpt-img-'));
  const images = writeImages(messages, tmp);
  const conn = codexConnectorArgs(connectors);
  const serverNames = Object.fromEntries(connectors.map(c => [String(c.id).toLowerCase().replace(/[^a-z0-9_]/g, '_'), c.name]));
  const args = [
    'exec', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
    '--sandbox', 'read-only', '-c', 'approval_policy="never"',
    ...(normalizeEffort(reasoningEffort) ? ['-c', `model_reasoning_effort="${normalizeEffort(reasoningEffort)}"`] : []),
    // Busca na internet da própria OpenAI (nada roda neste computador); desligada quando não pedida.
    '-c', `web_search="${web && !oss ? 'live' : 'disabled'}"`,
    ...disabledFeatures(Boolean(web || agent || connectors.length) && !oss).flatMap(f => ['--disable', f]),
    ...(oss ? ['--oss', '--local-provider', oss] : []),
    ...(agent ? [
      '-c', `mcp_servers.casa.command=${toml(process.execPath)}`,
      '-c', `mcp_servers.casa.args=${toml([MCP_SERVER, agent.root, agent.network ? '1' : '0', agent.allowCommands ? '1' : '0'])}`,
      '-c', 'mcp_servers.casa.default_tools_approval_mode="approve"',
      '-c', 'mcp_servers.casa.startup_timeout_sec=30',
      '-c', 'mcp_servers.casa.tool_timeout_sec=900'
    ] : []),
    ...conn.args,
    ...(model ? ['-m', model] : []),
    ...images.flatMap(file => ['-i', file]),
    '-C', workDir, '-'
  ];

  const isJs = script.endsWith('.js');
  const child = spawn(isJs ? process.execPath : script, isJs ? [script, ...args] : args, {
    cwd: workDir, env: { ...codexEnv(), ...conn.env }, stdio: ['pipe', 'pipe', 'pipe']
  });
  child.stdin.on('error', () => { /* idem: a saída antecipada já é tratada pelo código de saída */ });
  const onAbort = () => child.kill('SIGTERM');
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => child.kill('SIGTERM'), agent ? TIMEOUT_MS * 4 : TIMEOUT_MS);
  child.stdin.end(buildPrompt(messages, { agent: Boolean(agent), web, connectors }));
  onEvent({ type: 'model', model });

  let buffer = '';
  let pending = null; // última mensagem do agente: só no fim sabemos se é a resposta final
  let failure = '';
  let stderr = '';
  child.stderr.on('data', d => { stderr += d; });

  let wroteText = false;
  const handle = event => {
    const item = event.item || {};
    if (item.type === 'web_search' && (event.type === 'item.started' || event.type === 'item.completed')) {
      // Pesquisas da busca da OpenAI aparecem na lista de ações, como as ferramentas do Casa GPT.
      const action = item.action || {};
      const query = item.query || (action.queries || [])[0] || action.query || '';
      const url = action.url || '';
      const step = {
        id: item.id, name: url ? 'read_url' : 'web_search', args: url ? { url, ...(action.pattern ? { procurar: action.pattern } : {}) } : (query ? { query } : {}),
        status: event.type === 'item.started' ? 'running' : 'done',
        summary: url ? (action.pattern ? `Procurou “${action.pattern}” em ${url}` : `Abriu ${url}`) : query ? `Pesquisou “${query.slice(0, 80)}”` : 'Pesquisando na internet…'
      };
      onEvent({ type: 'tool', step });
      if (event.type === 'item.completed') steps.push(step);
      return;
    }
    if ((agent || connectors.length) && item.type === 'mcp_tool_call' && (event.type === 'item.started' || event.type === 'item.completed')) {
      const content = item.result?.content || [];
      const text = content.map(c => c.text || '').join('\n');
      const structured = item.result?.structured_content || item.result?.structuredContent || {};
      const failed = event.type === 'item.completed' && (item.status === 'failed' || item.error || item.result?.is_error || /^ERRO:/.test(text));
      const step = {
        id: item.id, name: item.tool, args: displayArgs(item.tool, item.arguments || {}),
        status: event.type === 'item.started' ? 'running' : failed ? 'error' : 'done',
        summary: structured.summary || (failed ? `${item.tool}: ${(item.error?.message || text).replace(/^ERRO:\s*/, '').slice(0, 200)}` : (serverNames[item.server] ? `${serverNames[item.server]}: ${item.tool}` : item.tool)),
        ...(item.tool === 'run_command' && event.type === 'item.completed' ? { stdout: text.slice(-4000) } : {}),
        ...(failed ? { error: item.error?.message || text.replace(/^ERRO:\s*/, '') } : {})
      };
      onEvent({ type: 'tool', step });
      if (event.type === 'item.completed') {
        steps.push(step);
        if (structured.changed?.length || item.tool === 'run_command') onEvent({ type: 'files' });
      }
      return;
    }
    if (agent && event.type === 'item.completed' && item.type === 'agent_message' && item.text) {
      // No modo Agente, cada mensagem do ChatGPT entre as ferramentas faz parte da resposta.
      onEvent({ type: 'text', delta: `${wroteText ? '\n\n' : ''}${item.text}` });
      wroteText = true;
      pending = null;
      return;
    }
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
  if (signal?.aborted) return { steps };
  if (!pending && !wroteText) {
    const reason = failure || stderr.trim().split('\n').filter(l => !/^WARNING|^- /.test(l)).at(-1) || 'sem resposta';
    if (/usage limit|rate limit|quota/i.test(reason)) throw new Error(`ChatGPT: limite de uso da sua assinatura atingido. ${reason}`);
    if (/log ?in|auth|401|unauthorized/i.test(reason)) { statusCache = { at: 0, value: null }; throw new Error(`ChatGPT: é preciso entrar de novo com sua conta. ${reason}`); }
    throw new Error(`ChatGPT: ${reason}`);
  }
  return { steps };
}
