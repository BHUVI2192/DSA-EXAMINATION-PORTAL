import { useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../services/api';
import { ErrorBox, Spinner } from '../components/ui';

export default function ForgotPassword() {
  const [usn, setUsn] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/auth/forgot-password', { usn: usn.trim() });
      setDone(r.data.message);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="theme-student flex min-h-full items-center justify-center bg-slate-50 p-4">
      <div className="card w-full max-w-md p-6">
        <h1 className="mb-1 text-lg font-semibold text-slate-900">Forgot password</h1>
        <p className="mb-4 text-sm text-slate-500">Enter your USN. If a registered email exists for it, we will send a reset link. If you have no email on file, ask the administrator to reset your password.</p>
        {done ? (
          <div className="rounded-lg border border-emerald-900 bg-emerald-50 p-3 text-sm text-emerald-800">{done}</div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">USN</label>
              <input className="input" value={usn} onChange={(e) => setUsn(e.target.value)} required autoFocus />
            </div>
            <ErrorBox message={error} />
            <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Send reset link</button>
          </form>
        )}
        <div className="mt-4 text-center text-sm"><Link to="/login" className="text-accent-600 hover:underline">Back to sign in</Link></div>
      </div>
    </div>
  );
}
