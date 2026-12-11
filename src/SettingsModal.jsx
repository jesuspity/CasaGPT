import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bug, Copy, Globe, AlertCircle, Check, ChevronDown, ChevronRight, ExternalLink, Info, KeyRound, LoaderCircle,
  BarChart3, CalendarClock, Plug, Plus, Save, Settings2, SlidersHorizontal, Trash2, X, LogIn, Users
} from 'lucide-react';
import { api } from './api.js';
import UsersPanel from './UsersPanel.jsx';
import ConnectorsPanel from './ConnectorsPanel.jsx';
import UsagePanel from './UsagePanel.jsx';
import SchedulesPanel from './SchedulesPanel.jsx';
import ErrorLogPanel from './ErrorLogPanel.jsx';

// Login da conta do ChatGPT (assinatura) pelo Codex oficial da OpenAI: código de dispositivo ou navegador deste computador.
function ChatGPTAccount() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  // A cada tentativa (mesmo com erro) o contador muda, para a espera nunca travar.
  const load = useCallback((force = false) => api(`/chatgpt${force ? '?force=1' : ''}`).then(setInfo).catch(e => setError(e.message)).finally(() => setTick(t => t + 1)), []);
  useEffect(() => { load(); }, [load]);
  const waiting = info?.login?.status === 'starting' || info?.login?.status === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => load(info?.login?.status === 'waiting'), 2500);
    return () => clearTimeout(timer);
  }, [info, tick, waiting, load]);

  async function start(method = 'device') {
    setError('');
    try { const { login } = await api('/chatgpt/login', { method: 'POST', json: { method } }); setInfo(prev => ({ ...prev, login })); }
    catch (e) { setError(e.message); }
  }
  const browserButton = (
    <button className="secondary-button" onClick={() => start('browser')} title="Abre a página de login da OpenAI; o retorno vai para este computador (127.0.0.1:1455), então só funciona num navegador deste computador.">
      <Globe size={13} /> Entrar pelo navegador (neste computador)
    </button>
  );
  async function cancel() {
    try { const { login } = await api('/chatgpt/cancel', { method: 'POST' }); setInfo(prev => ({ ...prev, login })); }
    catch (e) { setError(e.message); }
  }

  if (!info) return <div className="chatgpt-account"><LoaderCircle size={14} className="spin" /> Verificando a conta…{error && ` ${error}`}</div>;
  const { status, login } = info;
  return (
    <div className={`chatgpt-account ${status.loggedIn ? 'ok' : ''}`}>
      {!status.installed && <div><AlertCircle size={14} /> O Codex (ponte oficial da OpenAI) não está instalado. Rode <code>npm install</code> na pasta do programa.</div>}
      {status.installed && status.loggedIn && !waiting && (
        <div className="chatgpt-line"><Check size={15} /> <span>Conectado com a sua conta {status.method ? `(${status.method})` : ''}. Os modelos do ChatGPT aparecem na lista.</span>
          <button className="secondary-button" onClick={() => start()}><LogIn size={13} /> Trocar de conta</button></div>
      )}
      {status.installed && !status.loggedIn && !waiting && (
        <div className="chatgpt-line"><AlertCircle size={15} /> <span>Não conectado.</span>
          <button className="primary-button" onClick={() => start()}><LogIn size={14} /> Entrar com o ChatGPT</button>
          {browserButton}</div>
      )}
      {waiting && (
        <div className="chatgpt-device">
          {login.status === 'starting' ? <div><LoaderCircle size={14} className="spin" /> {login.method === 'browser' ? 'Preparando o login…' : 'Gerando o código de acesso…'}</div> : login.method === 'browser' ? (
            <>
              <div>1. Neste computador, abra <a href={login.url} target="_blank" rel="noreferrer">a página de login da OpenAI</a> (pode ter aberto sozinha) e entre na sua conta do ChatGPT.</div>
              <div>2. Ao terminar, a página avisa que o login deu certo e esta tela atualiza sozinha.</div>
              <div className="muted-line"><LoaderCircle size={13} className="spin" /> Aguardando a confirmação… <button className="link-button" onClick={cancel}>cancelar</button></div>
            </>
          ) : (
            <>
              <div>1. Abra <a href={login.url} target="_blank" rel="noreferrer">{login.url}</a> e entre na sua conta do ChatGPT.</div>
              <div>2. Digite este código: <strong className="device-code">{login.code}</strong> <button className="link-button" onClick={() => navigator.clipboard.writeText(login.code)}><Copy size={12} /> copiar</button></div>
              <div className="muted-line"><LoaderCircle size={13} className="spin" /> Aguardando a confirmação… <button className="link-button" onClick={cancel}>cancelar</button></div>
            </>
          )}
        </div>
      )}
      {login?.status === 'error' && <div className="chatgpt-err"><AlertCircle size={13} /> {login.error}</div>}
      {login?.status === 'error' && login.hint === 'device-auth-disabled' && !waiting && (
        <div className="chatgpt-help">
          <div><strong>Como resolver (escolha um):</strong></div>
          <div>• De qualquer lugar: abra as <a href="https://chatgpt.com/#settings/Security" target="_blank" rel="noreferrer">configurações de segurança do ChatGPT <ExternalLink size={11} /></a>, ative <em>login com código de dispositivo para o Codex</em> e clique em <strong>Entrar com o ChatGPT</strong> de novo.</div>
          <div>• Neste computador: entre pelo navegador, sem mudar nada na conta. {status.loggedIn && browserButton}</div>
        </div>
      )}
      {error && <div className="chatgpt-err"><AlertCircle size={13} /> {error}</div>}
    </div>
  );
}

