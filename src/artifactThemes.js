// Temas de cores dos artefatos (documentos, apresentações e planilhas).
// Os mesmos valores servem para a visualização e para os arquivos baixados (Word, PDF, PowerPoint, Excel, HTML).

export const THEMES = {
  azul: { name: 'Azul', primary: '#1F4E79', secondary: '#2E75B6', accent: '#F4B183', soft: '#EAF1FB', ink: '#1E2430', muted: '#5B6573' },
  verde: { name: 'Verde', primary: '#1E5C3A', secondary: '#2E8B57', accent: '#F2C14E', soft: '#E9F5EE', ink: '#1E2A24', muted: '#56665D' },
  roxo: { name: 'Roxo', primary: '#4B2E83', secondary: '#7055D8', accent: '#FFB86B', soft: '#F1EDFB', ink: '#241E33', muted: '#625B73' },
  laranja: { name: 'Laranja', primary: '#A2401A', secondary: '#E07A2E', accent: '#2F6F8F', soft: '#FDF0E6', ink: '#2E2119', muted: '#6E5E54' },
  vinho: { name: 'Vinho', primary: '#7A1F3D', secondary: '#B0385E', accent: '#D9B26F', soft: '#F8EAF0', ink: '#2C1A21', muted: '#6E5560' },
  grafite: { name: 'Grafite', primary: '#2B2F36', secondary: '#4A5160', accent: '#3FA7D6', soft: '#EEF0F3', ink: '#1C1F24', muted: '#5F6670' },
  oceano: { name: 'Oceano', primary: '#0B5563', secondary: '#139CA8', accent: '#F28F6B', soft: '#E6F5F6', ink: '#14282C', muted: '#4F6A6E' }
};
export const DEFAULT_THEME = 'azul';
export const themeOf = key => THEMES[key] || THEMES[DEFAULT_THEME];
export const themeKey = key => (THEMES[key] ? key : DEFAULT_THEME);

const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

/** CSS de documento ("papel") — usado na visualização, no editor e nos arquivos HTML/PDF. */
export function docCss(t, scope = '.casa-doc') {
  return `
${scope} { font-family: ${FONT}; color: ${t.ink}; background: #fff; line-height: 1.6; font-size: 15px; }
${scope} h1 { color: ${t.primary}; font-size: 2em; line-height: 1.2; margin: 0 0 .5em; padding-bottom: .3em; border-bottom: 3px solid ${t.secondary}; }
${scope} h2 { color: ${t.primary}; font-size: 1.45em; margin: 1.4em 0 .5em; padding-left: .55em; border-left: 5px solid ${t.secondary}; }
${scope} h3 { color: ${t.secondary}; font-size: 1.15em; margin: 1.2em 0 .4em; }
${scope} h4, ${scope} h5, ${scope} h6 { color: ${t.secondary}; margin: 1em 0 .3em; }
${scope} p { margin: .6em 0; }
${scope} a { color: ${t.secondary}; }
${scope} strong { color: ${t.primary}; }
${scope} ul, ${scope} ol { padding-left: 1.6em; }
${scope} li::marker { color: ${t.secondary}; }
${scope} blockquote { margin: 1em 0; padding: .7em 1em; background: ${t.soft}; border-left: 4px solid ${t.accent}; border-radius: 0 8px 8px 0; color: ${t.ink}; }
${scope} blockquote p { margin: .2em 0; }
${scope} table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: .93em; }
${scope} th { background: ${t.primary}; color: #fff; text-align: left; font-weight: 600; }
${scope} th, ${scope} td { padding: .5em .75em; border: 1px solid ${t.soft === '#fff' ? '#ddd' : shade(t.soft)}; }
${scope} tr:nth-child(even) td { background: ${t.soft}; }
${scope} code { font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: .88em; background: ${t.soft}; color: ${t.primary}; padding: .1em .35em; border-radius: 4px; }
${scope} pre { background: #1F2430; color: #E6E6E6; padding: 1em; border-radius: 8px; overflow: auto; }
${scope} pre code { background: none; color: inherit; padding: 0; }
${scope} hr { border: 0; height: 2px; background: linear-gradient(90deg, ${t.secondary}, ${t.accent}); margin: 1.6em 0; }
${scope} img { max-width: 100%; }
`;
}

