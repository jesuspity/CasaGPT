// Converte o bloco ```grafico (JSON) das respostas numa configuração do Chart.js.
// Aceita o formato do Casa GPT (em português ou inglês) e o formato do próprio Chart.js.

const TYPES = {
  linha: 'line', linhas: 'line', line: 'line', lines: 'line',
  barra: 'bar', barras: 'bar', bar: 'bar', bars: 'bar', coluna: 'bar', colunas: 'bar', column: 'bar',
  'barra-horizontal': 'hbar', 'barras-horizontais': 'hbar', horizontal: 'hbar', hbar: 'hbar', horizontalbar: 'hbar',
  area: 'area', 'área': 'area',
  pizza: 'pie', pie: 'pie', setores: 'pie', torta: 'pie',
  rosca: 'doughnut', donut: 'doughnut', doughnut: 'doughnut',
  dispersao: 'scatter', 'dispersão': 'scatter', scatter: 'scatter', pontos: 'scatter',
  radar: 'radar', polar: 'polarArea', polararea: 'polarArea',
  funcao: 'function', 'função': 'function', funcoes: 'function', 'funções': 'function', function: 'function', functions: 'function', plot: 'function'
};

export const PALETTE = ['#8f78ee', '#22a06b', '#e5a00d', '#e5484d', '#0ea5c6', '#d6409f', '#7cb518', '#3b82f6', '#f97316', '#64748b'];

const first = (...values) => values.find(v => v !== undefined && v !== null && v !== '');
const text = value => (value === undefined || value === null ? '' : String(value));
const num = value => (typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value.replace(',', '.')) : NaN);

function axisLabel(spec, axis) {
  const raw = spec[axis];
  return text(first(
    spec[`eixo${axis.toUpperCase()}`], spec[`eixo_${axis}`], spec[`${axis}Label`], spec[`${axis}_label`], spec[`rotulo${axis.toUpperCase()}`],
    raw && typeof raw === 'object' && !Array.isArray(raw) ? first(raw.rotulo, raw.label, raw.titulo, raw.title) : undefined,
    typeof raw === 'string' ? raw : undefined
  ));
}

function range(spec, axis) {
  const raw = spec[axis];
  const candidate = first(
    axis === 'x' ? first(spec.intervalo, spec.dominio, spec['domínio'], spec.domain, spec.range) : first(spec.intervaloY, spec.intervalo_y, spec.yRange, spec.imagem),
    raw && typeof raw === 'object' && !Array.isArray(raw) ? first(raw.intervalo, raw.range, raw.dominio) : undefined,
    Array.isArray(raw) && raw.length === 2 ? raw : undefined
  );
  const min = num(first(Array.isArray(candidate) ? candidate[0] : undefined, spec[`${axis}min`], spec[`${axis}Min`], raw?.min));
  const max = num(first(Array.isArray(candidate) ? candidate[1] : undefined, spec[`${axis}max`], spec[`${axis}Max`], raw?.max));
  return Number.isFinite(min) && Number.isFinite(max) && max > min ? [min, max] : null;
}

function normalizeSeries(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.entries(raw).map(([nome, dados]) => ({ nome, dados })) : [];
  return list.slice(0, 20).map((s, i) => {
    if (Array.isArray(s)) return { name: `Série ${i + 1}`, data: s };
    return {
      name: text(first(s.nome, s.name, s.label, s.rotulo, s.titulo, `Série ${i + 1}`)),
      data: first(s.dados, s.data, s.valores, s.values, s.pontos, s.points) || [],
      type: TYPES[text(first(s.tipo, s.type)).toLowerCase()] || null,
      color: first(s.cor, s.color)
    };
  });
}

function normalizePoints(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 50).map(p => {
    if (Array.isArray(p)) return { x: num(p[0]), y: num(p[1]), name: text(p[2]) };
    return { x: num(first(p.x, p.X)), y: num(first(p.y, p.Y)), name: text(first(p.nome, p.name, p.label, p.rotulo)) };
  }).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** Lê o JSON (tolerando vírgulas sobrando e comentários) e devolve a especificação normalizada. */
