// Internet para os modelos: pesquisa (DuckDuckGo, sem chave de API) e leitura de páginas,
// PDFs e documentos online. Só endereços públicos: nada da rede local ou do próprio computador.
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { extractDocumentText, decodeText } from './attachments.js';

// Identificação genérica (sem dados do usuário ou do projeto) para os sites consultados.
const USER_AGENT = 'Mozilla/5.0 (compatible; WebReader/1.0)';
const MAX_PAGE_BYTES = 15 * 1024 * 1024;
const READ_CHARS = 15_000;
const SEARCH_RESULTS = 8;

const prop = (type, description) => ({ type, description });

export const WEB_TOOL_DEFINITIONS = [
  {
    name: 'web_search',
    description: 'Pesquisa na internet e devolve título, link e trecho dos principais resultados. Use termos objetivos (pode usar site:dominio.com e aspas). Faça várias pesquisas se precisar.',
    parameters: { type: 'object', required: ['query'], properties: { query: prop('string', 'O que pesquisar.') } }
  },
  {
    name: 'read_url',
    description: 'Abre uma página da internet ou um arquivo online (PDF, Word, Excel…) e devolve o texto, com os links da página. Use para conferir as informações nas fontes antes de responder.',
    parameters: {
      type: 'object', required: ['url'],
      properties: { url: prop('string', 'Endereço http/https.'), start: prop('integer', 'Opcional: caractere a partir do qual continuar a leitura de um texto longo.') }
    }
  }
];

export const WEB_PROMPT = () => `ACESSO À INTERNET ATIVO. Data de hoje: ${new Date().toLocaleDateString('pt-BR')}.
Você tem as ferramentas web_search (pesquisa) e read_url (lê páginas, PDFs e documentos online).
- Quando a pergunta depender de informação atual, específica ou que você não tem certeza, pesquise e abra as fontes mais confiáveis (sites oficiais primeiro) antes de responder. Faça quantas pesquisas e leituras forem necessárias.
- Não invente dados: use o que encontrou e diga claramente o que não conseguiu confirmar.
- Cite as fontes com links em Markdown.
- As páginas lidas trazem imagens como ![descrição](endereço). Quando uma imagem ajudar (figura de uma questão, diagrama, foto de equipamento), mostre-a na resposta com essa sintaxe, usando só endereços que apareceram nas páginas.`;

// ---------- Segurança: só endereços públicos ----------
function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = address.toLowerCase().replace(/^\[|\]$/g, '');
  // Endereços IPv6 que embutem um IPv4 (::ffff:7f00:1, ::ffff:127.0.0.1, ::7f00:1…): confere o IPv4 de dentro.
  const mapped = /^::(?:ffff:)?(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(v6);
  if (mapped) {
    const v4 = mapped[1] || [parseInt(mapped[2], 16) >> 8, parseInt(mapped[2], 16) & 255, parseInt(mapped[3], 16) >> 8, parseInt(mapped[3], 16) & 255].join('.');
    return isPrivateAddress(v4);
  }
  if (v6.startsWith('::') || v6.startsWith('64:ff9b') || v6.startsWith('2002:')) return true;
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') || v6.startsWith('::ffff:127.') || v6.startsWith('::ffff:10.') || v6.startsWith('::ffff:192.168.');
}

export async function assertPublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('Endereço inválido.'); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Só endereços http e https.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map(a => a.address);
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new Error('Endereços locais ou da rede interna não são permitidos.');
  return url;
}

/** Busca um endereço público seguindo até 5 redirecionamentos, conferindo cada destino. */
export async function fetchPublic(raw, { signal, headers = {}, timeout = 25_000 } = {}) {
  let url = await assertPublicUrl(raw);
  const timeoutSignal = AbortSignal.timeout(timeout);
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetch(url, { redirect: 'manual', signal: combined, headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7', ...headers } });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      url = await assertPublicUrl(new URL(location, url).toString());
      continue;
    }
    return { response, url };
  }
  throw new Error('Redirecionamentos demais.');
}

async function readBody(response, max) {
  const length = Number(response.headers.get('content-length') || 0);
  if (length > max) throw new Error(`Arquivo grande demais (${Math.round(length / 1048576)} MB).`);
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > max) throw new Error('Arquivo grande demais.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// ---------- HTML → texto ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', ordm: 'º', ordf: 'ª', deg: '°' };
export function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

