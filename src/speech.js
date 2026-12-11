// Respostas faladas: usa a voz do próprio navegador (nada é enviado a servidores).
export const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Tira da resposta o que não se lê em voz alta: código, artefatos, links, tabelas e símbolos de Markdown. */
export function cleanForSpeech(markdown) {
  let text = String(markdown || '');
  text = text.replace(/(`{3,}|~{3,})\s*artefato[\s\S]*?(?:\1|$)/gi, (block) => {
    const title = /titulo:\s*(.+)/i.exec(block)?.[1]?.trim();
    return ` Criei um artefato${title ? `: ${title}` : ''}. `;
  });
  text = text.replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\1|$)/g, ' (bloco de código omitido). ');
  text = text.replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, ' (fórmula). ');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, ' (link) ');
  text = text.replace(/^\s*\|.*\|\s*$/gm, ' ');
  text = text.replace(/^\s{0,3}#{1,6}\s*/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*(\d+)[.)]\s+/gm, '$1. ');
  text = text.replace(/[*_`>#~]/g, '').replace(/\[\d+\]/g, '');
  return text.replace(/\s*\n\s*/g, '. ').replace(/\.\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();
}

function pickVoice() {
  const voices = window.speechSynthesis.getVoices();
  const saved = (() => { try { return localStorage.getItem('casa-gpt-voice'); } catch { return null; } })();
  return voices.find(v => v.name === saved)
    || voices.find(v => /^pt-BR/i.test(v.lang) && /google|luciana|francisca|microsoft/i.test(v.name))
    || voices.find(v => /^pt-BR/i.test(v.lang)) || voices.find(v => /^pt/i.test(v.lang)) || null;
}

let queueToken = 0;
export function isSpeaking() { return speechSupported && (window.speechSynthesis.speaking || window.speechSynthesis.pending); }
export function stopSpeaking() { queueToken += 1; if (speechSupported) window.speechSynthesis.cancel(); }

/** Fala o texto em pedaços (o Chrome corta falas longas). onEnd roda ao terminar ou ao ser interrompido. */
export function speak(markdown, { onEnd, rate = 1 } = {}) {
  stopSpeaking();
  const text = cleanForSpeech(markdown);
  if (!speechSupported || !text) { onEnd?.(false); return false; }
  const token = queueToken;
  const parts = text.match(/[^.!?;:]+[.!?;:]?\s*/g)?.reduce((acc, sentence) => {
    const last = acc[acc.length - 1];
    if (last && last.length + sentence.length < 220) acc[acc.length - 1] = last + sentence; else acc.push(sentence);
    return acc;
  }, []) || [text];
  const voice = pickVoice();
  parts.forEach((part, index) => {
    const utterance = new SpeechSynthesisUtterance(part.trim());
    utterance.lang = voice?.lang || 'pt-BR';
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    if (index === parts.length - 1) {
      utterance.onend = () => { if (token === queueToken) onEnd?.(true); };
      utterance.onerror = () => { if (token === queueToken) onEnd?.(false); };
    }
    window.speechSynthesis.speak(utterance);
  });
  return true;
}
