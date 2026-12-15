import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Mail, Server, XCircle } from 'lucide-react';
import api, { errMsg } from '../../services/api';
import Monitoring from '../../components/Monitoring';
import { ErrorBox, PageLoader, StatusBadge } from '../../components/ui';

export default function AdminDashboard() {
  const [exams, setExams] = useState(null);
  const [sel, setSel] = useState('');
  const [sys, setSys] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/exams').then((r) => {
      setExams(r.data.exams);
      const running = r.data.exams.find((e) => e.status === 'RUNNING') || r.data.exams[0];
      if (running) setSel(running.id);
    }).catch((e) => setError(errMsg(e)));
    api.get('/admin/system').then((r) => setSys(r.data)).catch(() => setSys({ error: true }));
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!exams) return <PageLoader />;

  const j = sys && sys.judge0;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Live monitoring</h1>
          <p className="text-sm text-slate-500">Real-time view of the selected examination.</p>
        </div>
        {exams.length > 0 && (
          <select className="input !w-auto" value={sel} onChange={(e) => setSel(e.target.value)}>
            {exams.map((e) => <option key={e.id} value={e.id}>{e.title} ({e.status})</option>)}
          </select>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="card flex items-center gap-3 p-4">
          <Server className="h-5 w-5 text-slate-500" />
          <div className="flex-1 text-sm">
            <div className="font-medium text-slate-800">Code execution (Judge0)</div>
            <div className="text-xs text-slate-500">{!sys ? 'Checking...' : !j ? 'Status unavailable' : !j.configured ? 'Not configured. Set JUDGE0_URL on the server.' : j.ok === false ? `Not reachable: ${j.error || 'error'}` : 'Reachable'}</div>
          </div>
          {sys && j && (j.configured && j.ok !== false ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <XCircle className="h-5 w-5 text-red-400" />)}
        </div>
        <div className="card flex items-center gap-3 p-4">
          <Mail className="h-5 w-5 text-slate-500" />
          <div className="flex-1 text-sm">
            <div className="font-medium text-slate-800">Password-reset email (SMTP)</div>
            <div className="text-xs text-slate-500">{!sys ? 'Checking...' : sys.smtpConfigured ? 'Configured (not verified until a reset email is sent)' : 'Not configured. Admins can still reset passwords manually.'}</div>
          </div>
          {sys && !sys.error && (sys.smtpConfigured ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <XCircle className="h-5 w-5 text-amber-400" />)}
        </div>
      </div>

      {exams.length === 0 ? (
        <div className="card p-8 text-center text-slate-500">No examinations yet. <Link className="text-accent-600 underline" to="/admin/exams">Create one</Link>.</div>
      ) : (
        sel && (
          <div>
            <div className="mb-3 flex items-center gap-3">
              <StatusBadge status={(exams.find((e) => e.id === sel) || {}).status} />
              <Link className="text-sm text-accent-600 hover:underline" to={`/admin/exams/${sel}`}>Manage examination</Link>
            </div>
            <Monitoring key={sel} examId={sel} />
          </div>
        )
      )}
    </div>
  );
}