/** CSS dos slides (16:9). `scope` é o seletor de cada slide. */
export function slideCss(t, scope = '.casa-slide') {
  return `
${scope} { position: relative; box-sizing: border-box; aspect-ratio: 16 / 9; width: 100%; overflow: hidden; background: #fff; color: ${t.ink}; font-family: ${FONT}; padding: 5.5% 7% 6%; container-type: inline-size; display: flex; flex-direction: column; }
${scope}::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 1.4%; background: ${t.primary}; }
${scope}::after { content: ''; position: absolute; left: 7%; right: 7%; bottom: 4%; height: 3px; background: linear-gradient(90deg, ${t.secondary}, ${t.accent}); opacity: .7; }
${scope} > * { position: relative; }
${scope} h1, ${scope} h2 { color: ${t.primary}; font-size: 4.4cqw; line-height: 1.15; margin: 0 0 3cqw; }
${scope} h3 { color: ${t.secondary}; font-size: 3cqw; margin: 1.5cqw 0 1cqw; }
${scope} p, ${scope} li, ${scope} td, ${scope} th, ${scope} blockquote { font-size: 2.35cqw; line-height: 1.45; }
${scope} p { margin: 0 0 1.4cqw; }
${scope} ul, ${scope} ol { margin: 0 0 1.4cqw; padding-left: 3.2cqw; }
${scope} li { margin: .6cqw 0; }
${scope} li::marker { color: ${t.secondary}; }
${scope} strong { color: ${t.primary}; }
${scope} table { border-collapse: collapse; width: 100%; }
${scope} th { background: ${t.primary}; color: #fff; text-align: left; }
${scope} th, ${scope} td { padding: .8cqw 1.2cqw; border: 1px solid ${shade(t.soft)}; }
${scope} tr:nth-child(even) td { background: ${t.soft}; }
${scope} blockquote { margin: 0; padding: 1.4cqw 2cqw; background: ${t.soft}; border-left: .6cqw solid ${t.accent}; }
${scope} code { font-family: Menlo, Consolas, monospace; font-size: .9em; background: ${t.soft}; padding: 0 .3em; border-radius: 3px; }
${scope} pre { background: #1F2430; color: #eee; padding: 1.5cqw; border-radius: 1cqw; font-size: 1.8cqw; overflow: hidden; }
${scope} pre code { background: none; }
${scope} img { max-width: 100%; max-height: 55cqw; object-fit: contain; }
${scope}.title-slide { justify-content: center; background: linear-gradient(135deg, ${t.primary} 0%, ${t.secondary} 100%); color: #fff; padding-left: 9%; }
${scope}.title-slide::before { background: ${t.accent}; }
${scope}.title-slide::after { background: rgba(255,255,255,.5); }
${scope}.title-slide h1 { color: #fff; font-size: 6cqw; margin-bottom: 2cqw; }
${scope}.title-slide p, ${scope}.title-slide strong { color: rgba(255,255,255,.9); font-size: 2.8cqw; }
${scope}.title-slide h2, ${scope}.title-slide h3 { color: rgba(255,255,255,.88); font-size: 3cqw; font-weight: 500; margin: 0 0 1cqw; }
${scope}.section-slide { justify-content: center; background: ${t.soft}; }
${scope}.section-slide h1, ${scope}.section-slide h2 { font-size: 5.4cqw; }
`;
}

/** CSS de planilha (tabela). */
export function sheetCss(t, scope = '.casa-sheet') {
  return `
${scope} { font-family: ${FONT}; color: ${t.ink}; }
${scope} table { border-collapse: collapse; font-size: 13px; min-width: 100%; }
${scope} th.col, ${scope} td.row { background: #F3F4F6; color: #6B7280; font-weight: 500; text-align: center; font-size: 11px; padding: 3px 6px; border: 1px solid #E5E7EB; }
${scope} tr.header td:not(.row) { background: ${t.primary} !important; color: #fff; font-weight: 600; }
${scope} tr.header td.formula { color: #fff; }
${scope} td { padding: 5px 9px; border: 1px solid ${shade(t.soft)}; white-space: nowrap; }
${scope} tbody tr:nth-child(even) td:not(.row) { background: ${t.soft}; }
${scope} td.num { text-align: right; font-variant-numeric: tabular-nums; }
${scope} td.formula { color: ${t.primary}; font-weight: 600; }
`;
}

// Escurece um pouco a cor suave para usar em bordas.
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = c => Math.max(0, Math.round(c * 0.88)).toString(16).padStart(2, '0');
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
}