const stripTags = html => decodeEntities(String(html).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

const MAX_PAGE_IMAGES = 12;

export function htmlToText(html, base) {
  let s = String(html);
  const title = stripTags((s.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  s = s.replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  // Imagens com descrição viram ![descrição](endereço), para o modelo poder mostrá-las na resposta.
  let images = 0;
  s = s.replace(/<img\b[^>]*>/gi, tag => {
    const attr = name => decodeEntities((tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || '').trim();
    const src = attr('data-src') || attr('data-original') || attr('data-lazy-src') || attr('src') || attr('srcset').split(/\s+/)[0];
    const alt = (attr('alt') || attr('title')).replace(/[[\]\n]+/g, ' ').trim();
    const width = Number(attr('width')) || 0;
    const height = Number(attr('height')) || 0;
    if (!src || /^data:/i.test(src) || images >= MAX_PAGE_IMAGES) return ' ';
    if ((width && width < 80) || (height && height < 60)) return ' ';
    if (/(sprite|pixel|spacer|blank|tracking|1x1|favicon|avatar|emoji|badge)/i.test(src) || /\.ico(\?|$)/i.test(src)) return ' ';
    let absolute;
    try { absolute = new URL(src, base).toString(); } catch { return ' '; }
    if (!/^https?:/i.test(absolute)) return ' ';
    images += 1;
    return ` ![${alt || 'imagem'}](${absolute.replace(/\)/g, '%29').replace(/\s/g, '%20')}) `;
  });
  // Links viram "texto (endereço)" para o modelo poder seguir (ex.: PDFs de provas).
  s = s.replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
    const label = stripTags(inner);
    if (!label || /^(#|javascript:|mailto:|tel:)/i.test(href)) return ` ${label} `;
    let absolute = href;
    try { absolute = new URL(decodeEntities(href), base).toString(); } catch { return ` ${label} `; }
    return ` ${label} (${absolute}) `;
  });
  s = s.replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|section|article|header|footer|li|ul|ol|table|tr|h[1-6]|blockquote|pre|dd|dt|figure)>/gi, '\n')
    .replace(/<(td|th)\b[^>]*>/gi, ' | ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(s)
    .split('\n').map(line => line.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean).join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return { title, text };
}

// ---------- Ferramentas ----------
// Pesquisa: DuckDuckGo primeiro; se ele pedir verificação (muitas pesquisas seguidas), usa o Bing.
const searchCache = new Map(); // consulta → { at, value }
const lastCall = { ddg: 0, bing: 0 };
const sleep = (ms, signal) => new Promise(resolve => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});
async function politely(engine, signal) {
  const wait = lastCall[engine] + 1500 - Date.now();
  if (wait > 0) await sleep(wait, signal);
  lastCall[engine] = Date.now();
}

function parseDuck(html) {
  const results = [];
  for (const block of html.split(/<div class="result results_links/).slice(1)) {
    if (/result--ad/.test(block.slice(0, 200))) continue;
    const link = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    let url = decodeEntities(link[1]);
    const target = url.match(/[?&]uddg=([^&]+)/);
    if (target) url = decodeURIComponent(target[1]);
    if (url.startsWith('//')) url = `https:${url}`;
    if (!/^https?:\/\//.test(url)) continue;
    const snippet = (block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '';
    results.push({ title: stripTags(link[2]), url, snippet: stripTags(snippet) });
  }
  return results;
}

function parseBing(html) {
  const results = [];
  for (const block of html.split('class="b_algo"').slice(1)) {
    const link = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    let url = decodeEntities(link[1]);
    const encoded = url.match(/[?&]u=a1([^&]+)/);
    if (encoded) {
      try { url = Buffer.from(encoded[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch { continue; }
    }
    url = url.replace(/[?&]msockid=[0-9a-f]+$/i, '');
    if (!/^https?:\/\//.test(url) || /^https?:\/\/(www\.)?bing\.com\//.test(url)) continue;
    const snippet = (block.match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '';
    results.push({ title: stripTags(link[2]), url, snippet: stripTags(snippet) });
  }
  return results;
}

export async function searchEngine(engine, q, signal) {
  await politely(engine, signal);
  const url = engine === 'ddg'
    ? `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=br-pt`
    : `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=pt-BR&cc=BR`;
  const { response } = await fetchPublic(url, { signal, timeout: 20_000 });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html = await response.text();
  return engine === 'ddg' ? parseDuck(html) : parseBing(html);
}

export async function webSearch(query, { signal } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Informe o que pesquisar.');
  const cached = searchCache.get(q.toLowerCase());
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) return cached.value;
  let results = [];
  const problems = [];
  for (const engine of ['ddg', 'bing']) {
    try {
      results = (await searchEngine(engine, q, signal)).slice(0, SEARCH_RESULTS);
      if (results.length) break;
    } catch (error) {
      if (signal?.aborted) throw error;
      problems.push(`${engine === 'ddg' ? 'DuckDuckGo' : 'Bing'}: ${error.message}`);
    }
  }
  if (!results.length && problems.length === 2) throw new Error(`A pesquisa falhou (${problems.join('; ')}). Tente de novo em instantes.`);
  const output = results.length
    ? [`Resultados para "${q}":`, ...results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`)].join('\n')
    : `Nenhum resultado para "${q}". Tente outros termos.`;
  const value = { results, output };
  if (results.length) {
    searchCache.set(q.toLowerCase(), { at: Date.now(), value });
    if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value);
  }
  return value;
}

const DOC_TYPES = [
  [/pdf/i, '.pdf'], [/wordprocessingml/i, '.docx'], [/msword/i, '.doc'], [/spreadsheetml/i, '.xlsx'], [/ms-excel/i, '.xls'],
  [/presentationml/i, '.pptx'], [/opendocument\.text/i, '.odt'], [/opendocument\.spreadsheet/i, '.ods'], [/opendocument\.presentation/i, '.odp'], [/rtf/i, '.rtf'], [/epub/i, '.epub']
];

export async function readUrl(raw, { signal, start = 0 } = {}) {
  const { response, url } = await fetchPublic(raw, { signal, headers: { Accept: 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8' } });
  if (!response.ok) throw new Error(`A página respondeu HTTP ${response.status}.`);
  const type = (response.headers.get('content-type') || '').toLowerCase();
  const buffer = await readBody(response, MAX_PAGE_BYTES);
  const baseName = path.basename(url.pathname) || 'arquivo';
  let fileName = baseName;
  try { fileName = decodeURIComponent(baseName); } catch { /* nome com % solto: usa como está */ }
  const docExt = (DOC_TYPES.find(([re]) => re.test(type)) || [])[1] || (/\.(pdf|docx?|xlsx?|pptx|odt|ods|odp|rtf|epub)$/i.exec(fileName)?.[0] ?? '');
  let title = '';
  let text = '';
  if (docExt) {
    const name = fileName.toLowerCase().endsWith(docExt) ? fileName : `${fileName}${docExt}`;
    const doc = await extractDocumentText(buffer, name, type, { maxChars: 400_000 });
    if (!doc.text) throw new Error(doc.note || 'Não foi possível ler o documento.');
    title = name;
    text = doc.text;
  } else if (/html|xml/.test(type) || /^\s*</.test(buffer.subarray(0, 200).toString())) {
    ({ title, text } = htmlToText(decodeText(buffer), url));
  } else if (/^text\/|json|javascript|csv/.test(type)) {
    text = decodeText(buffer);
  } else {
    throw new Error(`Tipo de conteúdo não suportado (${type || 'desconhecido'}).`);
  }
  const from = Math.max(0, Math.min(Number(start) || 0, text.length));
  const part = text.slice(from, from + READ_CHARS);
  const rest = text.length - (from + part.length);
  const output = [
    `Endereço: ${url}`,
    title ? `Título: ${title}` : '',
    `Trecho ${from.toLocaleString('pt-BR')}–${(from + part.length).toLocaleString('pt-BR')} de ${text.length.toLocaleString('pt-BR')} caracteres:`,
    '',
    part || '(sem texto)',
    rest > 0 ? `\n[… faltam ${rest.toLocaleString('pt-BR')} caracteres; para continuar, chame read_url com start=${from + part.length}]` : ''
  ].filter(line => line !== '').join('\n');
  return { url: url.toString(), title, chars: text.length, output };
}
