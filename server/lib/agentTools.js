// Ferramentas do modo Agente: manipular arquivos da pasta de trabalho da conversa,
// executar comandos no sandbox, criar documentos Office/LibreOffice e baixar arquivos.
import fs from 'node:fs';
import path from 'node:path';
import { resolvePath, relativePath, listTree } from './workspace.js';
import { runSandboxed, sandboxAvailable } from './sandbox.js';
import { extractDocumentText, decodeText } from './attachments.js';
import { WEB_TOOL_DEFINITIONS, assertPublicUrl, webSearch, readUrl } from './web.js';

const MAX_READ_CHARS = 100_000;
const MAX_WRITE_BYTES = 5 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const DOC_EXT = /\.(pdf|docx?|dotx?|xlsx|xlsm|xlsb|xls|ods|pptx|ppsx|odt|ott|odp|odg|rtf|epub|zip|png|jpe?g|gif|webp|bmp|tiff?)$/i;

const prop = (type, description, extra = {}) => ({ type, description, ...extra });

export const TOOL_DEFINITIONS = [
  {
    name: 'list_files',
    description: 'Lista arquivos e pastas da pasta de trabalho (recursivo). Pastas pesadas como node_modules e .venv não são abertas.',
    parameters: { type: 'object', properties: { path: prop('string', 'Pasta relativa (padrão: raiz).'), depth: prop('integer', 'Profundidade máxima (padrão 4).') } }
  },
  {
    name: 'read_file',
    description: 'Lê um arquivo da pasta de trabalho. Arquivos de texto/código voltam com números de linha. PDF (inclusive digitalizado, por OCR), Word, Excel, PowerPoint, LibreOffice, RTF, EPUB, imagens e .zip voltam como texto extraído.',
    parameters: { type: 'object', required: ['path'], properties: { path: prop('string', 'Caminho relativo do arquivo.'), start_line: prop('integer', 'Primeira linha (opcional).'), end_line: prop('integer', 'Última linha (opcional).') } }
  },
  {
    name: 'write_file',
    description: 'Cria ou substitui um arquivo de texto (código, Markdown, CSV, HTML, JSON…) com o conteúdo completo. Cria as pastas necessárias.',
    parameters: { type: 'object', required: ['path', 'content'], properties: { path: prop('string', 'Caminho relativo do arquivo.'), content: prop('string', 'Conteúdo completo do arquivo.') } }
  },
  {
    name: 'edit_file',
    description: 'Edita um arquivo de texto trocando um trecho exato por outro. old_text precisa aparecer exatamente uma vez (ou use replace_all).',
    parameters: { type: 'object', required: ['path', 'old_text', 'new_text'], properties: { path: prop('string', 'Caminho relativo.'), old_text: prop('string', 'Trecho atual, exatamente como está no arquivo.'), new_text: prop('string', 'Novo trecho.'), replace_all: prop('boolean', 'Trocar todas as ocorrências.') } }
  },
  {
    name: 'delete_path',
    description: 'Apaga um arquivo ou uma pasta (com o conteúdo) da pasta de trabalho.',
    parameters: { type: 'object', required: ['path'], properties: { path: prop('string', 'Caminho relativo.') } }
  },
  {
    name: 'move_path',
    description: 'Move ou renomeia um arquivo ou pasta dentro da pasta de trabalho.',
    parameters: { type: 'object', required: ['from', 'to'], properties: { from: prop('string', 'Origem.'), to: prop('string', 'Destino.') } }
  },
  {
    name: 'make_dir',
    description: 'Cria uma pasta (e as intermediárias).',
    parameters: { type: 'object', required: ['path'], properties: { path: prop('string', 'Caminho relativo.') } }
  },
  {
    name: 'search_files',
    description: 'Procura um texto (ou expressão regular) no conteúdo dos arquivos de texto da pasta de trabalho.',
    parameters: { type: 'object', required: ['query'], properties: { query: prop('string', 'Texto ou regex.'), path: prop('string', 'Pasta onde procurar (padrão: raiz).'), regex: prop('boolean', 'Tratar query como expressão regular.') } }
  },
  {
    name: 'run_command',
    description: 'Executa um comando de terminal (zsh) na pasta de trabalho, dentro de um sandbox: só escreve nessa pasta, não lê outras pastas do computador e não acessa serviços locais. Disponíveis: python3, node, npm, npx, git, deno, curl e utilitários do macOS. Para pacotes Python use um ambiente: python3 -m venv .venv && .venv/bin/pip install pacote. Não use comandos interativos.',
    parameters: { type: 'object', required: ['command'], properties: { command: prop('string', 'Comando a executar.'), timeout_seconds: prop('integer', 'Tempo máximo (padrão 120, máximo 900).') } }
  },
  {
    name: 'create_document',
    description: 'Cria um documento a partir de Markdown: Word (.docx), LibreOffice Writer (.odt), PDF, Excel (.xlsx, tabelas viram planilhas), LibreOffice Calc (.ods), PowerPoint (.pptx, cada título vira um slide) ou LibreOffice Impress (.odp).',
    parameters: { type: 'object', required: ['path', 'markdown'], properties: { path: prop('string', 'Caminho do arquivo com a extensão do formato (ex.: relatorio.docx).'), markdown: prop('string', 'Conteúdo em Markdown (títulos, listas, tabelas, negrito…).') } }
  },
  {
    name: 'download_url',
    description: 'Baixa um arquivo da internet (http/https) para a pasta de trabalho.',
    parameters: { type: 'object', required: ['url', 'path'], properties: { url: prop('string', 'Endereço do arquivo.'), path: prop('string', 'Onde salvar (caminho relativo).') } }
  }
];