export function parseChartSpec(code) {
  let source = code.trim();
  let spec;
  try {
    spec = JSON.parse(source);
  } catch {
    source = source.replace(/\/\/[^\n"]*$/gm, '').replace(/,\s*([}\]])/g, '$1');
    spec = JSON.parse(source);
  }
  if (Array.isArray(spec)) spec = { series: [{ dados: spec }] };
  if (!spec || typeof spec !== 'object') throw new Error('O bloco do gráfico precisa ser um objeto JSON.');

  // Formato do Chart.js: { type, data: { labels, datasets }, options }.
  if (spec.data && !Array.isArray(spec.data) && Array.isArray(spec.data.datasets)) {
    const o = spec.options || {};
    const type = TYPES[text(spec.type).toLowerCase()] || 'line';
    return finish({
      type: o.indexAxis === 'y' && type === 'bar' ? 'hbar' : type,
      title: text(first(o.plugins?.title?.text, spec.titulo, spec.title)),
      xLabel: text(o.scales?.x?.title?.text),
      yLabel: text(o.scales?.y?.title?.text),
      labels: spec.data.labels || [],
      series: spec.data.datasets.slice(0, 20).map((d, i) => ({ name: text(first(d.label, `Série ${i + 1}`)), data: d.data || [], type: TYPES[text(d.type).toLowerCase()] || null, color: Array.isArray(d.backgroundColor) ? null : first(d.borderColor, d.backgroundColor) })),
      functions: [], points: [], xRange: null, yRange: null, stacked: Boolean(o.scales?.x?.stacked || o.scales?.y?.stacked)
    });
  }

  const functions = [].concat(first(spec.funcoes, spec['funções'], spec.functions, spec.funcao, spec['função'], spec.function, spec.expressoes, spec.expressions) || [])
    .slice(0, 10)
    .map((f, i) => (typeof f === 'string' ? { expr: f, name: f } : { expr: text(first(f.expr, f.expressao, f['expressão'], f.expression, f.f, f.fn, f.formula, f['fórmula'])), name: text(first(f.nome, f.name, f.label, f.rotulo, f.expr, f.expressao, `f${i + 1}`)), color: first(f.cor, f.color) }))
    .filter(f => f.expr);
  const rawType = text(first(spec.tipo, spec.type)).toLowerCase();
  const type = TYPES[rawType] || (functions.length ? 'function' : 'line');
  let series = normalizeSeries(first(spec.series, spec.datasets, spec['séries'], spec.conjuntos));
  if (!series.length) {
    const data = first(spec.dados, spec.data, spec.valores, spec.values);
    if (Array.isArray(data)) series = [{ name: text(first(spec.nome, spec.titulo, spec.title, 'Valores')), data }];
    else if (data && typeof data === 'object') {
      series = [{ name: text(first(spec.nome, 'Valores')), data: Object.values(data) }];
      spec.rotulos ||= Object.keys(data);
    }
  }
  return finish({
    type,
    title: text(first(spec.titulo, spec['título'], spec.title)),
    xLabel: axisLabel(spec, 'x'),
    yLabel: axisLabel(spec, 'y'),
    labels: first(spec.rotulos, spec['rótulos'], spec.labels, spec.categorias, spec.categories, spec.legendas) || [],
    series,
    functions,
    points: normalizePoints(first(spec.pontos, spec.points, spec.destaques, spec.marcadores)),
    xRange: range(spec, 'x'),
    yRange: range(spec, 'y'),
    stacked: Boolean(first(spec.empilhado, spec.stacked))
  });
}

function finish(spec) {
  spec.labels = (Array.isArray(spec.labels) ? spec.labels : []).slice(0, 2000).map(text);
  spec.series = spec.series.map(s => ({ ...s, data: (Array.isArray(s.data) ? s.data : []).slice(0, 5000) })).filter(s => s.data.length);
  if (!spec.series.length && !spec.functions.length && !spec.points.length) throw new Error('O gráfico não tem dados nem funções.');
  return spec;
}

// ---------- Funções matemáticas (mathjs restrito) ----------

let mathPromise = null;
function loadMath() {
  mathPromise ||= import('mathjs').then(({ create, all }) => {
    const math = create(all);
    const compile = math.compile;
    const off = () => { throw new Error('Função desativada nos gráficos.'); };
    // Recomendação de segurança do mathjs para expressões que não são de confiança.
    math.import({ import: off, createUnit: off, reviver: off, evaluate: off, parse: off, simplify: off, derivative: off, resolve: off }, { override: true });
    return { compile };
  });
  return mathPromise;
}

/** "y = 2x² − 3" → "2x^2 - 3", sen → sin, ln → log (natural), π → pi… */
export function normalizeExpression(expr) {
  return String(expr)
    .replace(/^\s*(?:[a-zA-Z]\w*\s*\(\s*x\s*\)|y)\s*=\s*/, '')
    .replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/')
    .replace(/²/g, '^2').replace(/³/g, '^3')
    .replace(/π/g, 'pi').replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([\w.]+)/g, 'sqrt($1)')
    .replace(/\*\*/g, '^')
    .replace(/(?<![A-Za-z_])sen\s*\(/g, 'sin(').replace(/(?<![A-Za-z_])tg\s*\(/g, 'tan(').replace(/(?<![A-Za-z_])cotg\s*\(/g, 'cot(').replace(/(?<![A-Za-z_])cossec\s*\(/g, 'csc(')
    .replace(/(?<![A-Za-z_])arcsen\s*\(/g, 'asin(').replace(/(?<![A-Za-z_])arctg\s*\(/g, 'atan(')
    .replace(/(?<![A-Za-z_])ln\s*\(/g, 'log(')
    .replace(/\bMath\./g, '');
}

/** Arredonda a faixa para números "redondos" (ex.: −2 a 12 em vez de −1,96 a 12,003). */
function niceRange(lo, hi) {
  const raw = (hi - lo) / 8;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(v => v >= raw) || power * 10;
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

/** Amostra as funções no intervalo, quebrando a linha em assíntotas e fora do domínio. */
export async function sampleFunctions(spec) {
  const { compile } = await loadMath();
  const [a, b] = spec.xRange || (spec.points.length
    ? [Math.min(-10, ...spec.points.map(p => p.x - 2)), Math.max(10, ...spec.points.map(p => p.x + 2))]
    : [-10, 10]);
  const steps = 600;
  const curves = [];
  for (const f of spec.functions) {
    let compiled;
    try {
      compiled = compile(normalizeExpression(f.expr));
    } catch (error) {
      throw new Error(`Não entendi a função "${f.expr}": ${error.message}`);
    }
    const data = [];
    for (let i = 0; i <= steps; i += 1) {
      const x = a + ((b - a) * i) / steps;
      let y;
      try { y = compiled.evaluate({ x }); } catch { y = NaN; }
      if (typeof y === 'boolean') y = Number(y);
      data.push({ x, y: typeof y === 'number' && Number.isFinite(y) ? y : null });
    }
    curves.push({ name: f.name, color: f.color, data });
  }
  // Faixa do eixo y: dada pelo usuário ou entre os percentis 2% e 98% (ignora picos de assíntotas).
  let yRange = spec.yRange;
  if (!yRange) {
    const ys = curves.flatMap(c => c.data.map(p => p.y)).concat(spec.points.map(p => p.y)).filter(v => v !== null).sort((m, n) => m - n);
    if (ys.length) {
      let lo = percentile(ys, 0.02);
      let hi = percentile(ys, 0.98);
      for (const p of spec.points) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
      if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
      const pad = (hi - lo) * 0.06;
      yRange = niceRange(lo - pad, hi + pad);
    } else {
      yRange = [-10, 10];
    }
  }
  const span = yRange[1] - yRange[0];
  for (const curve of curves) {
    for (let i = 1; i < curve.data.length; i += 1) {
      const prev = curve.data[i - 1].y;
      const cur = curve.data[i].y;
      // Salto muito grande com troca de sinal: assíntota vertical (ex.: tan, 1/x).
      if (prev !== null && cur !== null && Math.abs(cur - prev) > span * 1.5 && Math.sign(cur) !== Math.sign(prev)) curve.data[i - 1] = { x: curve.data[i - 1].x, y: null };
    }
    for (const p of curve.data) if (p.y !== null && (p.y < yRange[0] - span * 4 || p.y > yRange[1] + span * 4)) p.y = null;
  }
  return { curves, xRange: [a, b], yRange };
}
