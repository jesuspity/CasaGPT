import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import { api, getToken } from './api.js';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';

// Erros da interface vão para o registro de erros do servidor (só com login; no máximo um por mensagem a cada minuto).
const reported = new Map();
function report(message, stack) {
  const text = String(message || '').slice(0, 1000);
  if (!text || !getToken() || /ResizeObserver loop|Script error\.?$|AbortError|Failed to fetch|NetworkError|Load failed/i.test(text)) return;
  const now = Date.now();
  if (now - (reported.get(text) || 0) < 60000) return;
  reported.set(text, now);
  api('/errors/client', { method: 'POST', json: { message: text, stack: String(stack || '').slice(0, 3000), page: window.location.pathname } }).catch(() => {});
}
window.addEventListener('error', e => report(e.message, e.error?.stack));
window.addEventListener('unhandledrejection', e => report(e.reason?.message || String(e.reason), e.reason?.stack));
window.casaReportError = report;

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
