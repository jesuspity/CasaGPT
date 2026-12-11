// Blocos visuais das respostas: gráficos (```grafico), diagramas (```mermaid), figuras (```svg),
// fórmulas em bloco (```math) e imagens com ampliação.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import katex from 'katex';
import { AlertCircle, BarChart3, Check, Code2, Copy, Download, ExternalLink, Image as ImageIcon, Shapes, Sigma, Workflow, X } from 'lucide-react';
import { parseChartSpec, sampleFunctions, PALETTE } from './chartSpec.js';
import { KATEX_OPTIONS } from './mathText.js';
import { fileUrl } from './api.js';

function useTheme() {
  const read = () => document.documentElement.dataset.theme || 'dark';
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function CopyButton({ text, label = 'Copiar' }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="code-copy" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* sem permissão */ }
    }}>
      {done ? <Check size={14} /> : <Copy size={14} />}{done ? 'Copiado' : label}
    </button>
  );
}

/** Moldura comum: título, alternar entre visual e código, baixar e copiar. */
function VisualFrame({ icon, label, code, onDownload, downloadLabel = 'Baixar', status, error, className = '', children }) {
  const [showCode, setShowCode] = useState(false);
  const failed = status === 'error';
  return (
    <div className={`code-frame visual-frame ${className}`}>
      <div className="code-toolbar">
        <span className="code-label visual-label">{icon}{label}</span>
        <span className="code-buttons">
          {onDownload && status === 'ok' && !showCode && (
            <button type="button" className="code-copy" onClick={onDownload}><Download size={14} /> {downloadLabel}</button>
          )}
          {!failed && (
            <button type="button" className="code-copy" onClick={() => setShowCode(v => !v)} aria-pressed={showCode}>
              <Code2 size={14} /> {showCode ? 'Visual' : 'Código'}
            </button>
          )}
          <CopyButton text={code} label="Copiar código" />
        </span>
      </div>
      {failed && <div className="visual-error"><AlertCircle size={14} /> {error}</div>}
      {(showCode || failed) && <pre><code>{code}</code></pre>}
      <div className="visual-body" hidden={showCode || failed}>
        {status === 'pending' && <div className="visual-pending"><span className="thinking-pulse" /> {label === 'Gráfico' ? 'Desenhando o gráfico…' : label === 'Diagrama' ? 'Montando o diagrama…' : 'Desenhando…'}</div>}
        {children}
      </div>
    </div>
  );
}

// ---------- Gráficos ----------

function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const get = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return { text: get('--text', '#f0f1f3'), muted: get('--muted', '#9a9faa'), border: get('--border-strong', 'rgba(255,255,255,.13)'), panel: get('--panel', '#202329') };
}

const toNumber = v => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : NaN);
const toXY = d => (Array.isArray(d) ? { x: toNumber(d[0]), y: toNumber(d[1]) } : d && typeof d === 'object' ? { x: toNumber(d.x ?? d.X), y: toNumber(d.y ?? d.Y) } : null);
const isPair = d => Array.isArray(d) || (d && typeof d === 'object');
const withAlpha = (color, alpha) => (/^#[0-9a-f]{6}$/i.test(color) ? `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}` : color);

// Escreve o nome dos pontos destacados (raízes, vértices, interseções…).
const pointLabels = {
  id: 'casaPointLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const placed = [];
    const overlaps = box => placed.some(b => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y);
    chart.data.datasets.forEach((ds, i) => {
      if (!ds.pointNames) return;
      const meta = chart.getDatasetMeta(i);
      if (meta.hidden) return;
      ctx.save();
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillStyle = ds.labelColor;
      ctx.textBaseline = 'middle';
      meta.data.forEach((el, j) => {
        const name = ds.pointNames[j];
        if (!name) return;
        const w = ctx.measureText(name).width;
        const h = 14;
        // Tenta acima, abaixo e dos lados, evitando sobrepor outros nomes.
        const options = [[8, -12], [8, 12], [-w - 8, -12], [-w - 8, 12], [8, -26], [8, 26], [-w - 8, -26], [-w - 8, 26]]
          .map(([dx, dy]) => ({ x: el.x + dx, y: el.y + dy - h / 2, w, h }));
        const area = chart.chartArea;
        const inside = box => box.x >= area.left && box.x + box.w <= area.right && box.y >= area.top - 4 && box.y + box.h <= area.bottom + 4;
        const box = options.find(b => inside(b) && !overlaps(b)) || options.find(b => !overlaps(b)) || options[0];
        placed.push(box);
        ctx.fillText(name, box.x, box.y + h / 2);
      });
      ctx.restore();
    });
  }
};