function ProviderCard({ provider, statusInfo, keyRefs, onChange, onRemove, preset }) {
  const [expanded, setExpanded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);
  const keyMode = provider.apiKey && provider.apiKey !== '' ? 'manual' : 'ref';

  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      setTest(await api('/providers/test', { method: 'POST', json: provider }));
    } catch (error) {
      setTest({ ok: false, error: error.message });
    } finally {
      setTesting(false);
    }
  }

  const statusLabel = !provider.enabled
    ? <span className="pill muted">Desativado</span>
    : statusInfo
      ? statusInfo.ok
        ? <span className="pill ok">{statusInfo.count} modelos</span>
        : <span className="pill err" title={statusInfo.error}>Erro</span>
      : <span className="pill muted">Não verificado</span>;

  return (
    <div className={`provider-card ${provider.enabled ? 'enabled' : ''}`}>
      <div className="provider-head">
        <button className="provider-expand" onClick={() => setExpanded(e => !e)} aria-label="Detalhes">
          {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        <div className="provider-title" onClick={() => setExpanded(e => !e)}>
          <strong>{provider.name}</strong>
          <small>{provider.type === 'chatgpt' ? 'login da sua conta, sem chave de API' : provider.keySource === 'apis.json' && !provider.hasOwnKey ? `chave de apis.json (${provider.keyRef}) ${provider.keyPreview}` : provider.hasOwnKey || keyMode === 'manual' ? `chave manual ${provider.keyPreview || ''}` : (/127\.0\.0\.1|localhost/.test(provider.baseURL) ? 'local, sem chave' : 'sem chave')}</small>
        </div>
        {statusLabel}
        <label className="switch" title={provider.enabled ? 'Desativar' : 'Ativar'}>
          <input type="checkbox" checked={provider.enabled} onChange={e => onChange({ enabled: e.target.checked })} />
          <span />
        </label>
      </div>
      {provider.enabled && statusInfo && !statusInfo.ok && <div className="provider-error"><AlertCircle size={13} /> {statusInfo.error}</div>}
      {expanded && provider.type === 'chatgpt' && (
        <div className="provider-body">
          {preset?.note && <div className="provider-note"><Info size={13} /> {preset.note}</div>}
          <ChatGPTAccount />
          <label className="field"><span>Filtrar modelos (palavras separadas por vírgula)</span><input value={provider.modelFilter} onChange={e => onChange({ modelFilter: e.target.value })} placeholder="ex.: sol, astra" /></label>
          <div className="provider-actions">
            <button className="danger-link" onClick={onRemove}><Trash2 size={13} /> Remover</button>
            <span className="spacer" />
            <button className="secondary-button" onClick={runTest} disabled={testing}>{testing ? <LoaderCircle size={14} className="spin" /> : <Plug size={14} />} Testar conexão</button>
          </div>
          {test && (
            <div className={`test-result ${test.ok ? 'ok' : 'err'}`}>
              {test.ok ? <><Check size={13} /> Conectado · {test.count} modelos{test.sample?.length ? `: ${test.sample.join(', ')}` : ''}</> : <><AlertCircle size={13} /> {test.error}</>}
            </div>
          )}
        </div>
      )}
      {expanded && provider.type !== 'chatgpt' && (
        <div className="provider-body">
          {preset?.note && <div className="provider-note"><Info size={13} /> {preset.note}</div>}
          <div className="field-row">
            <label className="field"><span>Nome</span><input value={provider.name} onChange={e => onChange({ name: e.target.value })} /></label>
            <label className="field"><span>ID interno</span><input value={provider.id} disabled /></label>
          </div>
          <label className="field"><span>URL base (compatível com OpenAI)</span><input value={provider.baseURL} onChange={e => onChange({ baseURL: e.target.value })} placeholder="https://api.exemplo.com/v1" /></label>
          <div className="field">
            <span>Chave de API</span>
            <div className="key-mode">
              <label><input type="radio" checked={keyMode === 'ref'} onChange={() => onChange({ apiKey: '' })} /> Ler do arquivo apis.json</label>
              <label><input type="radio" checked={keyMode === 'manual'} onChange={() => onChange({ apiKey: provider.hasOwnKey ? '__keep__' : ' ' })} /> Digitar a chave</label>
            </div>
            {keyMode === 'ref' ? (
              <select value={provider.keyRef} onChange={e => onChange({ keyRef: e.target.value })}>
                <option value="">— sem chave —</option>
                {keyRefs.map(ref => <option key={ref} value={ref}>{ref}</option>)}
                {provider.keyRef && !keyRefs.includes(provider.keyRef) && <option value={provider.keyRef}>{provider.keyRef} (não encontrado)</option>}
              </select>
            ) : (
              <input type="password" autoComplete="off" placeholder={provider.hasOwnKey ? 'Chave salva — digite para substituir' : 'Cole a chave aqui'}
                value={provider.apiKey === '__keep__' ? '' : provider.apiKey.trim()}
                onChange={e => onChange({ apiKey: e.target.value || (provider.hasOwnKey ? '__keep__' : ' ') })} />
            )}
          </div>
          <div className="field-row">
            <label className="field"><span>Filtrar modelos (palavras separadas por vírgula)</span><input value={provider.modelFilter} onChange={e => onChange({ modelFilter: e.target.value })} placeholder="ex.: gemini, llama" /></label>
            <label className="field"><span>Modelos extras (IDs manuais)</span><input value={provider.extraModels} onChange={e => onChange({ extraModels: e.target.value })} placeholder="ex.: meu-modelo-1, outro" /></label>
          </div>
          <label className="check-line"><input type="checkbox" checked={provider.freeOnly} onChange={e => onChange({ freeOnly: e.target.checked })} /> Mostrar somente modelos gratuitos (quando o provedor informa preço, ex.: OpenRouter)</label>
          <div className="provider-actions">
            {preset?.docs && <a href={preset.docs} target="_blank" rel="noreferrer" className="link-button"><ExternalLink size={13} /> Obter chave</a>}
            <button className="danger-link" onClick={onRemove}><Trash2 size={13} /> Remover</button>
            <span className="spacer" />
            <button className="secondary-button" onClick={runTest} disabled={testing}>{testing ? <LoaderCircle size={14} className="spin" /> : <Plug size={14} />} Testar conexão</button>
          </div>
          {test && (
            <div className={`test-result ${test.ok ? 'ok' : 'err'}`}>
              {test.ok
                ? <><Check size={13} /> Conectado em {test.ms} ms · {test.count} modelos{test.sample?.length ? `: ${test.sample.join(', ')}${test.count > test.sample.length ? '…' : ''}` : ''}</>
                : <><AlertCircle size={13} /> {test.error}</>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RemoteAccess({ notify }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => api('/remote').then(setState).catch(error => notify(error.message)).finally(() => setTick(t => t + 1)), [notify]);
  useEffect(() => { load(); }, [load]);
  // Enquanto o túnel conecta, atualiza a cada 2 s.
  useEffect(() => {
    if (state?.status !== 'starting') return;
    const timer = setTimeout(load, 2000);
    return () => clearTimeout(timer);
  }, [state, tick, load]);

  async function toggle(enabled) {
    if (enabled && !window.confirm('O Casa GPT ficará acessível pela internet, protegido pelo login. Confirme que trocou as senhas padrão no users.json. Ativar?')) return;
    setBusy(true);
    try { setState(await api('/remote', { method: 'POST', json: { enabled } })); }
    catch (error) { notify(error.message); }
    finally { setBusy(false); }
  }

  const on = state && state.status !== 'off';
  return (
    <div className={`remote-card ${state?.status === 'on' ? 'on' : ''}`}>
      <div className="remote-head">
        <Globe size={18} />
        <div><strong>Acesso de qualquer lugar</strong><small>Cria um endereço HTTPS público (Cloudflare) que leva a este programa. Funciona no celular e em outros computadores, protegido pelo login.</small></div>
        <label className="switch"><input type="checkbox" checked={Boolean(on)} disabled={busy || !state} onChange={e => toggle(e.target.checked)} /><span /></label>
      </div>
      {state?.status === 'starting' && <div className="remote-line"><LoaderCircle size={14} className="spin" /> Conectando ao Cloudflare…{state.error ? ` ${state.error}` : ''}</div>}
      {state?.status === 'error' && <div className="remote-line err"><AlertCircle size={14} /> {state.error}</div>}
      {state?.status === 'on' && (
        <div className="remote-url">
          <a href={state.url} target="_blank" rel="noreferrer">{state.url}</a>
          <button className="secondary-button" onClick={() => navigator.clipboard.writeText(state.url).then(() => notify('Endereço copiado.'))}><Copy size={13} /> Copiar</button>
        </div>
      )}
      <small className="remote-note">O endereço muda quando o programa reinicia (ele também fica salvo em <code>data/endereco-publico.txt</code>). O computador precisa estar ligado, sem dormir, com o programa aberto. Contas com senha padrão não entram de fora.</small>
    </div>
  );
}

export default function SettingsModal({ onClose, onSaved, status, notify, models, user, onConnectorsChanged, onOpenChat }) {
  const [tab, setTab] = useState(user.admin ? 'providers' : 'usage');
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!user.admin) return;
    api('/settings').then(setSettings).catch(error => notify(error.message));
  }, [notify]);

  const statusById = useMemo(() => Object.fromEntries((status.providers || []).map(p => [p.id, p])), [status.providers]);

  function patch(next) {
    setSettings(s => ({ ...s, ...next }));
    setDirty(true);
  }

  function patchProvider(id, next) {
    setSettings(s => ({ ...s, providers: s.providers.map(p => p.id === id ? { ...p, ...next } : p) }));
    setDirty(true);
  }

  function addProvider() {
    if (!adding) return;
    const preset = settings.presets.find(p => p.id === adding);
    let id = preset ? preset.id : 'custom';
    let n = 2;
    while (settings.providers.some(p => p.id === id)) id = `${preset ? preset.id : 'custom'}-${n++}`;
    const provider = {
      id, name: preset ? preset.name : 'Provedor personalizado', baseURL: preset?.baseURL || 'https://', apiKey: preset?.keyRef ? '' : ' ',
      keyRef: preset?.keyRef || '', enabled: true, freeOnly: Boolean(preset?.freeOnly), modelFilter: '', extraModels: '', headers: preset?.headers || {},
      ...(preset?.type ? { type: preset.type, apiKey: '' } : {})
    };
    patch({ providers: [...settings.providers, provider] });
    setAdding('');
  }

  async function save() {
    setSaving(true);
    try {
      const body = {
        apisFile: settings.apisFile,
        systemPrompt: settings.systemPrompt,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        historyLimit: settings.historyLimit,
        agentCommands: settings.agentCommands !== false,
        agentNetwork: settings.agentNetwork !== false,
        ttsProviderId: settings.ttsProviderId || '',
        ttsModel: settings.ttsModel || '',
        ttsVoice: settings.ttsVoice || '',
        imageProviderId: settings.imageProviderId || '',
        imageModel: settings.imageModel || '',
        defaultModel: settings.defaultModel,
        allowedOrigins: String(settings.allowedOriginsText ?? (settings.allowedOrigins || []).join('\n')),
        providers: settings.providers.map(p => ({ ...p, apiKey: p.apiKey === '__keep__' ? '__keep__' : String(p.apiKey || '').trim() }))
      };
      const saved = await api('/settings', { method: 'PUT', json: body });
      setSettings(saved);
      setDirty(false);
      notify('Configurações salvas.');
      await onSaved();
    } catch (error) {
      notify(error.message);
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (dirty && !window.confirm('Há alterações não salvas. Fechar mesmo assim?')) return;
    onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="settings-modal">
        <div className="settings-header">
          <div className="modal-icon"><Settings2 size={18} /></div>
          <div><h2>Configurações</h2><small>Provedores de IA, chaves e comportamento do assistente</small></div>
          <button className="icon-button" onClick={close} aria-label="Fechar"><X size={18} /></button>
        </div>
        <div className="settings-tabs">
          {user.admin && <button className={tab === 'providers' ? 'active' : ''} onClick={() => setTab('providers')}><KeyRound size={14} /> Provedores</button>}
          {user.admin && <button className={tab === 'general' ? 'active' : ''} onClick={() => setTab('general')}><SlidersHorizontal size={14} /> Geral</button>}
          {user.admin && <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}><Users size={14} /> Usuários</button>}
          <button className={tab === 'usage' ? 'active' : ''} onClick={() => setTab('usage')}><BarChart3 size={14} /> Uso</button>
          <button className={tab === 'schedules' ? 'active' : ''} onClick={() => setTab('schedules')}><CalendarClock size={14} /> Agendamentos</button>
          {user.admin && <button className={tab === 'connectors' ? 'active' : ''} onClick={() => setTab('connectors')}><Plug size={14} /> Conectores</button>}
          {user.admin && <button className={tab === 'errors' ? 'active' : ''} onClick={() => setTab('errors')}><Bug size={14} /> Erros</button>}
          {user.admin && <button className={tab === 'about' ? 'active' : ''} onClick={() => setTab('about')}><Info size={14} /> Sobre</button>}
        </div>
        <div className="settings-body">
          {tab === 'users' ? <UsersPanel me={user} notify={notify} /> : tab === 'usage' ? <UsagePanel user={user} notify={notify} /> : tab === 'schedules' ? <SchedulesPanel models={models} notify={notify} onOpenChat={onOpenChat} /> : tab === 'connectors' ? <ConnectorsPanel notify={notify} onChanged={onConnectorsChanged} /> : tab === 'errors' ? <ErrorLogPanel notify={notify} /> : !settings ? <div className="settings-loading"><LoaderCircle size={18} className="spin" /> Carregando…</div> : tab === 'providers' ? (
            <>
              <div className={`apis-file-banner ${settings.apisFileFound ? 'ok' : 'err'}`}>
                {settings.apisFileFound ? <Check size={14} /> : <AlertCircle size={14} />}
                <span>{settings.apisFileFound ? 'Arquivo de chaves encontrado' : 'Arquivo de chaves não encontrado'}: <code>{settings.apisFile}</code></span>
                <button className="link-button" onClick={() => setTab('general')}>Alterar</button>
              </div>
              <div className="provider-list">
                {settings.providers.map(provider => (
                  <ProviderCard key={provider.id} provider={provider} statusInfo={statusById[provider.id]} keyRefs={settings.apisFileKeys}
                    preset={settings.presets.find(p => p.id === provider.id.replace(/-\d+$/, ''))}
                    onChange={next => patchProvider(provider.id, next)}
                    onRemove={() => { if (window.confirm(`Remover ${provider.name}?`)) patch({ providers: settings.providers.filter(p => p.id !== provider.id) }); }} />
                ))}
              </div>
              <div className="add-provider">
                <select value={adding} onChange={e => setAdding(e.target.value)}>
                  <option value="">Adicionar provedor…</option>
                  {settings.presets.filter(p => !settings.providers.some(x => x.id === p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value="__custom">Personalizado (qualquer API compatível com OpenAI)</option>
                </select>
                <button className="secondary-button" onClick={addProvider} disabled={!adding}><Plus size={14} /> Adicionar</button>
              </div>
            </>
          ) : tab === 'general' ? (
            <div className="general-form">
              <RemoteAccess notify={notify} />
              <div className="agent-settings">
                <div className="agent-settings-head"><strong>Modo Agente</strong><small>A IA trabalha numa pasta exclusiva de cada conversa (fica em <code>~/.casagpt/workspaces</code>). Liberado para administradores e para quem tiver <code>"agente": true</code> no users.json.</small></div>
                <label className="check-line"><input type="checkbox" checked={settings.agentCommands !== false} onChange={e => patch({ agentCommands: e.target.checked })} /><span><strong>Executar comandos e programas</strong><small>Python, Node, npm, git… dentro de um sandbox do macOS: só escreve na pasta da conversa, não lê suas outras pastas, não abre apps e não acessa serviços locais.</small></span></label>
                <label className="check-line"><input type="checkbox" checked={settings.agentNetwork !== false} onChange={e => patch({ agentNetwork: e.target.checked })} /><span><strong>Acesso à internet</strong><small>Permite instalar pacotes (pip, npm) e baixar arquivos. Endereços da sua rede local continuam bloqueados.</small></span></label>
              </div>
              <div className="agent-settings">
                <div className="agent-settings-head"><strong>Voz neural (respostas faladas)</strong><small>Voz bem mais natural que a do navegador, por um provedor com chave de API que aceite <code>/audio/speech</code> (formato OpenAI): OpenAI com <code>gpt-4o-mini-tts</code> (a melhor; aceita tom e fala português do Brasil) ou <code>tts-1</code>, vozes como <code>nova</code>, <code>coral</code>, <code>alloy</code>, <code>onyx</code>. O texto das respostas é enviado ao provedor para virar áudio. Cada pessoa escolhe o motor em Personalização → Voz.</small></div>
                <div className="field-row three">
                  <label className="field"><span>Provedor</span>
                    <select value={settings.ttsProviderId || ''} onChange={e => patch({ ttsProviderId: e.target.value })}>
                      <option value="">— desligado —</option>
                      {settings.providers.filter(p => p.type !== 'chatgpt').map(p => <option key={p.id} value={p.id}>{p.name}{p.keySource || p.noKey ? '' : ' (sem chave)'}</option>)}
                    </select>
                  </label>
                  <label className="field"><span>Modelo de voz</span><input value={settings.ttsModel || ''} onChange={e => patch({ ttsModel: e.target.value })} placeholder="gpt-4o-mini-tts" /></label>
                  <label className="field"><span>Voz</span><input value={settings.ttsVoice || ''} onChange={e => patch({ ttsVoice: e.target.value })} placeholder="nova" /></label>
                </div>
              </div>
              <div className="agent-settings">
                <div className="agent-settings-head"><strong>Geração de imagens</strong><small>Para o comando <code>/imagem descrição</code>. Precisa de um provedor com chave de API que aceite <code>/images/generations</code> (formato OpenAI), como OpenAI (<code>gpt-image-1</code>), Together (<code>black-forest-labs/FLUX.1-schnell</code>) ou Google (<code>imagen-3.0-generate-002</code>). O ChatGPT pela conta não serve para isso.</small></div>
                <div className="field-row">
                  <label className="field"><span>Provedor</span>
                    <select value={settings.imageProviderId || ''} onChange={e => patch({ imageProviderId: e.target.value })}>
                      <option value="">— desligado —</option>
                      {settings.providers.filter(p => p.type !== 'chatgpt').map(p => <option key={p.id} value={p.id}>{p.name}{p.keySource || p.noKey ? '' : ' (sem chave)'}</option>)}
                    </select>
                  </label>
                  <label className="field"><span>Modelo de imagem</span><input value={settings.imageModel || ''} onChange={e => patch({ imageModel: e.target.value })} placeholder="gpt-image-1" /></label>
                </div>
              </div>
              <label className="field"><span>Arquivo de chaves (apis.json)</span><input value={settings.apisFile} onChange={e => patch({ apisFile: e.target.value })} /><small>Caminho completo do JSON com suas chaves. Os provedores leem a chave por referência, ex.: <code>openrouter.api_key</code>. As chaves nunca são enviadas ao navegador.</small></label>
              <label className="field"><span>Modelo padrão para novas conversas</span>
                <select value={settings.defaultModel} onChange={e => patch({ defaultModel: e.target.value })}>
                  <option value="">— último usado —</option>
                  {models.map(m => <option key={m.key} value={m.key}>{m.providerName} · {m.name}</option>)}
                </select>
              </label>
              <label className="field"><span>Sites autorizados a usar este programa</span>
                <textarea rows={3} value={settings.allowedOriginsText ?? (settings.allowedOrigins || []).join('\n')} onChange={e => patch({ allowedOriginsText: e.target.value })} placeholder="https://meu-dominio.com" />
                <small>Já autorizados sempre: {(status.builtinOrigins || []).join(', ')}. Adicione outros endereços (um por linha) só se você hospedar a interface em outro lugar.</small>
              </label>
              <label className="field"><span>Instruções do sistema (prompt)</span><textarea rows={6} value={settings.systemPrompt} onChange={e => patch({ systemPrompt: e.target.value })} /></label>
              <div className="field-row three">
                <label className="field"><span>Temperatura: {Number(settings.temperature).toFixed(1)}</span><input type="range" min="0" max="2" step="0.1" value={settings.temperature} onChange={e => patch({ temperature: Number(e.target.value) })} /></label>
                <label className="field"><span>Máx. tokens na resposta (0 = automático)</span><input type="number" min="0" value={settings.maxTokens} onChange={e => patch({ maxTokens: e.target.value })} /></label>
                <label className="field"><span>Mensagens de histórico enviadas</span><input type="number" min="2" max="200" value={settings.historyLimit} onChange={e => patch({ historyLimit: e.target.value })} /></label>
              </div>
            </div>
          ) : (
            <div className="about">
              <h3>Casa GPT {status.version}</h3>
              <p>Interface local de chat que conversa diretamente com provedores de IA compatíveis com a API da OpenAI. Conversas, anexos e configurações ficam na pasta <code>data/</code> do projeto, no seu computador.</p>
              <ul>
                <li><strong>FreeLLM API</strong> — roteador local gratuito (precisa estar aberto).</li>
                <li><strong>OpenRouter</strong>, <strong>Groq</strong>, <strong>Google AI Studio</strong>, <strong>FreeModel</strong> — serviços em nuvem com chave.</li>
                <li><strong>Ollama</strong> — modelos rodando localmente.</li>
                <li>OpenAI, Anthropic, DeepSeek, Mistral, Cerebras, Together, xAI ou qualquer endpoint compatível — adicione em Provedores.</li>
              </ul>
              <p className="muted">O uso de cada provedor segue as regras, limites e eventuais custos do próprio serviço.</p>
            </div>
          )}
        </div>
        {!['users', 'connectors', 'usage', 'schedules', 'errors'].includes(tab) && <div className="settings-footer">
          <span className="muted">{dirty ? 'Alterações não salvas' : 'Tudo salvo'}</span>
          <button className="secondary-button" onClick={close}>Fechar</button>
          <button className="primary-button" onClick={save} disabled={saving || !dirty}>{saving ? <LoaderCircle size={14} className="spin" /> : <Save size={14} />} Salvar</button>
        </div>}
      </div>
    </div>
  );
}
