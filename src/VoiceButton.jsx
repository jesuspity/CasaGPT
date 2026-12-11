// Ditado por voz: reconhecimento do próprio navegador (Chrome, Edge, Safari) com texto ao vivo;
// em navegadores sem esse recurso (Firefox, Brave…), grava o áudio e transcreve no servidor (Whisper da Groq).
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { api } from './api.js';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const MAX_RECORDING_MS = 5 * 60 * 1000;

// Comandos falados de pontuação (em português).
const COMMANDS = [
  [/\s*\bnovo par[áa]grafo\b[.,]?\s*/gi, '\n\n'],
  [/\s*\bnova linha\b[.,]?\s*/gi, '\n'],
  [/\s*\bponto de interroga[çc][ãa]o\b/gi, '?'],
  [/\s*\bponto de exclama[çc][ãa]o\b/gi, '!'],
  [/\s*\bponto e v[íi]rgula\b/gi, ';'],
  [/\s*\bdois pontos\b/gi, ':'],
  [/\s*\bponto final\b/gi, '.'],
  [/\s*\bv[íi]rgula\b/gi, ',']
];

export function applyCommands(text) {
  let out = ` ${String(text || '').trim()} `;
  for (const [pattern, value] of COMMANDS) out = out.replace(pattern, value);
  return out.replace(/ +([,.;:?!])/g, '$1').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim();
}

/** Junta o texto ditado ao rascunho: espaço quando preciso e maiúscula no começo de frase. */
export function joinDictation(draft, addition) {
  if (!addition) return draft;
  const sentenceStart = !draft.trim() || /[.?!]\s*$|\n\s*$/.test(draft);
  let text = sentenceStart ? addition.charAt(0).toLocaleUpperCase('pt-BR') + addition.slice(1) : addition;
  text = text.replace(/([.?!]\s+|\n)(\p{Ll})/gu, (_, before, letter) => before + letter.toLocaleUpperCase('pt-BR'));
  const needsSpace = draft && !/\s$/.test(draft) && !/^[,.;:?!\n]/.test(text);
  if (needsSpace) text = ` ${text}`;
  return draft + text;
}

function serverPreferred() {
  try { return localStorage.getItem('casa-gpt-dictation') === 'server'; } catch { return false; }
}

