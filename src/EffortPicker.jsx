import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Gauge } from 'lucide-react';

// Esforço de raciocínio: quanto o modelo pensa antes de responder.
// Só aparece para modelos que aceitam o ajuste; os níveis vêm do servidor (model.effort).
export const EFFORT_LABELS = {
  none: 'Sem raciocínio', minimal: 'Mínimo', low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Muito alto', max: 'Máximo', ultra: 'Ultra'
};
const HINTS = {
  none: 'Responde direto, sem pensar antes',
  minimal: 'O mínimo de raciocínio; o mais rápido',
  low: 'Rápido, com um pouco de raciocínio',
  medium: 'Equilíbrio entre rapidez e cuidado',
  high: 'Pensa mais antes de responder',
  xhigh: 'Raciocínio extra para problemas difíceis',
  max: 'Raciocínio máximo; bem mais lento',
  ultra: 'O mais profundo; pode levar muitos minutos e gastar mais do limite'
};
export const effortLabel = value => EFFORT_LABELS[value] || value;

export default function EffortPicker({ model, value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = event => { if (!wrapRef.current?.contains(event.target)) setOpen(false); };
    const esc = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const info = model?.effort;
  if (!info?.levels?.length) return null;
  const current = info.levels.includes(value) ? value : '';
  const defaultLabel = info.default ? `Padrão (${effortLabel(info.default)})` : 'Padrão do modelo';

  return (
    <div className="effort-wrap" ref={wrapRef}>
      <button className={`effort-button ${current ? 'set' : ''}`} onClick={() => setOpen(o => !o)} disabled={disabled}
        title={`Esforço de raciocínio de ${model.name}: ${current ? effortLabel(current) : defaultLabel}`}>
        <Gauge size={14} />
        <span>{current ? effortLabel(current) : 'Esforço'}</span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="effort-menu" role="menu">
          <div className="effort-title">Esforço de raciocínio · {model.name}</div>
          {['', ...info.levels].map(level => (
            <button key={level || 'default'} role="menuitemradio" aria-checked={current === level} className={current === level ? 'selected' : ''}
              onClick={() => { onChange(level); setOpen(false); }}>
              <span>
                <strong>{level ? effortLabel(level) : defaultLabel}</strong>
                <small>{level ? HINTS[level] || '' : 'O provedor decide quanto pensar'}</small>
              </span>
              {current === level && <Check size={14} />}
            </button>
          ))}
          <div className="effort-foot">A escolha fica salva para este modelo.</div>
        </div>
      )}
    </div>
  );
}