// Fundo sólido (para o PNG baixado não sair transparente).
const background = {
  id: 'casaBackground',
  beforeDraw(chart, _args, options) {
    const { ctx, width, height } = chart;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = options.color;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
};

function buildChartConfig(spec, sampled, colors) {
  const color = (i, own) => own || PALETTE[i % PALETTE.length];
  const pieLike = ['pie', 'doughnut', 'polarArea'].includes(spec.type);
  const numericX = sampled || spec.type === 'scatter' || (spec.series.length && spec.series.every(s => s.data.every(isPair)));
  const datasets = [];

  if (sampled) {
    sampled.curves.forEach((curve, i) => datasets.push({
      type: 'line', label: curve.name, data: curve.data, parsing: false, borderColor: color(i, curve.color), backgroundColor: color(i, curve.color),
      borderWidth: 2.2, pointRadius: 0, pointHoverRadius: 3, tension: 0, spanGaps: false
    }));
  }
  spec.series.forEach((s, i) => {
    const idx = datasets.length + i;
    const c = color(idx, s.color);
    const type = s.type === 'hbar' ? 'bar' : s.type === 'area' ? 'line' : s.type;
    if (pieLike) {
      datasets.push({ label: s.name, data: s.data.map(toNumber), backgroundColor: s.data.map((_, j) => withAlpha(PALETTE[j % PALETTE.length], spec.type === 'polarArea' ? 0.7 : 0.92)), borderColor: colors.panel, borderWidth: 2 });
      return;
    }
    const data = numericX ? s.data.map(toXY).filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)) : s.data.map(v => (v === null ? null : toNumber(v)));
    const area = spec.type === 'area' || s.type === 'area';
    datasets.push({
      ...(type && type !== 'function' ? { type } : {}),
      label: s.name, data, borderColor: c,
      backgroundColor: spec.type === 'bar' || spec.type === 'hbar' || type === 'bar' ? withAlpha(c, 0.85) : area ? withAlpha(c, 0.22) : c,
      fill: area ? 'origin' : false,
      borderWidth: spec.type === 'scatter' ? 0 : 2,
      pointRadius: spec.type === 'scatter' ? 4 : data.length > 60 ? 0 : 3,
      tension: 0.25,
      ...(spec.type === 'scatter' ? { showLine: false } : {}),
      ...(sampled ? { type: 'scatter', pointRadius: 4 } : {})
    });
  });
  if (spec.points.length && !pieLike) {
    datasets.push({
      type: 'scatter', label: 'Pontos', data: spec.points.map(p => ({ x: p.x, y: p.y })), parsing: false,
      backgroundColor: colors.text, borderColor: colors.panel, borderWidth: 1.5, pointRadius: 5, pointHoverRadius: 6,
      pointNames: spec.points.map(p => p.name || `(${+p.x.toFixed(3)}; ${+p.y.toFixed(3)})`), labelColor: colors.text
    });
  }

  const baseType = sampled ? 'line' : pieLike || spec.type === 'radar' || spec.type === 'scatter' ? spec.type : spec.type === 'area' ? 'line' : spec.type === 'hbar' ? 'bar' : spec.type;
  const grid = { color: ctx => (sampled && ctx.tick?.value === 0 ? colors.muted : colors.border) };
  const axis = (title, range) => ({
    ...(numericX ? { type: 'linear' } : {}),
    ...(range ? { min: range[0], max: range[1] } : {}),
    title: { display: Boolean(title), text: title, color: colors.muted },
    ticks: { color: colors.muted, maxRotation: 45 },
    grid,
    stacked: spec.stacked || undefined,
    beginAtZero: !sampled && !numericX
  });
  const scales = pieLike ? {} : spec.type === 'radar'
    ? { r: { grid: { color: colors.border }, angleLines: { color: colors.border }, pointLabels: { color: colors.text }, ticks: { color: colors.muted, backdropColor: 'transparent' } } }
    : spec.type === 'hbar'
      ? { x: axis(spec.yLabel, spec.yRange), y: { ...axis(spec.xLabel, null), type: 'category' } }
      : { x: axis(spec.xLabel, sampled ? sampled.xRange : spec.xRange), y: { ...axis(spec.yLabel, sampled ? sampled.yRange : spec.yRange), type: 'linear' } };

  return {
    type: baseType,
    data: { labels: numericX ? undefined : (spec.labels.length ? spec.labels : (spec.series[0]?.data || []).map((_, i) => String(i + 1))), datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      locale: 'pt-BR',
      animation: { duration: 250 },
      indexAxis: spec.type === 'hbar' ? 'y' : 'x',
      interaction: sampled ? { mode: 'nearest', intersect: false } : undefined,
      plugins: {
        title: { display: Boolean(spec.title), text: spec.title, color: colors.text, font: { size: 14, weight: '600' }, padding: { bottom: 10 } },
        legend: { display: datasets.length > 1 || pieLike, labels: { color: colors.text, boxWidth: 12, usePointStyle: true } },
        tooltip: { callbacks: sampled ? { label: item => `${item.dataset.label}: (${+item.parsed.x.toFixed(4)}; ${+item.parsed.y.toFixed(4)})` } : {} },
        casaBackground: { color: colors.panel }
      },
      scales
    },
    plugins: [pointLabels, background]
  };
}

