import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, KeyRound, Plus, Upload } from 'lucide-react';
import api, { errMsg } from '../../services/api';
import { Badge, ConfirmDialog, EmptyState, ErrorBox, Field, Modal, PageLoader, Spinner, StatusBadge, useToast } from '../../components/ui';
import { credentialsCsv, downloadText, fmtDateTime, timeAgo } from '../../utils/format';

function CredentialsBox({ creds, onClose, title = 'Credentials' }) {
  const rows = Array.isArray(creds) ? creds : [creds];
  return (
    <Modal open onClose={onClose} title={title} wide footer={
      <>
        {rows.length > 0 && <button className="btn-secondary" onClick={() => downloadText('student-credentials.csv', credentialsCsv(rows))}><Download className="h-4 w-4" /> Download CSV</button>}
        <button className="btn-primary" onClick={onClose}>Done</button>
      </>
    }>
      <div className="mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">
        These initial passwords are shown only once and are never stored in plain text. Download or copy them now. Students must change them at first login.
      </div>
      <div className="max-h-80 overflow-y-auto">
        <table className="min-w-full">
          <thead><tr><th className="th">Name</th><th className="th">USN</th><th className="th">Initial password</th></tr></thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((r) => <tr key={r.usn}><td className="td">{r.name || ''}</td><td className="td font-mono text-xs">{r.usn}</td><td className="td font-mono text-xs">{r.password}</td></tr>)}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function StudentDetail({ id, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/students/${id}`).then((r) => setD(r.data)).catch((e) => setError(errMsg(e))); }, [id]);
  return (
    <Modal open onClose={onClose} title={d ? `${d.student.name} (${d.student.usn})` : 'Student'} wide>
      {error && <ErrorBox message={error} />}
      {!d && !error && <PageLoader />}
      {d && (
        <div className="space-y-5 text-sm">
          <div className="grid gap-2 sm:grid-cols-3">
            <Info label="Email" value={d.student.email || '-'} />
            <Info label="Logins" value={d.student.loginCount} />
            <Info label="Last login" value={d.student.lastLoginAt ? fmtDateTime(d.student.lastLoginAt) : 'never'} />
          </div>
          <div>
            <h4 className="mb-2 font-medium text-slate-900">Performance</h4>
            {d.performance.length === 0 ? <p className="text-slate-500">No examination attempts.</p> : (
              <table className="min-w-full"><thead><tr>{['Examination', 'Status', 'Marks', 'Result', 'Violations'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {d.performance.map((p) => (
                    <tr key={p.examId}><td className="td">{p.examTitle}</td><td className="td"><StatusBadge status={p.status} /></td>
                      <td className="td">{p.summary ? `${p.summary.marks} / ${p.summary.maxMarks}` : '-'}</td>
                      <td className="td">{p.summary ? `${p.summary.solved} solved, ${p.summary.pct}%` : '-'}</td><td className="td">{p.violations}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div>
            <h4 className="mb-2 font-medium text-slate-900">Login activity</h4>
            <div className="max-h-48 overflow-y-auto">
              <table className="min-w-full"><thead><tr><th className="th">Time</th><th className="th">Event</th><th className="th">IP</th></tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {d.loginActivity.length === 0 && <tr><td colSpan={3} className="td text-slate-500">No activity</td></tr>}
                  {d.loginActivity.map((l) => <tr key={l.id}><td className="td whitespace-nowrap text-xs">{fmtDateTime(l.createdAt)}</td><td className="td">{l.action.replace(/_/g, ' ')}</td><td className="td font-mono text-xs">{l.ip || '-'}</td></tr>)}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
const Info = ({ label, value }) => (<div className="rounded-lg bg-slate-100 p-2.5"><div className="text-xs uppercase text-slate-500">{label}</div><div className="text-slate-800">{value}</div></div>);

export default function Students() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(false);
  const [form, setForm] = useState({ name: '', usn: '', email: '', password: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [creds, setCreds] = useState(null);
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null); // {type,row}
  const [importRes, setImportRes] = useState(null);
  const file = useRef();

  const load = useCallback(async () => {
    try {
      const r = await api.get('/students');
      setData(r.data);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const create = async (e) => {
    e.preventDefault();
    setFormErr('');
    setBusy(true);
    try {
      const body = { name: form.name, usn: form.usn };
      if (form.email) body.email = form.email;
      if (form.password) body.password = form.password;
      const r = await api.post('/students', body);
      setAdd(false);
      setForm({ name: '', usn: '', email: '', password: '' });
      setCreds({ ...r.data.credentials, name: r.data.student.name });
      load();
    } catch (err) {
      setFormErr(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    setBusy(true);
    try {
      const r = await api.post('/students/import', fd);
      setImportRes(r.data);
      load();
    } catch (err) {
      toast(errMsg(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const doConfirm = async () => {
    setBusy(true);
    try {
      const { type, row } = confirm;
      if (type === 'reset') {
        const r = await api.post(`/students/${row.id}/reset-password`, {});
        setCreds({ ...r.data.credentials, name: row.name });
      } else {
        await api.patch(`/students/${row.id}`, { isActive: !row.isActive });
        toast(row.isActive ? 'Student deactivated' : 'Student activated', 'success');
      }
      setConfirm(null);
      load();
    } catch (err) {
      toast(errMsg(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <PageLoader />;
  const list = data.students.filter((s) => !q || `${s.name} ${s.usn} ${s.email || ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Students</h1>
          <p className="text-sm text-slate-500">{data.students.length} registered{data.exam ? `. Status column shows: ${data.exam.title}` : ''}</p>
        </div>
        <div className="flex gap-2">
          <input ref={file} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={importFile} />
          <button className="btn-secondary" onClick={() => file.current.click()} disabled={busy}><Upload className="h-4 w-4" /> Import CSV / Excel</button>
          <button className="btn-primary" onClick={() => setAdd(true)}><Plus className="h-4 w-4" /> Add student</button>
        </div>
      </div>
      <p className="text-xs text-slate-500">Import columns: <span className="font-mono">name, usn, password, email</span> (password and email optional; a random initial password is generated when blank).</p>
      <input className="input !w-72" placeholder="Search name, USN, email" value={q} onChange={(e) => setQ(e.target.value)} />

      <div className="card overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b border-slate-200"><tr>{['USN', 'Name', 'Email', 'Account', 'Online', 'Exam status', 'Violations', 'Last login', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">
            {list.length === 0 && <tr><td colSpan={9}><EmptyState title="No students found" /></td></tr>}
            {list.map((s) => (
              <tr key={s.id} className="hover:bg-slate-100">
                <td className="td font-mono text-xs">{s.usn}</td>
                <td className="td">{s.name}</td>
                <td className="td text-xs text-slate-500">{s.email || '-'}</td>
                <td className="td">{s.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Deactivated</Badge>}{s.mustChangePassword && <span className="ml-1 text-[10px] text-amber-400">pwd pending</span>}</td>
                <td className="td"><span className={`inline-block h-2.5 w-2.5 rounded-full ${s.online ? 'bg-emerald-400' : 'bg-slate-600'}`} /></td>
                <td className="td">{s.examStatus ? <StatusBadge status={s.examStatus} /> : <span className="text-slate-600">-</span>}</td>
                <td className="td">{s.violations || 0}</td>
                <td className="td whitespace-nowrap text-xs text-slate-500">{timeAgo(s.lastLoginAt)}</td>
                <td className="td whitespace-nowrap">
                  <div className="flex gap-1">
                    <button className="btn-ghost btn-sm" title="Details" onClick={() => setDetail(s.id)}><Eye className="h-4 w-4" /></button>
                    <button className="btn-ghost btn-sm" title="Reset password" onClick={() => setConfirm({ type: 'reset', row: s })}><KeyRound className="h-4 w-4" /></button>
                    <button className="btn-ghost btn-sm" onClick={() => setConfirm({ type: 'toggle', row: s })}>{s.isActive ? 'Deactivate' : 'Activate'}</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={add} onClose={() => setAdd(false)} title="Add student">
        <form onSubmit={create} className="space-y-3">
          <Field label="Full name"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="USN"><input className="input" required value={form.usn} onChange={(e) => setForm({ ...form, usn: e.target.value })} /></Field>
          <Field label="Email (for password reset, optional)"><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Initial password (blank = generate)"><input className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={6} /></Field>
          <ErrorBox message={formErr} />
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setAdd(false)}>Cancel</button><button className="btn-primary" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Create</button></div>
        </form>
      </Modal>

      {creds && <CredentialsBox creds={creds} onClose={() => setCreds(null)} />}
      {detail && <StudentDetail id={detail} onClose={() => setDetail(null)} />}

      {importRes && (
        <Modal open onClose={() => setImportRes(null)} title="Import result" wide footer={<button className="btn-primary" onClick={() => setImportRes(null)}>Close</button>}>
          <div className="mb-3 flex gap-3 text-sm">
            <Badge tone="green">{(importRes.created || []).length} created</Badge>
            <Badge tone="amber">{(importRes.skipped || []).length} skipped</Badge>
          </div>
          {(importRes.created || []).length > 0 && <CredentialsInline rows={importRes.created} />}
          {(importRes.skipped || []).length > 0 && <ListBlock title="Skipped rows" items={importRes.skipped.map((s) => `Row ${s.row}: ${s.usn || '(no USN)'} - ${s.reason}`)} />}
        </Modal>
      )}

      <ConfirmDialog
        open={!!confirm}
        title={confirm && confirm.type === 'reset' ? 'Reset password?' : confirm && confirm.row.isActive ? 'Deactivate student?' : 'Activate student?'}
        message={confirm ? (confirm.type === 'reset' ? `Generate a new initial password for ${confirm.row.name}. They must change it at next login.` : confirm.row.isActive ? `${confirm.row.name} will no longer be able to log in.` : `${confirm.row.name} will be able to log in again.`) : ''}
        confirmLabel="Confirm"
        danger={confirm && confirm.type === 'toggle' && confirm.row.isActive}
        busy={busy}
        onConfirm={doConfirm}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

function CredentialsInline({ rows }) {
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-medium text-slate-900">New accounts (initial passwords shown once)</div>
        <button className="btn-secondary btn-sm" onClick={() => downloadText('student-credentials.csv', credentialsCsv(rows))}><Download className="h-3.5 w-3.5" /> CSV</button>
      </div>
      <div className="max-h-64 overflow-y-auto rounded border border-slate-200">
        <table className="min-w-full"><tbody className="divide-y divide-slate-200">
          {rows.map((r) => <tr key={r.usn}><td className="td">{r.name}</td><td className="td font-mono text-xs">{r.usn}</td><td className="td font-mono text-xs">{r.password}</td></tr>)}
        </tbody></table>
      </div>
    </div>
  );
}
const ListBlock = ({ title, items }) => (
  <div className="mb-3"><div className="mb-1 text-sm font-medium text-slate-900">{title}</div>
    <ul className="max-h-32 list-disc overflow-y-auto pl-5 text-xs text-slate-500">{items.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
);