/**
 * Formato de ferramentas da API OpenAI (chat/completions).
 * files: ferramentas da pasta de trabalho (modo Agente); web: pesquisa e leitura de páginas.
 */
export const openAITools = ({ files = true, web = false } = {}) => [...(files ? TOOL_DEFINITIONS : []), ...(web ? WEB_TOOL_DEFINITIONS : [])]
  .map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));

const size = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/**
 * Executa uma ferramenta. ctx = { root, network, allowCommands, signal, onOutput }.
 * Devolve { output (texto para o modelo), summary (texto curto para a tela), changed (arquivos alterados) }.
 */
export async function runTool(name, args = {}, ctx) {
  const { root } = ctx;
  const rel = p => relativePath(root, resolvePath(root, p));
  switch (name) {
    case 'web_search': {
      if (ctx.network === false) throw new Error('O acesso à internet está desativado.');
      const { results, output } = await webSearch(args.query, { signal: ctx.signal });
      return { output, summary: `Pesquisou “${String(args.query).slice(0, 80)}” (${results.length} resultados)` };
    }
    case 'read_url': {
      if (ctx.network === false) throw new Error('O acesso à internet está desativado.');
      const res = await readUrl(args.url, { signal: ctx.signal, start: args.start });
      let where = res.url;
      try { const u = new URL(res.url); where = `${u.hostname}${u.pathname.length > 1 ? u.pathname : ''}`; } catch { /* mantém */ }
      return { output: res.output, summary: `Leu ${where.slice(0, 90)} (${res.chars.toLocaleString('pt-BR')} caracteres)` };
    }
    case 'list_files': {
      const { files, skipped, truncated } = listTree(root, args.path || '.', { depth: Math.min(Number(args.depth) || 4, 10), limit: 800 });
      if (!files.length) return { output: '(pasta vazia)', summary: `Listou ${args.path || 'a pasta'} (vazia)` };
      const lines = files.map(f => (f.type === 'dir' ? `${f.path}/` : f.type === 'link' ? `${f.path} (link)` : `${f.path}  (${size(f.size)})`));
      if (skipped.length) lines.push(`(conteúdo não listado: ${skipped.join(', ')})`);
      if (truncated) lines.push('(lista truncada)');
      return { output: lines.join('\n'), summary: `Listou ${args.path && args.path !== '.' ? args.path : 'a pasta de trabalho'} (${files.filter(f => f.type === 'file').length} arquivos)` };
    }
    case 'read_file': {
      const file = resolvePath(root, args.path);
      if (!fs.existsSync(file)) throw new Error(`Arquivo não encontrado: ${args.path}`);
      if (fs.statSync(file).isDirectory()) throw new Error(`${args.path} é uma pasta; use list_files.`);
      const buffer = fs.readFileSync(file);
      if (DOC_EXT.test(file)) {
        const { text, note, ocr } = await extractDocumentText(buffer, path.basename(file), '', { maxChars: MAX_READ_CHARS });
        return { output: text ? `${ocr ? '[texto obtido por OCR]\n' : ''}${text}` : `(sem texto: ${note || 'formato sem texto'})`, summary: `Leu ${rel(args.path)}${ocr ? ' (OCR)' : ''}` };
      }
      if (buffer.includes(0)) return { output: `(arquivo binário, ${size(buffer.length)}; não é texto)`, summary: `Leu ${rel(args.path)} (binário)` };
      const lines = decodeText(buffer).split('\n');
      const start = Math.max(1, Number(args.start_line) || 1);
      const end = Math.min(lines.length, Number(args.end_line) || lines.length);
      let out = lines.slice(start - 1, end).map((l, i) => `${String(start + i).padStart(5)}│${l}`).join('\n');
      if (out.length > MAX_READ_CHARS) out = `${out.slice(0, MAX_READ_CHARS)}\n[… truncado; leia por partes com start_line/end_line]`;
      return { output: `${rel(args.path)} — linhas ${start}-${end} de ${lines.length}\n${out}`, summary: `Leu ${rel(args.path)}` };
    }
    case 'write_file': {
      const file = resolvePath(root, args.path);
      const content = String(args.content ?? '');
      if (Buffer.byteLength(content) > MAX_WRITE_BYTES) throw new Error('Conteúdo maior que 5 MB.');
      const existed = fs.existsSync(file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      if (/\.(sh|command|py)$/.test(file) && content.startsWith('#!')) fs.chmodSync(file, 0o755);
      const lines = content.split('\n').length;
      return { output: `${existed ? 'Arquivo substituído' : 'Arquivo criado'}: ${rel(args.path)} (${lines} linhas, ${size(Buffer.byteLength(content))})`, summary: `${existed ? 'Atualizou' : 'Criou'} ${rel(args.path)} (${lines} linhas)`, changed: [rel(args.path)] };
    }
    case 'edit_file': {
      const file = resolvePath(root, args.path);
      if (!fs.existsSync(file)) throw new Error(`Arquivo não encontrado: ${args.path}`);
      const text = fs.readFileSync(file, 'utf8');
      const oldText = String(args.old_text ?? '');
      if (!oldText) throw new Error('old_text vazio.');
      const count = text.split(oldText).length - 1;
      if (!count) throw new Error('old_text não foi encontrado exatamente no arquivo. Leia o arquivo e copie o trecho exato.');
      if (count > 1 && !args.replace_all) throw new Error(`old_text aparece ${count} vezes; inclua mais contexto ou use replace_all.`);
      const next = args.replace_all ? text.split(oldText).join(String(args.new_text ?? '')) : text.replace(oldText, () => String(args.new_text ?? ''));
      fs.writeFileSync(file, next);
      return { output: `Editado: ${rel(args.path)} (${args.replace_all ? count : 1} troca(s))`, summary: `Editou ${rel(args.path)}`, changed: [rel(args.path)] };
    }
    case 'delete_path': {
      const target = resolvePath(root, args.path);
      if (target === root) throw new Error('Não é possível apagar a pasta de trabalho inteira.');
      if (!fs.existsSync(target) && !fs.lstatSync(target, { throwIfNoEntry: false })) throw new Error(`Não encontrado: ${args.path}`);
      fs.rmSync(target, { recursive: true, force: true });
      return { output: `Apagado: ${rel(args.path)}`, summary: `Apagou ${rel(args.path)}`, changed: [rel(args.path)] };
    }
    case 'move_path': {
      const from = resolvePath(root, args.from);
      const to = resolvePath(root, args.to);
      if (!fs.existsSync(from)) throw new Error(`Não encontrado: ${args.from}`);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      return { output: `Movido: ${rel(args.from)} → ${rel(args.to)}`, summary: `Moveu ${rel(args.from)} → ${rel(args.to)}`, changed: [rel(args.from), rel(args.to)] };
    }
    case 'make_dir': {
      fs.mkdirSync(resolvePath(root, args.path), { recursive: true });
      return { output: `Pasta criada: ${rel(args.path)}`, summary: `Criou a pasta ${rel(args.path)}`, changed: [rel(args.path)] };
    }
    case 'search_files': {
      const { files } = listTree(root, args.path || '.', { depth: 12, limit: 5000 });
      let matcher;
      try { matcher = args.regex ? new RegExp(String(args.query), 'i') : null; } catch { throw new Error('Expressão regular inválida.'); }
      const needle = String(args.query || '').toLowerCase();
      const hits = [];
      for (const f of files) {
        if (f.type !== 'file' || f.size > 2_000_000 || DOC_EXT.test(f.path)) continue;
        const buffer = fs.readFileSync(path.join(root, f.path));
        if (buffer.includes(0)) continue;
        decodeText(buffer).split('\n').forEach((line, i) => {
          if (hits.length < 200 && (matcher ? matcher.test(line) : line.toLowerCase().includes(needle))) hits.push(`${f.path}:${i + 1}: ${line.trim().slice(0, 200)}`);
        });
        if (hits.length >= 200) break;
      }
      return { output: hits.length ? hits.join('\n') : 'Nada encontrado.', summary: `Procurou “${String(args.query).slice(0, 40)}” (${hits.length} resultado(s))` };
    }
    case 'run_command': {
      if (!ctx.allowCommands) throw new Error('A execução de comandos está desativada nas configurações do Casa GPT.');
      if (!sandboxAvailable()) throw new Error('A execução de comandos só está disponível no macOS (sandbox de segurança).');
      const command = String(args.command || '').trim();
      if (!command) throw new Error('Comando vazio.');
      const r = await runSandboxed(root, command, { timeout: args.timeout_seconds, network: ctx.network, signal: ctx.signal, onOutput: ctx.onOutput });
      const parts = [`$ ${command}`, `código de saída: ${r.code}${r.timedOut ? ' (tempo esgotado)' : ''} · ${(r.ms / 1000).toFixed(1)} s`];
      const tail = (text, max) => (text.length > max ? `[… início omitido (${text.length - max} caracteres) …]\n${text.slice(-max)}` : text);
      if (r.stdout.trim()) parts.push(`--- saída ---\n${tail(r.stdout.trimEnd(), 12_000)}`);
      if (r.stderr.trim()) parts.push(`--- erros ---\n${tail(r.stderr.trimEnd(), 6_000)}`);
      if (/operation not permitted/i.test(r.stderr)) parts.push('(Observação: o sandbox bloqueia acesso fora da pasta de trabalho e a serviços locais.)');
      return { output: parts.join('\n'), summary: `Executou: ${command.length > 80 ? `${command.slice(0, 77)}…` : command}`, exitCode: r.code, command, stdout: r.stdout.slice(-4000), stderr: r.stderr.slice(-4000), changed: ['*'] };
    }
    case 'create_document': {
      const file = resolvePath(root, args.path);
      const format = path.extname(file).slice(1).toLowerCase();
      if (!['docx', 'odt', 'pdf', 'xlsx', 'ods', 'pptx', 'odp', 'md', 'html'].includes(format)) throw new Error('Use a extensão .docx, .odt, .pdf, .xlsx, .ods, .pptx ou .odp.');
      const markdown = String(args.markdown || '');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (format === 'md') fs.writeFileSync(file, markdown);
      else {
        const { OfficeParser } = await import('officeparser');
        const ast = await OfficeParser.parseOffice(Buffer.from(markdown || ' ', 'utf8'), { fileType: 'md' });
        const { value } = await ast.to(format, format === 'pdf' ? { pdfConfig: { engine: 'native' } } : undefined);
        fs.writeFileSync(file, Buffer.from(value));
      }
      return { output: `Documento criado: ${rel(args.path)} (${size(fs.statSync(file).size)})`, summary: `Criou o documento ${rel(args.path)}`, changed: [rel(args.path)] };
    }
    case 'download_url': {
      if (!ctx.network) throw new Error('O acesso à internet do agente está desativado nas configurações.');
      const file = resolvePath(root, args.path);
      let url = await assertPublicUrl(args.url);
      let response;
      for (let hop = 0; hop < 5; hop += 1) {
        response = await fetch(url, { redirect: 'manual', signal: ctx.signal, headers: { 'User-Agent': 'CasaGPT-Agent' } });
        if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
          url = await assertPublicUrl(new URL(response.headers.get('location'), url).toString());
          continue;
        }
        break;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status} ao baixar.`);
      const length = Number(response.headers.get('content-length') || 0);
      if (length > MAX_DOWNLOAD_BYTES) throw new Error('Arquivo maior que 200 MB.');
      const chunks = [];
      let total = 0;
      for await (const chunk of response.body) {
        total += chunk.length;
        if (total > MAX_DOWNLOAD_BYTES) throw new Error('Arquivo maior que 200 MB.');
        chunks.push(chunk);
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.concat(chunks));
      return { output: `Baixado: ${url} → ${rel(args.path)} (${size(total)})`, summary: `Baixou ${rel(args.path)} (${size(total)})`, changed: [rel(args.path)] };
    }
    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

export const AGENT_PROMPT = `MODO AGENTE ATIVO. Você trabalha numa pasta de trabalho exclusiva desta conversa e tem ferramentas para listar, ler, criar, editar, mover e apagar arquivos, procurar texto, executar comandos no terminal (sandbox), criar documentos Word/Excel/PowerPoint/PDF/LibreOffice e baixar arquivos da internet. No terminal, links simbólicos e hard links são bloqueados: use "npm install --no-bin-links" e "python3 -m venv --copies".
Como trabalhar:
- Use as ferramentas para realmente fazer a tarefa; não apenas descreva o que faria. Antes de alterar um arquivo existente, leia-o.
- Arquivos que o usuário anexar já estão na pasta de trabalho (veja com list_files).
- Para programas: crie todos os arquivos com write_file, instale dependências e rode/teste com run_command, corrija erros e só termine quando funcionar. Prefira caminhos relativos.
- Para Python com pacotes externos: python3 -m venv .venv && .venv/bin/pip install -q … e rode com .venv/bin/python. Use opções silenciosas (pip -q, npm --silent / --no-fund --no-audit) para não gastar contexto com saídas longas.
- Para documentos e planilhas: use create_document (ou bibliotecas Python/Node quando precisar de formatação avançada).
- Comandos não podem ser interativos (use flags como -y) e cada execução tem tempo limite.
- Ao terminar, responda em português com um resumo curto do que foi feito, os arquivos criados/alterados e como usar. O usuário pode baixar os arquivos pelo painel "Arquivos" (ou tudo em .zip).`;