export function ChartBlock({ code, closed }) {
  const theme = useTheme();
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const [state, setState] = useState({ status: 'pending' });

  useEffect(() => {
    if (!closed) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const spec = parseChartSpec(code);
        const [{ default: Chart }, sampled] = await Promise.all([
          import('chart.js/auto'),
          spec.type === 'function' || spec.functions.length ? sampleFunctions(spec) : null
        ]);
        if (cancelled || !canvasRef.current) return;
        chartRef.current?.destroy();
        chartRef.current = new Chart(canvasRef.current, buildChartConfig(spec, sampled, themeColors()));
        setState({ status: 'ok', title: spec.title, pie: ['pie', 'doughnut', 'polarArea'].includes(spec.type) });
      } catch (error) {
        if (!cancelled) setState({ status: 'error', error: `Não foi possível desenhar o gráfico: ${error.message}` });
      }
    })();
    return () => { cancelled = true; };
  }, [code, closed, theme]);

  useEffect(() => () => chartRef.current?.destroy(), []);

  const download = () => {
    const url = chartRef.current?.toBase64Image('image/png', 1);
    if (!url) return;
    fetch(url).then(r => r.blob()).then(blob => saveBlob(blob, `${(state.title || 'grafico').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 50) || 'grafico'}.png`));
  };

  return (
    <VisualFrame icon={<BarChart3 size={13} />} label="Gráfico" code={code} status={closed ? state.status : 'pending'} error={state.error} onDownload={download} downloadLabel="Baixar PNG">
      <div className={`chart-wrap ${state.pie ? 'pie' : ''}`} hidden={state.status !== 'ok'}><canvas ref={canvasRef} role="img" aria-label={state.title || 'Gráfico'} /></div>
    </VisualFrame>
  );
}

// ---------- Diagramas (Mermaid) ----------

let mermaidQueue = Promise.resolve();

export function MermaidBlock({ code, closed }) {
  const theme = useTheme();
  const [state, setState] = useState({ status: 'pending' });

  useEffect(() => {
    if (!closed) return undefined;
    let cancelled = false;
    // O Mermaid não aceita dois desenhos ao mesmo tempo: enfileira.
    mermaidQueue = mermaidQueue.then(async () => {
      const id = `mmd-${Math.random().toString(36).slice(2)}`;
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme === 'light' ? 'default' : 'dark', fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif' });
        const valid = await mermaid.parse(code, { suppressErrors: true });
        if (!valid) throw new Error('o diagrama tem um erro de sintaxe.');
        const { svg } = await mermaid.render(id, code);
        if (!cancelled) setState({ status: 'ok', svg });
      } catch (error) {
        if (!cancelled) setState({ status: 'error', error: `Não foi possível montar o diagrama: ${error.message}` });
      } finally {
        document.getElementById(`d${id}`)?.remove();
        document.getElementById(id)?.remove();
      }
    });
    return () => { cancelled = true; };
  }, [code, closed, theme]);

  return (
    <VisualFrame icon={<Workflow size={13} />} label="Diagrama" code={code} status={closed ? state.status : 'pending'} error={state.error}
      onDownload={() => saveBlob(new Blob([state.svg], { type: 'image/svg+xml' }), 'diagrama.svg')} downloadLabel="Baixar SVG">
      {state.status === 'ok' && <div className="mermaid-view" dangerouslySetInnerHTML={{ __html: state.svg }} />}
    </VisualFrame>
  );
}

// ---------- Figuras SVG ----------

