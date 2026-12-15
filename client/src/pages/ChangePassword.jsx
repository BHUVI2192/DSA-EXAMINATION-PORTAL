import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import api, { errMsg } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ErrorBox, Spinner } from '../components/ui';

export default function ChangePassword() {
  const { user, setUser, logout } = useAuth();
  const nav = useNavigate();
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const forced = user.role === 'student' && user.mustChangePassword;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (pw !== pw2) return setError('New passwords do not match');
    setBusy(true);
    try {
      const r = await api.post('/auth/change-password', { currentPassword: cur, newPassword: pw });
      setUser({ ...user, ...r.data.user, mustChangePassword: false });
      nav('/', { replace: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${user.role === 'admin' ? 'theme-admin' : 'theme-student'} flex min-h-full items-center justify-center bg-slate-50 p-4`}>
      <div className="card w-full max-w-md p-6">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-lg bg-accent-600/20 p-2 text-accent-600"><KeyRound className="h-5 w-5" /></div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">{forced ? 'Create your new password' : 'Change password'}</h1>
            {forced && <p className="text-sm text-slate-500">For security you must replace your initial password before continuing.</p>}
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">{forced ? 'Initial password' : 'Current password'}</label>
            <input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} required autoFocus />
          </div>
          <div>
            <label className="label">New password</label>
            <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} required />
            <p className="mt-1 text-xs text-slate-500">At least 8 characters with a letter and a digit.</p>
          </div>
          <div>
            <label className="label">Confirm new password</label>
            <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
          </div>
          <ErrorBox message={error} />
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Save password</button>
            {forced ? (
              <button type="button" className="btn-secondary" onClick={async () => { await logout(); nav('/login'); }}>Sign out</button>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => nav(-1)}>Cancel</button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
