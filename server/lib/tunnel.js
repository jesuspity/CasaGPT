import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './storage.js';

// Túnel Cloudflare ("quick tunnel"): cria um endereço https://….trycloudflare.com
// que encaminha para o programa local, sem abrir portas no roteador e sem conta.
const URL_FILE = path.join(DATA_DIR, 'endereco-publico.txt');
const CANDIDATES = [process.env.CLOUDFLARED_BIN, 'cloudflared', '/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe'].filter(Boolean);

let child = null;
let state = { status: 'off', url: '', error: '', since: 0 };
let wanted = false;
let port = 3210;
let restartTimer = null;

function findBinary() {
  for (const bin of CANDIDATES) {
    try {
      const r = spawnSync(bin, ['--version'], { timeout: 5000, windowsHide: true });
      if (r.status === 0) return bin;
    } catch { /* tenta o próximo */ }
  }
  return null;
}

export function tunnelState() {
  return { ...state, installed: Boolean(findBinaryCached()) };
}

let binCache;
function findBinaryCached() {
  if (binCache === undefined) binCache = findBinary();
  return binCache;
}

function launch() {
  const bin = findBinaryCached();
  if (!bin) {
    state = { status: 'error', url: '', error: 'cloudflared não está instalado. No macOS: brew install cloudflared. No Windows: winget install Cloudflare.cloudflared', since: Date.now() };
    return;
  }
  state = { status: 'starting', url: '', error: '', since: Date.now() };
  const self = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child = self;
  const onData = chunk => {
    if (child !== self) return;
    const text = String(chunk);
    const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (match && state.url !== match[0]) {
      state = { status: 'on', url: match[0], error: '', since: Date.now() };
      fs.writeFileSync(URL_FILE, `${match[0]}\n`);
      console.log(`\n🌐 Acesso de qualquer lugar: ${match[0]}\n`);
    }
  };
  self.stdout.on('data', onData);
  self.stderr.on('data', onData);
  self.on('error', error => { if (child !== self) return; state = { status: 'error', url: '', error: error.message, since: Date.now() }; });
  self.on('exit', code => {
    // Um túnel antigo que termina depois de outro ter começado não mexe no novo.
    if (child !== self) return;
    child = null;
    if (!wanted) return;
    // Caiu (internet fora, Mac dormiu…): tenta de novo em 10 s. O endereço muda.
    state = { status: 'starting', url: '', error: `Túnel encerrou (código ${code}); reconectando…`, since: Date.now() };
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => wanted && launch(), 10_000);
  });
}

export function startTunnel(localPort) {
  port = localPort;
  wanted = true;
  if (!child) launch();
  return tunnelState();
}

export function stopTunnel() {
  wanted = false;
  clearTimeout(restartTimer);
  if (child) child.kill();
  child = null;
  state = { status: 'off', url: '', error: '', since: Date.now() };
  try { fs.rmSync(URL_FILE, { force: true }); } catch { /* ignore */ }
  return tunnelState();
}

for (const sig of ['SIGINT', 'SIGTERM', 'exit']) {
  process.on(sig, () => { if (child) child.kill(); if (sig !== 'exit') process.exit(0); });
}
