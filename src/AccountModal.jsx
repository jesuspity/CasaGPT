import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Dialog } from './common.jsx';
import { api, setToken } from './api.js';

/** Cada pessoa troca a própria senha. */
export default function AccountModal({ user, onClose, notify }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (next.length < 6) return setError('A nova senha precisa ter pelo menos 6 caracteres.');
    if (next !== again) return setError('A confirmação não é igual à nova senha.');
    setBusy(true);
    try {
      const data = await api('/auth/password', { method: 'POST', json: { current, next } });
      setToken(data.token);
      notify('Senha alterada. As outras sessões foram encerradas.');
      onClose();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <Dialog title="Minha conta" subtitle={`${user.name} · ${user.username}`} icon={KeyRound} onClose={onClose}>
      <form className="account-form" onSubmit={submit}>
        <label className="field"><span>Senha atual</span><input className="text-input" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} autoFocus /></label>
        <label className="field"><span>Nova senha</span><input className="text-input" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></label>
        <label className="field"><span>Repita a nova senha</span><input className="text-input" type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} /></label>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button className="primary-button" disabled={busy || !current || !next}>Trocar senha</button></div>
      </form>
    </Dialog>
  );
}
