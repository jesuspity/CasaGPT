import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, LoaderCircle, LogIn, Lock, Sparkles, User } from 'lucide-react';
import { api, setToken, IS_HOSTED, getServer } from './api.js';

export default function LoginScreen({ onLogin, message }) {
  const [username, setUsername] = useState(() => { try { return localStorage.getItem('casa-gpt-last-user') || ''; } catch { return ''; } });
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/auth/login', { method: 'POST', json: { username: username.trim(), password } });
      setToken(data.token);
      try { localStorage.setItem('casa-gpt-last-user', username.trim()); } catch { /* ignore */ }
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="connect-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="welcome-orb"><Sparkles size={27} /></div>
        <div className="eyebrow">CASA GPT</div>
        <h1>Entrar</h1>
        <p>{IS_HOSTED ? `Programa local em ${getServer()}` : 'Use seu usuário e senha para acessar.'}</p>
        {(error || message) && <div className="login-error"><AlertCircle size={15} /> {error || message}</div>}
        <label className="login-field">
          <User size={16} />
          <input autoFocus={!username} autoComplete="username" placeholder="Usuário" value={username} onChange={e => setUsername(e.target.value)} />
        </label>
        <label className="login-field">
          <Lock size={16} />
          <input autoFocus={Boolean(username)} type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Senha" value={password} onChange={e => setPassword(e.target.value)} />
          <button type="button" className="icon-button small" onClick={() => setShow(s => !s)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
        </label>
        <button className="primary-button login-submit" type="submit" disabled={busy || !username.trim() || !password}>
          {busy ? <LoaderCircle size={15} className="spin" /> : <LogIn size={15} />} Entrar
        </button>
        <small className="login-hint">Usuários e senhas ficam no arquivo <code>users.json</code> na pasta do programa.</small>
      </form>
    </div>
  );
}
