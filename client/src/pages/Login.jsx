import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Code2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errMsg } from '../services/api';
import { ErrorBox, Spinner } from '../components/ui';

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const u = await login(identifier.trim(), password, 'student');
      nav(u.mustChangePassword ? '/change-password' : '/student', { replace: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="theme-student flex min-h-full items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-widest text-accent-600">
            <Code2 className="h-4 w-4" /> DSA Assessment
          </div>
          <h1 className="font-mono text-xl font-medium tracking-tight text-slate-900">Student Sign In</h1>
          <p className="text-sm text-slate-500">Enter your USN and password to access your exam.</p>
        </div>

        <div className="card p-6">
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">USN</label>
              <input
                className="input"
                autoFocus
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. 4PM25CE002"
                required
              />
            </div>
            <div>
              <label className="label">Password</label>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Initial password on first login"
                required
              />
            </div>
            <ErrorBox message={error} />
            <button className="btn-primary w-full" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Sign in
            </button>
          </form>
          <div className="mt-4 text-center text-xs">
            <Link to="/forgot-password" className="text-slate-400 hover:text-accent-400">
              Forgot password?
            </Link>
          </div>
        </div>
        <p className="text-center text-xs text-slate-400">PESITM · Department of CE &amp; CSD</p>
      </div>
    </div>
  );
}
