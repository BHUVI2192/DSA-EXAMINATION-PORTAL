import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../services/api';
import { ErrorBox, Spinner } from '../components/ui';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (pw !== pw2) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api.post('/auth/reset-password', { token, newPassword: pw });
      setDone(true);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="theme-student flex min-h-full items-center justify-center bg-slate-50 p-4">
      <div className="card w-full max-w-md p-6">
        <h1 className="mb-4 text-lg font-semibold text-slate-900">Set a new password</h1>
        {!token ? (
          <ErrorBox message="This reset link is incomplete. Request a new one." />
        ) : done ? (
          <div className="rounded-lg border border-emerald-900 bg-emerald-50 p-3 text-sm text-emerald-800">Password updated. You can now sign in.</div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">New password</label>
              <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} required autoFocus />
              <p className="mt-1 text-xs text-slate-500">At least 8 characters with a letter and a digit.</p>
            </div>
            <div>
              <label className="label">Confirm password</label>
              <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
            </div>
            <ErrorBox message={error} />
            <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Update password</button>
          </form>
        )}
        <div className="mt-4 text-center text-sm"><Link to="/login" className="text-accent-600 hover:underline">Go to sign in</Link></div>
      </div>
    </div>
  );
}