const VoiceButton = forwardRef(function VoiceButton({ onAppend, onInterim, notify, disabled, onSilence, silenceMs = 2200 }, ref) {
  const [state, setState] = useState('idle'); // idle | listening | recording | transcribing
  const [serverAvailable, setServerAvailable] = useState(null);
  const recognitionRef = useRef(null);
  const recorderRef = useRef(null);
  const wantRef = useRef(false);
  const interimRef = useRef('');
  const timerRef = useRef(null);
  const silenceRef = useRef(null);
  const onSilenceRef = useRef(onSilence);
  onSilenceRef.current = onSilence;

  useEffect(() => {
    let alive = true;
    api('/transcribe').then(r => alive && setServerAvailable(Boolean(r?.available))).catch(() => alive && setServerAvailable(false));
    return () => { alive = false; stopAll(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setInterim = text => { interimRef.current = text; onInterim?.(text); };

  function stopAll(flush = true) {
    wantRef.current = false;
    clearTimeout(timerRef.current);
    clearTimeout(silenceRef.current);
    const pending = interimRef.current.trim();
    setInterim('');
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try { rec.abort(); } catch { /* já parou */ }
      setState('idle');
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    return flush ? applyCommands(pending) : '';
  }

  // O App chama ao enviar: para o ditado e devolve o trecho ainda não confirmado.
  useImperativeHandle(ref, () => ({ stopAndFlush: () => stopAll(true), active: () => state !== 'idle', canListen: () => Boolean(Recognition) && !serverPreferred(), start: () => { if (state === 'idle' && Recognition && !serverPreferred()) startRecognition(); } }));

  useEffect(() => { if (disabled && state === 'listening') stopAll(false); }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      notify('Este navegador não permite gravar áudio aqui. Use o endereço https ou o Chrome, Edge ou Safari.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      notify(error.name === 'NotAllowedError' ? 'Permita o uso do microfone no navegador para ditar.' : 'Nenhum microfone disponível.');
      return;
    }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(m => MediaRecorder.isTypeSupported?.(m)) || '';
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    recorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      recorderRef.current = null;
      if (!chunks.length) { setState('idle'); return; }
      setState('transcribing');
      try {
        const form = new FormData();
        form.append('lang', 'pt');
        form.append('audio', new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' }), 'ditado');
        const { text } = await api('/transcribe', { method: 'POST', body: form });
        if (text) onAppend(applyCommands(text));
        else notify('Não entendi o áudio. Tente falar mais perto do microfone.');
      } catch (error) {
        notify(error.message);
      } finally {
        setState('idle');
      }
    };
    recorderRef.current = recorder;
    recorder.start();
    setState('recording');
    timerRef.current = setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), MAX_RECORDING_MS);
  }

  function startRecognition() {
    const rec = new Recognition();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let failed = false;
    rec.onresult = event => {
      // Conversa por voz: depois de uma pausa na fala, envia sozinho.
      clearTimeout(silenceRef.current);
      if (onSilenceRef.current) silenceRef.current = setTimeout(() => onSilenceRef.current?.(), silenceMs);
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) onAppend(applyCommands(result[0].transcript));
        else interim += result[0].transcript;
      }
      setInterim(interim);
    };
    rec.onerror = event => {
      const error = event.error;
      // Na conversa por voz, silêncio longo não encerra: o reconhecimento recomeça sozinho.
      if (error === 'no-speech' && onSilenceRef.current) return;
      failed = true;
      if (error === 'aborted') return;
      if (error === 'no-speech') { notify('Não ouvi nada. Clique no microfone e fale de novo.'); return; }
      if (error === 'not-allowed') { notify('Permita o uso do microfone no navegador para ditar.'); return; }
      if (error === 'audio-capture') { notify('Nenhum microfone encontrado.'); return; }
      // "network"/"service-not-allowed": o navegador não tem o serviço de voz (ex.: Brave). Usa o servidor.
      if (serverAvailable) {
        try { localStorage.setItem('casa-gpt-dictation', 'server'); } catch { /* sem armazenamento */ }
        notify('O reconhecimento de voz do navegador não respondeu; gravando para transcrever no servidor. Clique de novo para terminar.');
        recognitionRef.current = null;
        startRecording();
      } else {
        notify('O reconhecimento de voz deste navegador não está disponível. Use o Chrome, Edge ou Safari.');
      }
    };
    rec.onend = () => {
      // O Chrome encerra sozinho depois de um silêncio: recomeça enquanto o ditado estiver ligado.
      if (wantRef.current && !failed && recognitionRef.current === rec) {
        try { rec.start(); return; } catch { /* segue para encerrar */ }
      }
      if (recognitionRef.current === rec) recognitionRef.current = null;
      const pending = interimRef.current.trim();
      if (pending && !failed) onAppend(applyCommands(pending));
      setInterim('');
      setState(current => (current === 'listening' ? 'idle' : current));
    };
    recognitionRef.current = rec;
    wantRef.current = true;
    try {
      rec.start();
      setState('listening');
    } catch (error) {
      recognitionRef.current = null;
      notify(`Não foi possível iniciar o ditado: ${error.message}`);
    }
  }

  function toggle() {
    if (state === 'transcribing') return;
    if (state === 'listening') {
      wantRef.current = false;
      try { recognitionRef.current?.stop(); } catch { stopAll(true); }
      return;
    }
    if (state === 'recording') { recorderRef.current?.stop(); clearTimeout(timerRef.current); return; }
    if (Recognition && !serverPreferred()) startRecognition();
    else if (serverAvailable) startRecording();
    else notify('O ditado por voz não está disponível neste navegador. Use o Chrome, Edge ou Safari.');
  }

  const active = state === 'listening' || state === 'recording';
  const title = state === 'listening' ? 'Ouvindo… clique para parar o ditado'
    : state === 'recording' ? 'Gravando… clique para terminar e transcrever'
      : state === 'transcribing' ? 'Transcrevendo o áudio…'
        : 'Ditar por voz (português). Diga "vírgula", "ponto final", "nova linha"…';
  return (
    <button type="button" className={`voice-button ${active ? 'active' : ''} ${state}`} onClick={toggle} disabled={(disabled && !active) || state === 'transcribing'}
      title={title} aria-label={title} aria-pressed={active}>
      {state === 'transcribing' ? <Loader2 size={17} className="spin" /> : active ? <Square size={13} fill="currentColor" /> : <Mic size={17} />}
    </button>
  );
});

export default VoiceButton;
