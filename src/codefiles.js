// Encontra os blocos de código de uma resposta em Markdown e descobre o nome de
// arquivo de cada um. Usado no navegador (botão Baixar) e no servidor (.zip).

const LANG_EXT = {
  python: 'py', py: 'py', python3: 'py', javascript: 'js', js: 'js', node: 'js', mjs: 'mjs', jsx: 'jsx',
  typescript: 'ts', ts: 'ts', tsx: 'tsx', html: 'html', htm: 'html', css: 'css', scss: 'scss', sass: 'sass', less: 'less',
  json: 'json', jsonc: 'json', bash: 'sh', sh: 'sh', shell: 'sh', zsh: 'sh', console: 'sh', powershell: 'ps1', ps1: 'ps1', pwsh: 'ps1',
  bat: 'bat', batch: 'bat', cmd: 'bat', java: 'java', c: 'c', h: 'h', cpp: 'cpp', 'c++': 'cpp', cc: 'cpp', hpp: 'hpp',
  csharp: 'cs', cs: 'cs', 'c#': 'cs', go: 'go', golang: 'go', rust: 'rs', rs: 'rs', ruby: 'rb', rb: 'rb', php: 'php',
  sql: 'sql', mysql: 'sql', postgresql: 'sql', yaml: 'yml', yml: 'yml', xml: 'xml', svg: 'svg', markdown: 'md', md: 'md',
  kotlin: 'kt', kt: 'kt', swift: 'swift', dart: 'dart', r: 'r', lua: 'lua', perl: 'pl', scala: 'scala', toml: 'toml',
  ini: 'ini', dockerfile: 'Dockerfile', docker: 'Dockerfile', makefile: 'Makefile', make: 'Makefile', vue: 'vue', svelte: 'svelte',
  text: 'txt', txt: 'txt', plaintext: 'txt', csv: 'csv', arduino: 'ino', ino: 'ino', vb: 'vb', vba: 'bas', vbnet: 'vb',
  matlab: 'm', octave: 'm', latex: 'tex', tex: 'tex', env: 'env', dotenv: 'env', graphql: 'graphql', proto: 'proto',
  groovy: 'groovy', gradle: 'gradle', julia: 'jl', fortran: 'f90', asm: 'asm', nasm: 'asm', elixir: 'ex', erlang: 'erl',
  haskell: 'hs', clojure: 'clj', solidity: 'sol', terraform: 'tf', hcl: 'tf', nginx: 'conf', apache: 'conf', diff: 'diff', patch: 'patch'
};

