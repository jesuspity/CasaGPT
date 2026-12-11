// Planilhas dos artefatos: lê CSV (ou tabela Markdown), calcula fórmulas e grava de volta em CSV.
// Fórmulas começam com "=" e aceitam + - * / ^, parênteses, referências (A1) e intervalos (A1:B3)
// com SOMA/SUM, MEDIA/AVERAGE, MIN, MAX, CONT/COUNT, ARRED/ROUND, ABS, SE/IF.

export function parseSheet(text) {
  const source = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!source) return [['']];
  const lines = source.split('\n');
  // Tabela Markdown.
  if (lines.every(l => !l.trim() || /^\s*\|/.test(l))) {
    return lines.filter(l => l.trim() && !/^\s*\|?\s*:?-{2,}/.test(l))
      .map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
  }
  const first = lines[0];
  const count = ch => (first.match(new RegExp(`\\${ch}`, 'g')) || []).length;
  const sep = count('\t') > 0 ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell.trim());
  rows.push(row);
  const width = Math.max(...rows.map(r => r.length));
  return rows.map(r => [...r, ...Array(width - r.length).fill('')]);
}

export function toCsv(rows) {
  return rows.map(r => r.map(c => {
    const v = String(c ?? '');
    return /[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(',')).join('\n');
}

export const colName = i => { let s = ''; let n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const colIndex = letters => [...letters.toUpperCase()].reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Converte "1.234,56", "12%", "R$ 10" etc. em número; devolve null se não for número. */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value ?? '').trim();
  if (!s) return null;
  const pct = s.endsWith('%');
  s = s.replace(/^(R\$|US\$|\$|€)\s*/i, '').replace(/%$/, '').trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^-?\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return pct ? n / 100 : n;
}

const FUNCS = {
  SOMA: a => a.flat().reduce((s, v) => s + (num(v) ?? 0), 0),
  MEDIA: a => { const v = a.flat().map(num).filter(x => x !== null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0; },
  MIN: a => Math.min(...a.flat().map(num).filter(x => x !== null)),
  MAX: a => Math.max(...a.flat().map(num).filter(x => x !== null)),
  CONT: a => a.flat().map(num).filter(x => x !== null).length,
  ARRED: a => { const f = 10 ** (num(a[1]) || 0); return Math.round((num(a[0]) || 0) * f) / f; },
  ABS: a => Math.abs(num(a[0]) || 0),
  SE: a => (num(a[0]) ? a[1] : a[2] ?? 0)
};
const ALIASES = { SUM: 'SOMA', AVERAGE: 'MEDIA', MÉDIA: 'MEDIA', COUNT: 'CONT', 'CONT.NÚM': 'CONT', 'CONT.NUM': 'CONT', ROUND: 'ARRED', IF: 'SE' };
export const EXCEL_NAMES = { SOMA: 'SUM', MEDIA: 'AVERAGE', MIN: 'MIN', MAX: 'MAX', CONT: 'COUNT', ARRED: 'ROUND', ABS: 'ABS', SE: 'IF' };
const num = v => (Array.isArray(v) ? null : typeof v === 'number' ? v : toNumber(v));

function tokenize(src) {
  const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-zÀ-ú.]+[A-Za-zÀ-ú0-9.]*)|([A-Z]+\d+:[A-Z]+\d+)|(<=|>=|<>|[-+*/^(),;:<>=&]))/gy;
  const out = [];
  let m;
  let pos = 0;
  while (pos < src.length) {
    re.lastIndex = pos;
    m = re.exec(src);
    if (!m) throw new Error('fórmula inválida');
    pos = re.lastIndex;
    if (m[1]) out.push({ t: 'n', v: Number(m[1].replace(',', '.')) });
    else if (m[2]) out.push({ t: 'id', v: m[2].toUpperCase() });
    else if (m[4]) out.push({ t: 'op', v: m[4] });
    if (!src.slice(pos).trim()) break;
  }
  return out;
}

