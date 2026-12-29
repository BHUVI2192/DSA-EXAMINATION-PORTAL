import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Download, FileText, ListChecks, PlayCircle, ShieldAlert } from 'lucide-react';
import api, { downloadFile, errMsg } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Badge, EmptyState, ErrorBox, PageLoader, Spinner, StatusBadge, useToast } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';

function ExamCard({ exam, user }) {
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [subs, setSubs] = useState(null);
  const s = exam.session;
  const finished = s && s.status !== 'IN_PROGRESS';

  const loadSubs = async () => {
    try {
      const r = await api.get('/code/submissions', { params: { examId: exam.id } });
      setSubs(r.data.submissions);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const report = async () => {
    setBusy(true);
    try {
      await downloadFile(`/reports/student/${user.id}/pdf?examId=${exam.id}`, `LearningActivity1_${user.usn}.pdf`);
    } catch (e) {
      // blob responses carry the JSON error as a Blob
      let msg = errMsg(e);
      try { msg = JSON.parse(await e.response.data.text()).message || msg; } catch { /* keep */ }
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{exam.title}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
            <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4" /> {exam.durationMinutes} min</span>
            <span className="inline-flex items-center gap-1"><ListChecks className="h-4 w-4" /> {exam.questionCount} questions, {exam.totalMarks} marks</span>
            <span className="inline-flex items-center gap-1"><ShieldAlert className="h-4 w-4" /> {exam.maxViolations} violations end the exam</span>
          </div>
          {(exam.startTime || exam.endTime) && (
            <div className="mt-1 text-xs text-zinc-500">Window: {fmtDateTime(exam.startTime)} to {fmtDateTime(exam.endTime)}</div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={s ? s.status : exam.status === 'RUNNING' ? 'RUNNING' : 'NOT_STARTED'} />
        </div>
      </div>

      {exam.instructions && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{exam.instructions}</p>}

      {s && s.reason && finished && <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">{s.reason}</div>}
      {exam.notice && !s && <div className="mt-3 rounded border border-slate-200 bg-white p-2 text-sm text-slate-700">{exam.notice}</div>}

      <div className="mt-4 flex flex-wrap gap-2">
        {(exam.canStart || exam.canResume) && (
          <button className="btn-primary" onClick={() => nav(`/student/exam/${exam.id}`)}>
            <PlayCircle className="h-4 w-4" /> {exam.canResume ? 'Resume examination' : 'Start examination'}
          </button>
        )}
        {finished && (
          <button className="btn-secondary" onClick={loadSubs}><FileText className="h-4 w-4" /> View my submissions</button>
        )}
        {finished && exam.resultsReleased && ['SUBMITTED', 'EXPIRED'].includes(s.status) && (
          <button className="btn-secondary" onClick={report} disabled={busy}>
            {busy ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />} Download report (PDF)
          </button>
        )}
        {finished && !exam.resultsReleased && <Badge tone="gray">Results not released yet</Badge>}
      </div>

      {subs && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full">
            <thead className="bg-white"><tr>{['Time', 'Question', 'Language', 'Verdict', 'Tests', 'Marks'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-200">
              {subs.length === 0 && <tr><td colSpan={6} className="td text-center text-zinc-500">No submissions</td></tr>}
              {subs.map((x) => (
                <tr key={x.id}>
                  <td className="td whitespace-nowrap text-xs">{fmtDateTime(x.createdAt)}</td>
                  <td className="td">{x.questionTitle}</td>
                  <td className="td">{x.language}</td>
                  <td className="td"><StatusBadge status={x.status} /></td>
                  <td className="td">{x.passedCount}/{x.totalCount}</td>
                  <td className="td">{x.marks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const [exams, setExams] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await api.get('/exams');
      setExams(r.data.exams);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Welcome, {user.name}</h1>
        <p className="text-sm text-slate-500">Your assigned examinations are listed below.</p>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">
        <div className="mb-1 font-medium text-slate-900">Before you begin</div>
        <ul className="list-disc space-y-1 pl-5 text-slate-500">
          <li>The exam runs in full-screen. Leaving full-screen, switching tabs or switching windows is recorded as a violation.</li>
          <li>Copy, paste and right-click are disabled. These browser measures are deterrents and are not a guarantee; the examination is also monitored on the server.</li>
          <li>Your answers autosave. If your browser closes you can resume with the time that remains.</li>
          <li>Only one window can be active per account.</li>
        </ul>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!exams && !error && <PageLoader />}
      {exams && exams.length === 0 && <div className="card"><EmptyState icon={ListChecks} title="No examinations assigned yet">Check back when your instructor publishes one.</EmptyState></div>}
      {exams && exams.map((e) => <ExamCard key={e.id} exam={e} user={user} />)}
    </div>
  );
}