/** O SVG vira imagem (<img>): scripts e endereços externos nunca rodam. */
export function SvgBlock({ code, closed }) {
  const figure = useMemo(() => {
    const match = code.match(/<svg[\s\S]*<\/svg>/i);
    if (!match) return null;
    let svg = match[0];
    if (!/^<svg[^>]*\sxmlns=/i.test(svg)) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    const width = Number((svg.match(/^<svg[^>]*\swidth="([\d.]+)(px)?"/i) || [])[1]);
    return { svg, width: Number.isFinite(width) && width > 0 ? width : null, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
  }, [code]);
  const status = !closed ? 'pending' : figure ? 'ok' : 'error';
  const [zoom, setZoom] = useState(false);
  return (
    <VisualFrame icon={<Shapes size={13} />} label="Figura" code={code} status={status} error="A figura SVG está incompleta."
      onDownload={() => saveBlob(new Blob([figure.svg], { type: 'image/svg+xml' }), 'figura.svg')} downloadLabel="Baixar SVG">
      {status === 'ok' && (
        <div className="svg-figure">
          <img src={figure.url} alt="Figura" style={figure.width ? { maxWidth: `min(100%, ${Math.max(figure.width, 320)}px)` } : undefined} onClick={() => setZoom(true)} />
        </div>
      )}
      {zoom && <Lightbox src={figure.url} alt="Figura" light onClose={() => setZoom(false)} />}
    </VisualFrame>
  );
}

// ---------- Fórmula em bloco ----------

export function MathBlock({ code }) {
  const html = useMemo(() => katex.renderToString(code.trim(), { ...KATEX_OPTIONS, displayMode: true }), [code]);
  return (
    <div className="math-block">
      <div className="math-block-body" dangerouslySetInnerHTML={{ __html: html }} />
      <span className="math-block-tools"><Sigma size={12} /><CopyButton text={code.trim()} label="Copiar LaTeX" /></span>
    </div>
  );
}

// ---------- Imagens ----------

export function resolveImageSrc(src, chatId) {
  const value = String(src || '').trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(value)) return value;
  const generated = /^__imagens__\/([\w.-]+)$/.exec(value);
  if (generated && chatId) return fileUrl(`/chats/${chatId}/files/${generated[1]}`);
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return null;
  if (!chatId) return null;
  // Caminho relativo: arquivo da pasta de trabalho da conversa (modo Agente).
  let path = value.replace(/^\.?\//, '').split('#')[0];
  try { path = decodeURIComponent(path); } catch { /* mantém como está */ }
  return fileUrl(`/chats/${chatId}/workspace/file?path=${encodeURIComponent(path)}`);
}

function Lightbox({ src, alt, original, light, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="lightbox" role="dialog" aria-label={alt || 'Imagem'} onClick={onClose}>
      <div className="lightbox-bar" onClick={e => e.stopPropagation()}>
        <span>{alt}</span>
        {original && <a href={original} target="_blank" rel="noreferrer noopener"><ExternalLink size={15} /> Abrir original</a>}
        <button type="button" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
      </div>
      <img src={src} alt={alt} className={light ? 'on-white' : ''} onClick={e => e.stopPropagation()} />
    </div>,
    document.body
  );
}

export function ImageView({ src, alt = '', title, chatId }) {
  const resolved = resolveImageSrc(src, chatId);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [allowed, setAllowed] = useState(false);
  useEffect(() => setFailed(false), [resolved]);
  const external = /^https?:\/\//i.test(String(src || '')) ? src : null;
  // Imagem externa com endereço "carregado" (parâmetros, caminho longo, sem extensão de imagem) só abre com um clique:
  // um texto malicioso lido na web poderia pedir ao modelo uma imagem cujo endereço leva dados da conversa.
  const suspicious = external && !allowed && (/[?#]/.test(external) || external.length > 160 || !/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(external));
  if (suspicious && resolved) {
    let host = '';
    try { host = new URL(external).hostname; } catch { /* ignore */ }
    return (
      <span className="image-fallback">
        <ImageIcon size={14} /> {alt || 'Imagem externa'} ({host}) · <button type="button" className="link-button" onClick={() => setAllowed(true)}>mostrar</button>
      </span>
    );
  }
  if (!resolved || failed) {
    return (
      <span className="image-fallback">
        <ImageIcon size={14} /> {alt || 'Imagem'}: não foi possível carregar
        {external && <> · <a href={external} target="_blank" rel="noreferrer noopener">abrir link</a></>}
      </span>
    );
  }
  return (
    <span className="md-image">
      <img src={resolved} alt={alt} title={title || alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onError={() => setFailed(true)} onClick={() => setOpen(true)} />
      {alt && <span className="md-image-caption">{alt}</span>}
      {open && <Lightbox src={resolved} alt={alt} original={external} onClose={() => setOpen(false)} />}
    </span>
  );
}