const PATH_RE = /(?:^|[\s`*'"(:])((?:\.{0,2}\/)?(?:[\w@\-.]+\/)*[\w@\-]+(?:\.[\w-]+)*\.[A-Za-z][A-Za-z0-9]{0,9}|(?:[\w@\-.]+\/)*(?:Dockerfile|Makefile|Procfile|LICENSE|Gemfile))(?=$|[\s`*'"),:])/;

function cleanPath(value) {
  let p = String(value || '').trim().replace(/^[`*'"]+|[`*'":]+$/g, '').replace(/\\/g, '/');
  p = p.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (!p || p.includes('..') || p.length > 160 || /\s/.test(p)) return '';
  if (/^(https?|ftp):/i.test(p) || /^www\./i.test(p)) return '';
  // Evita confundir números (1.5) ou domínios comuns com arquivos.
  if (/^\d+(\.\d+)+$/.test(p) || /\.(com|org|net|br|io|gov|edu)$/i.test(p)) return '';
  return p;
}

function pathFromLine(line) {
  const text = String(line || '').trim();
  if (!text || text.length > 140) return '';
  const labeled = text.match(/(?:arquivo|file|filename|nome do arquivo|caminho|path)\s*[:=-]\s*[`*'"]*([^\s`*'"]+)/i);
  if (labeled) return cleanPath(labeled[1]);
  const quoted = text.match(/`([^`\s]+\.[A-Za-z0-9]{1,10}|[^`\s]*(?:Dockerfile|Makefile))`/);
  if (quoted) return cleanPath(quoted[1]);
  // Títulos curtos como "### src/app.py" ou "**main.py**".
  if (/^(#{1,6}\s|\*\*|__|\d+\.\s|[-*]\s)/.test(text) && text.split(/\s+/).length <= 6) {
    const match = text.match(PATH_RE);
    if (match) return cleanPath(match[1]);
  }
  return '';
}

function pathFromFirstLine(code) {
  const first = String(code || '').split('\n', 1)[0].trim();
  const match = first.match(/^(?:\/\/|#|--|;|%|'|<!--|\/\*|REM\s)\s*(?:(?:arquivo|file|filename|caminho|path)\s*[:=-]?\s*)?([^\s]+?)\s*(?:-->|\*\/)?$/i);
  if (!match) return '';
  const candidate = cleanPath(match[1]);
  return candidate && (candidate.includes('/') || /\.[A-Za-z][A-Za-z0-9]{0,9}$/.test(candidate) || /Dockerfile|Makefile/.test(candidate)) ? candidate : '';
}

function pathFromInfo(info) {
  const rest = String(info || '').trim();
  if (!rest) return '';
  const titled = rest.match(/(?:title|file|filename|name)\s*=\s*["']?([^"'\s]+)/i);
  if (titled) return cleanPath(titled[1]);
  const colon = rest.match(/^[\w+#-]+:(\S+)/); // ```python:src/app.py
  if (colon) return cleanPath(colon[1]);
  const single = rest.split(/\s+/);
  if (single.length >= 1 && /[./]/.test(single[single.length - 1])) return cleanPath(single[single.length - 1]);
  return '';
}

export function extensionFor(lang) {
  const key = String(lang || '').toLowerCase();
  return LANG_EXT[key] || (/^[a-z0-9]{1,6}$/.test(key) ? key : 'txt');
}

/**
 * Lista os blocos de código: { index, start, end, lang, code, filename, guessed }.
 * start/end são posições (caracteres) no Markdown original.
 */
export function extractCodeBlocks(markdown) {
  const source = String(markdown || '');
  const lines = source.split('\n');
  const offsets = [];
  let pos = 0;
  for (const line of lines) { offsets.push(pos); pos += line.length + 1; }

  const blocks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const open = lines[i].match(/^(\s{0,3})(`{3,}|~{3,})\s*([^\s`]*)\s*(.*)$/);
    if (!open) continue;
    const fence = open[2];
    let j = i + 1;
    while (j < lines.length && !new RegExp(`^\\s{0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`).test(lines[j])) j += 1;
    let code = lines.slice(i + 1, j).join('\n');
    let lang = (open[3] || '').replace(/[:{].*$/, '');
    let artifactName = '';
    if (/^(artefato|artifact)$/i.test(lang)) {
      // Artefato: o cabeçalho (tipo, id, titulo, ---) não faz parte do arquivo.
      const cut = code.split('\n').slice(0, 10).indexOf('---');
      const header = cut >= 0 ? code.split('\n').slice(0, cut).join('\n') : '';
      if (cut >= 0) code = code.split('\n').slice(cut + 1).join('\n');
      const kind = (header.match(/^\s*tipo\s*:\s*(\S+)/im) || [])[1] || '';
      const wanted = (header.match(/^\s*linguagem\s*:\s*(\S+)/im) || [])[1] || '';
      const title = (header.match(/^\s*(?:titulo|título)\s*:\s*(.+)$/im) || [])[1] || (header.match(/^\s*id\s*:\s*(\S+)/im) || [])[1] || 'artefato';
      const ext = { html: 'html', documento: 'md', svg: 'svg', mermaid: 'mmd', grafico: 'json' }[kind.toLowerCase()] || extensionFor(wanted);
      artifactName = `${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'artefato'}.${ext}`;
      lang = { html: 'html', documento: 'markdown', svg: 'svg', mermaid: 'mermaid', grafico: 'json' }[kind.toLowerCase()] || wanted || 'text';
    }
    let filename = artifactName || pathFromInfo(`${open[3].includes(':') ? open[3] : ''} ${open[4]}`.trim());
    if (!filename) {
      for (let k = i - 1, seen = 0; k >= 0 && seen < 2; k -= 1) {
        if (!lines[k].trim()) continue;
        seen += 1;
        filename = pathFromLine(lines[k]);
        if (filename || /^(\s{0,3})(`{3,}|~{3,})/.test(lines[k])) break;
      }
    }
    if (!filename) filename = pathFromFirstLine(code);
    blocks.push({ index: blocks.length, start: offsets[i], end: j < lines.length ? offsets[j] + lines[j].length : source.length, lang, code, filename, guessed: !filename });
    i = j;
  }

  // Nomes automáticos e sem repetição.
  const used = new Map();
  for (const block of blocks) {
    if (!block.filename) {
      const ext = extensionFor(block.lang);
      block.filename = /^[A-Z]/.test(ext) ? ext : `codigo-${block.index + 1}.${ext}`;
    }
    block.baseName = block.filename;
    const count = used.get(block.filename) || 0;
    used.set(block.filename, count + 1);
    if (count) block.filename = block.filename.replace(/(\.[^./]+)?$/, ext => `-${count + 1}${ext || ''}`);
  }
  return blocks;
}

/**
 * Junta os códigos de várias respostas num projeto: a versão mais recente de cada
 * arquivo nomeado vence; blocos sem nome vão para a pasta "trechos/".
 */
export function collectProjectFiles(markdownList) {
  const files = new Map();
  markdownList.forEach((markdown, m) => {
    for (const block of extractCodeBlocks(markdown)) {
      if (!block.code.trim()) continue;
      if (block.guessed) files.set(`auto:${m}:${block.index}`, { name: `trechos/resposta-${m + 1}-${block.filename}`, code: block.code });
      else files.set(block.baseName, { name: block.baseName, code: block.code });
    }
  });
  return [...files.values()];
}
