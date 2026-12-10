import React, { useState } from 'react';
import { AlertCircle, Download, ExternalLink, LoaderCircle, Monitor, Plug, Sparkles } from 'lucide-react';
import { DEFAULT_SERVER, DOWNLOAD_URL, REPO_URL, getServer, setServer } from './api.js';

/** Tela exibida no site quando o programa local não responde. */
export default function ConnectScreen({ onRetry, checking, error }) {
  const [server, setServerValue] = useState(getServer());
  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

  function retry(event) {
    event?.preventDefault();
    setServer(server);
    onRetry();
  }

  return (
    <div className="connect-screen">
      <div className="connect-card">
        <div className="welcome-orb"><Sparkles size={27} /></div>
        <div className="eyebrow">CASA GPT · SITE</div>
        <h1>Conecte ao seu <span>programa local</span></h1>
        <p>Este site é só a janela. As conversas, os arquivos e as chaves de API ficam no programa Casa GPT rodando no seu computador. O site troca mensagens com ele pelo endereço abaixo.</p>

        <div className="connect-error"><AlertCircle size={15} /> {error || 'Programa local não encontrado.'}</div>

        <div className="connect-steps">
          <div><span>1</span><section><strong>Baixe o programa</strong><small>Requer Node.js 20.19+.</small>
            <div className="connect-links">
              <a className="secondary-button" href={DOWNLOAD_URL}><Download size={14} /> Baixar .zip</a>
              <a className="link-button" href={REPO_URL} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Ver no GitHub</a>
            </div></section></div>
          <div><span>2</span><section><strong>Inicie o programa</strong><small>macOS: dois cliques em <code>start.command</code>. Windows: <code>start.bat</code>. Ou no terminal: <code>npm install && npm run app</code></small></section></div>
          <div><span>3</span><section><strong>Confirme o endereço e conecte</strong>
            <form className="connect-form" onSubmit={retry}>
              <Monitor size={15} />
              <input value={server} onChange={e => setServerValue(e.target.value)} placeholder={DEFAULT_SERVER} />
              <button className="primary-button" type="submit" disabled={checking}>{checking ? <LoaderCircle size={14} className="spin" /> : <Plug size={14} />} Conectar</button>
            </form>
            <small>Se o navegador perguntar sobre acesso a dispositivos da rede local, clique em <strong>Permitir</strong>.</small>
          </section></div>
        </div>
        {isSafari && <div className="modal-note"><AlertCircle size={15} /> O Safari bloqueia sites HTTPS de acessar o programa local. Use Chrome, Edge, Brave ou Firefox, ou abra direto <a href={`${server || DEFAULT_SERVER}/`}>{server || DEFAULT_SERVER}</a>.</div>}
      </div>
    </div>
  );
}