/** Calcula todas as células. Devolve uma matriz com valores (número, texto ou "#ERRO"). */
export function evaluateSheet(rows) {
  const cache = new Map();
  const visiting = new Set();
  const cellValue = (r, c) => {
    const key = `${r},${c}`;
    if (cache.has(key)) return cache.get(key);
    const raw = rows[r]?.[c] ?? '';
    let value;
    if (typeof raw === 'string' && raw.startsWith('=')) {
      if (visiting.has(key)) return '#CICLO';
      visiting.add(key);
      try { value = evalFormula(raw.slice(1)); } catch { value = '#ERRO'; }
      visiting.delete(key);
    } else value = toNumber(raw) ?? raw;
    cache.set(key, value);
    return value;
  };
  const ref = name => { const m = /^([A-Z]+)(\d+)$/.exec(name); return m ? [Number(m[2]) - 1, colIndex(m[1])] : null; };
  function evalFormula(src) {
    const tokens = tokenize(src);
    let i = 0;
    const peek = () => tokens[i];
    const take = v => { if (tokens[i]?.v === v) { i += 1; return true; } return false; };
    function primary() {
      const tok = tokens[i++];
      if (!tok) throw new Error('fim');
      if (tok.t === 'n') return tok.v;
      if (tok.t === 'op' && tok.v === '(') { const v = compare(); take(')'); return v; }
      if (tok.t === 'op' && tok.v === '-') return -(num(primary()) ?? 0);
      if (tok.t === 'op' && tok.v === '+') return num(primary()) ?? 0;
      if (tok.t === 'id') {
        const name = ALIASES[tok.v] || tok.v;
        if (FUNCS[name] && peek()?.v === '(') {
          i += 1;
          const args = [];
          if (!take(')')) { do args.push(arg()); while (take(',') || take(';')); take(')'); }
          return FUNCS[name](args);
        }
        const a = ref(tok.v);
        if (a) {
          if (peek()?.v === ':') { i += 1; const b = ref(tokens[i++]?.v || ''); if (!b) throw new Error('intervalo'); return range(a, b); }
          return cellValue(a[0], a[1]);
        }
      }
      throw new Error('token');
    }
    function arg() { return compare(); }
    function range(a, b) {
      const out = [];
      for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r += 1) for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c += 1) out.push(cellValue(r, c));
      return out;
    }
    function power() { let v = primary(); while (take('^')) v = (num(v) ?? 0) ** (num(primary()) ?? 0); return v; }
    function term() {
      let v = power();
      for (;;) {
        if (take('*')) v = (num(v) ?? 0) * (num(power()) ?? 0);
        else if (take('/')) { const d = num(power()) ?? 0; if (d === 0) return '#DIV/0'; v = (num(v) ?? 0) / d; }
        else return v;
      }
    }
    function sum() {
      let v = term();
      for (;;) {
        if (take('+')) v = (num(v) ?? 0) + (num(term()) ?? 0);
        else if (take('-')) v = (num(v) ?? 0) - (num(term()) ?? 0);
        else if (take('&')) v = `${v}${term()}`;
        else return v;
      }
    }
    function compare() {
      const v = sum();
      const op = peek()?.v;
      if (['<', '>', '<=', '>=', '=', '<>'].includes(op)) {
        i += 1;
        const w = sum();
        const a = num(v) ?? v; const b = num(w) ?? w;
        return { '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b, '=': a === b, '<>': a !== b }[op] ? 1 : 0;
      }
      return v;
    }
    const value = compare();
    if (i < tokens.length) throw new Error('sobrou');
    if (Array.isArray(value)) throw new Error('intervalo solto');
    return typeof value === 'number' ? Math.round(value * 1e10) / 1e10 : value;
  }
  return rows.map((row, r) => row.map((_, c) => cellValue(r, c)));
}

export function formatValue(value) {
  if (typeof value === 'number') return value.toLocaleString('pt-BR', { maximumFractionDigits: 6 });
  return String(value ?? '');
}

/** Converte a fórmula para o Excel (nomes em inglês e vírgula como separador). */
export function excelFormula(raw) {
  return String(raw).slice(1).replace(/([A-Za-zÀ-ú.]+)\s*\(/g, (m, name) => {
    const upper = name.toUpperCase();
    const key = ALIASES[upper] || upper;
    return `${EXCEL_NAMES[key] || upper}(`;
  }).replace(/;/g, ',');
}
