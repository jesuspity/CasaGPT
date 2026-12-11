// Executa comandos do agente dentro de um sandbox do macOS (sandbox-exec):
// - só escreve na pasta de trabalho da conversa;
// - não lê nada de /Users (sua pasta pessoal, o Casa GPT, apis.json, users.json…),
//   exceto a própria pasta de trabalho;
// - não acessa serviços locais (127.0.0.1); internet é opcional.
// Em outros sistemas a execução fica desativada (não há sandbox equivalente).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const MAX_OUTPUT = 60_000;
export const sandboxAvailable = () => process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec');

const quote = p => `"${String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function profile(root, { network }) {
  // Pasta temporária do usuário (/var/folders/…): outros apps guardam arquivos lá; fica bloqueada.
  const userTemp = path.dirname(fs.realpathSync(os.tmpdir()));
  const home = fs.realpathSync(os.homedir());
  const allowReadHome = [root];
  // Ferramentas instaladas dentro da pasta pessoal (ex.: node via nvm) continuam legíveis.
  const nodeDir = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
  if (nodeDir.startsWith(home)) allowReadHome.push(nodeDir);
  return `(version 1)
(allow default)
(deny file-write*)
(allow file-write*
  (subpath ${quote(root)})
  (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper")
  (regex #"^/dev/(tty|fd/|ttys)"))
; Sem links: um link criado na pasta poderia apontar para fora dela (dados de outros usuários, senhas).
(deny file-write-create (vnode-type SYMLINK))
(deny file-link)
(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/var/root") (subpath ${quote(userTemp)}))
(allow file-read* ${allowReadHome.map(p => `(subpath ${quote(p)})`).join(' ')})
(allow file-read-metadata)
(deny network-outbound (remote ip "localhost:*"))
; Sem controlar outros apps (AppleScript, Finder, "open") nem ler a área de transferência.
(deny appleevent-send)
(deny mach-lookup
  (global-name-regex #"^com\.apple\.(coreservices|CoreServices|lsd|launchservices|LaunchServices)")
  (global-name-regex #"^com\.apple\.pasteboard")
  (global-name "com.apple.windowserver.active") (global-name "com.apple.dock.server") (global-name "com.apple.tccd"))
(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/usr/bin/osacompile")
  (literal "/usr/bin/pbcopy") (literal "/usr/bin/pbpaste") (literal "/usr/bin/screencapture") (literal "/usr/bin/sudo")
  (literal "/usr/sbin/screencapture") (literal "/usr/bin/security") (literal "/usr/bin/crontab") (literal "/usr/bin/at")
  (literal "/bin/launchctl") (literal "/usr/bin/defaults") (literal "/usr/bin/shortcuts") (literal "/usr/bin/automator"))
${network ? '' : '(deny network-outbound (remote ip "*:*"))\n(deny network-outbound (remote unix-socket))'}
`;
}

/**
 * Roda um comando no shell (zsh) dentro da pasta de trabalho.
 * Devolve { code, stdout, stderr, timedOut, ms }.
 */
export function runSandboxed(root, command, { timeout = 120, network = true, cwd = root, signal, onOutput } = {}) {
  if (!sandboxAvailable()) {
    return Promise.resolve({ code: -1, stdout: '', stderr: 'A execução de comandos só está disponível no macOS (sandbox de segurança).', timedOut: false, ms: 0 });
  }
  const seconds = Math.min(Math.max(Number(timeout) || 120, 5), 900);
  const started = Date.now();
  const home = path.join(root, '.home');
  const tmp = path.join(root, '.tmp');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  const env = {
    PATH: [path.join(root, '.venv', 'bin'), path.join(root, 'node_modules', '.bin'), '/opt/homebrew/bin', '/usr/local/bin', path.dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
    HOME: home,
    TMPDIR: tmp,
    LANG: 'pt_BR.UTF-8',
    LC_ALL: 'pt_BR.UTF-8',
    TERM: 'dumb',
    NO_COLOR: '1',
    PYTHONUNBUFFERED: '1',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
    npm_config_cache: path.join(home, '.npm'),
    npm_config_update_notifier: 'false',
    CASA_WORKSPACE: root
  };
  return new Promise(resolve => {
    const child = spawn('/usr/bin/sandbox-exec', ['-p', profile(root, { network }), '/bin/zsh', '-c', command], {
      cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const kill = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } };
    const timer = setTimeout(() => { timedOut = true; kill(); }, seconds * 1000);
    const onAbort = () => kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    const collect = which => data => {
      const text = String(data);
      if (which === 'out') stdout = (stdout + text).slice(-MAX_OUTPUT * 2);
      else stderr = (stderr + text).slice(-MAX_OUTPUT * 2);
      onOutput?.(text);
    };
    child.stdout.on('data', collect('out'));
    child.stderr.on('data', collect('err'));
    child.on('close', code => {
      clearTimeout(timer);
      // Encerra também processos deixados em segundo plano pelo comando.
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* já terminaram */ }
      signal?.removeEventListener('abort', onAbort);
      const cut = s => (s.length > MAX_OUTPUT ? `[… ${s.length - MAX_OUTPUT} caracteres iniciais omitidos]\n${s.slice(-MAX_OUTPUT)}` : s);
      resolve({ code, stdout: cut(stdout), stderr: cut(stderr), timedOut, ms: Date.now() - started });
    });
    child.on('error', error => {
      clearTimeout(timer);
      resolve({ code: -1, stdout: '', stderr: error.message, timedOut: false, ms: Date.now() - started });
    });
  });
}
