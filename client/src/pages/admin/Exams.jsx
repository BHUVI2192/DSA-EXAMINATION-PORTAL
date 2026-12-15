import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import api, { errMsg } from '../../services/api';
import { ConfirmDialog, EmptyState, ErrorBox, Field, Modal, PageLoader, Spinner, StatusBadge, useToast } from '../../components/ui';
import { TOPIC_LABELS, fmtDateTime, fromLocalInput } from '../../utils/format';

const INIT = { title: 'Learning Activity 1: Competitive Programming Assignments', instructions: '', durationMinutes: 180, startTime: '', endTime: '', maxViolations: 3, passPercent: 40, sequentialReveal: false, maxSubmissionsPerQuestion: 15, allStudents: true };

export default function Exams() {
  const toast = useToast();
  const [exams, setExams] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(INIT);
  const [questions, setQuestions] = useState([]);
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [delTarget, setDelTarget] = useState(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/exams');
      setExams(r.data.exams);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openCreate = async () => {
    setFormErr('');
    setOpen(true);
    try {
      const r = await api.get('/questions');
      const usable = r.data.questions.filter((q) => q.isActive && q.isPublished);
      setQuestions(usable);
      setPicked(new Set(usable.map((q) => q.id)));
    } catch (e) {
      setFormErr(errMsg(e));
    }
  };

  const grouped = useMemo(() => {
    const m = {};
    questions.forEach((q) => { (m[q.topic] = m[q.topic] || []).push(q); });
    return m;
  }, [questions]);

  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const create = async (e) => {
    e.preventDefault();
    setFormErr('');
    if (picked.size === 0) return setFormErr('Select the questions for this examination');
    setBusy(true);
    try {
      const body = {
        title: f.title, instructions: f.instructions || null, durationMinutes: Number(f.durationMinutes),
        startTime: fromLocalInput(f.startTime), endTime: fromLocalInput(f.endTime),
        maxViolations: Number(f.maxViolations), passPercent: Number(f.passPercent), sequentialReveal: f.sequentialReveal,
        maxSubmissionsPerQuestion: Number(f.maxSubmissionsPerQuestion), questionIds: [...picked], allStudents: f.allStudents,
      };
      await api.post('/exams', body);
      toast('Examination created as draft', 'success');
      setOpen(false);
      load();
    } catch (err) {
      setFormErr(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const removeExam = async () => {
    if (!delTarget) return;
    setDelBusy(true);
    try {
      await api.delete(`/exams/${delTarget.id}`);
      toast('Examination deleted', 'success');
      setDelTarget(null);
      load();
    } catch (err) {
      toast(errMsg(err), 'error');
    } finally {
      setDelBusy(false);
    }
  };

  if (error && !exams) return <ErrorBox message={error} onRetry={load} />;
  if (!exams) return <PageLoader />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Examinations</h1>
          <p className="text-sm text-slate-500">Create, publish and run assessments.</p>
        </div>
        <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New examination</button>
      </div>

      <div className="card overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b border-slate-200"><tr>{['Title', 'Status', 'Duration', 'Questions', 'Students', 'Sessions', 'Window', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">
            {exams.length === 0 && <tr><td colSpan={8}><EmptyState title="No examinations yet" /></td></tr>}
            {exams.map((e) => (
              <tr key={e.id} className="hover:bg-slate-100">
                <td className="td font-medium"><Link className="hover:text-accent-600" to={`/admin/exams/${e.id}`}>{e.title}</Link></td>
                <td className="td"><StatusBadge status={e.status} /></td>
                <td className="td">{e.durationMinutes} min</td>
                <td className="td">{e._count.questions}</td>
                <td className="td">{e._count.students}</td>
                <td className="td">{e._count.sessions}</td>
                <td className="td whitespace-nowrap text-xs text-slate-500">{e.startTime ? fmtDateTime(e.startTime) : 'any time'}{e.endTime ? ` to ${fmtDateTime(e.endTime)}` : ''}</td>
                <td className="td flex items-center gap-2">
                  <Link className="btn-secondary btn-sm" to={`/admin/exams/${e.id}`}>Manage</Link>
                  <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" title="Delete examination" onClick={() => setDelTarget(e)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={open} onClose={() => !busy && setOpen(false)} title="New examination" wide>
        <form onSubmit={create} className="space-y-4">
          <Field label="Title"><input className="input" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Instructions shown to students"><textarea className="input h-20" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Duration (min)"><input type="number" min={1} className="input" value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} /></Field>
            <Field label="Max violations"><input type="number" min={1} max={20} className="input" value={f.maxViolations} onChange={(e) => setF({ ...f, maxViolations: e.target.value })} /></Field>
            <Field label="Max submissions / question"><input type="number" min={1} className="input" value={f.maxSubmissionsPerQuestion} onChange={(e) => setF({ ...f, maxSubmissionsPerQuestion: e.target.value })} /></Field>
            <Field label="Pass percent"><input type="number" min={0} max={100} className="input" value={f.passPercent} onChange={(e) => setF({ ...f, passPercent: e.target.value })} /></Field>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Opens at (optional, your local time)">
              <input
                type="datetime-local"
                className="input"
                value={f.startTime}
                onChange={(e) => {
                  const v = e.target.value;
                  let nextEnd = f.endTime;
                  if (v && !f.endTime) {
                    const d = new Date(new Date(v).getTime() + Number(f.durationMinutes || 180) * 60000);
                    if (!Number.isNaN(d.getTime())) {
                      const pad = (n) => String(n).padStart(2, '0');
                      nextEnd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                    }
                  }
                  setF({ ...f, startTime: v, endTime: nextEnd });
                }}
              />
            </Field>
            <Field label="Closes at (optional; auto-filled +duration)"><input type="datetime-local" className="input" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.sequentialReveal} onChange={(e) => setF({ ...f, sequentialReveal: e.target.checked })} /> Reveal questions one by one</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.allStudents} onChange={(e) => setF({ ...f, allStudents: e.target.checked })} /> Assign all active students</label>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between"><span className="label !mb-0">Questions ({picked.size} selected; exactly 15 required to publish)</span></div>
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3">
              {questions.length === 0 && <p className="text-sm text-slate-500">No published questions available. Publish questions in the Question Bank first.</p>}
              {Object.entries(grouped).map(([t, qs]) => (
                <div key={t}>
                  <div className="mb-1 text-xs font-semibold uppercase text-slate-500">{TOPIC_LABELS[t]}</div>
                  {qs.map((q) => <label key={q.id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" checked={picked.has(q.id)} onChange={() => toggle(q.id)} /> {q.title} <span className="text-xs text-slate-500">({q.maxMarks} marks)</span></label>)}
                </div>
              ))}
            </div>
          </div>
          <ErrorBox message={formErr} />
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button><button className="btn-primary" disabled={busy}>{busy && <Spinner className="h-4 w-4" />} Create draft</button></div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!delTarget}
        onClose={() => !delBusy && setDelTarget(null)}
        onConfirm={removeExam}
        busy={delBusy}
        danger
        title="Delete examination"
        message={delTarget ? `Delete "${delTarget.title}" and all its sessions, submissions, and reports? This cannot be undone.` : ''}
      />
    </div>
  );
}
