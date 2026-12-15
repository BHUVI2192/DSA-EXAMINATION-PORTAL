import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Eye, EyeOff, FileSpreadsheet, FileText, Play, RefreshCw, Send, Square, Trash2, Zap } from 'lucide-react';
import api, { downloadFile, errMsg } from '../../services/api';
import Monitoring from '../../components/Monitoring';
import { Badge, ConfirmDialog, ErrorBox, PageLoader, Spinner, StatCard, StatusBadge, useToast } from '../../components/ui';
import { TOPIC_LABELS, fmtDateTime } from '../../utils/format';

const ACTIONS = {
  publish: { label: 'Publish and allocate', msg: 'Validate the exam, then allocate a balanced, randomized question order to every assigned student. Questions cannot be changed afterwards.', url: 'publish' },
  start: { label: 'Start examination', msg: 'Open the examination so assigned students can begin. Students added since publishing are allocated now.', url: 'start' },
  stop: { label: 'Stop examination', msg: 'Close the examination now. All active student sessions end immediately.', url: 'terminate', danger: true, body: { reason: 'Examination stopped by administrator' } },
  pregenerate: { label: 'Pre-compute expected outputs', msg: 'Run the reference solutions in Judge0 for every generated test now, so students do not wait during grading. Uses Judge0 capacity.', url: 'pregenerate' },
  reallocate: { label: 'Re-allocate questions', msg: 'Discard and regenerate question orders and tests for students who have NOT started. Students with a session keep theirs.', url: 'reallocate', danger: true },
  remove: { label: 'Delete examination', msg: 'Permanently delete this examination and all its sessions, submissions, and reports? This cannot be undone.', method: 'delete', danger: true },
};

export default function ExamDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [exam, setExam] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [act, setAct] = useState(null);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('monitor');

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/exams/${id}`);
      setExam(r.data.exam);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const loadReport = useCallback(async () => {
    try {
      const r = await api.get(`/reports/exam/${id}`);
      setReport(r.data);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }, [id, toast]);
  useEffect(() => { if (tab === 'report' && !report) loadReport(); }, [tab, report, loadReport]);

  const run = async () => {
    const a = ACTIONS[act];
    setBusy(act);
    try {
      if (a.method === 'delete') {
        await api.delete(`/exams/${id}`);
        toast('Examination deleted', 'success');
        nav('/admin/exams', { replace: true });
        return;
      }
      const r = await api.post(`/exams/${id}/${a.url}`, a.body || {});
      toast(r.data.message || 'Done', 'success');
      setAct(null);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
      setAct(null);
    } finally {
      setBusy('');
    }
  };

  const release = async (v) => {
    setBusy('release');
    try {
      await api.post(`/exams/${id}/release-results`, { release: v });
      toast(v ? 'Results released. Students can download their reports.' : 'Results hidden', 'success');
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const dl = async (path, name, key) => {
    setBusy(key);
    try {
      await downloadFile(path, name);
    } catch (e) {
      let msg = errMsg(e);
      try { msg = JSON.parse(await e.response.data.text()).message || msg; } catch { /* keep */ }
      toast(msg, 'error');
    } finally {
      setBusy('');
    }
  };

  if (error) return <ErrorBox message={error} />;
  if (!exam) return <PageLoader />;
  const st = exam.status;
  const BusyIcon = ({ k, children }) => (busy === k ? <Spinner className="h-4 w-4" /> : children);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/admin/exams" className="btn-ghost btn-sm"><ArrowLeft className="h-4 w-4" /> Back</Link>
        <h1 className="text-2xl font-semibold text-slate-900">{exam.title}</h1>
        <StatusBadge status={st} />
        {exam.resultsReleased ? <Badge tone="green">Results released</Badge> : <Badge>Results hidden</Badge>}
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <StatCard label="Duration" value={`${exam.durationMinutes} min`} />
        <StatCard label="Questions" value={exam._count.questions} sub={`${exam.totalMarks} marks`} />
        <StatCard label="Students" value={exam._count.students} />
        <StatCard label="Violation limit" value={exam.maxViolations} sub={`Max ${exam.maxSubmissionsPerQuestion} submissions / question`} />
      </div>

      <div className="card flex flex-wrap items-center gap-2 p-4">
        {st === 'DRAFT' && <button className="btn-primary" onClick={() => setAct('publish')}><Send className="h-4 w-4" /> Publish and allocate</button>}
        {['PUBLISHED', 'STOPPED'].includes(st) && <button className="btn-primary" onClick={() => setAct('start')}><Play className="h-4 w-4" /> Start examination</button>}
        {st === 'RUNNING' && <button className="btn-danger" onClick={() => setAct('stop')}><Square className="h-4 w-4" /> Stop examination</button>}
        {['PUBLISHED', 'RUNNING', 'STOPPED'].includes(st) && <button className="btn-secondary" onClick={() => setAct('pregenerate')}><Zap className="h-4 w-4" /> Pre-compute expected outputs</button>}
        {['PUBLISHED', 'RUNNING'].includes(st) && <button className="btn-secondary" onClick={() => setAct('reallocate')}><RefreshCw className="h-4 w-4" /> Re-allocate</button>}
        <span className="mx-2 hidden h-6 border-l border-slate-200 md:block" />
        {exam.resultsReleased
          ? <button className="btn-secondary" disabled={busy === 'release'} onClick={() => release(false)}><BusyIcon k="release"><EyeOff className="h-4 w-4" /></BusyIcon> Hide results</button>
          : <button className="btn-secondary" disabled={busy === 'release'} onClick={() => release(true)}><BusyIcon k="release"><Eye className="h-4 w-4" /></BusyIcon> Release results to students</button>}
        <button className="btn-secondary" disabled={!!busy} onClick={() => dl(`/reports/exam/${id}/pdf`, 'Consolidated_Report.pdf', 'pdf')}><BusyIcon k="pdf"><FileText className="h-4 w-4" /></BusyIcon> Class report (PDF)</button>
        <button className="btn-secondary" disabled={!!busy} onClick={() => dl(`/reports/exam/${id}/csv`, 'Results.csv', 'csv')}><BusyIcon k="csv"><Download className="h-4 w-4" /></BusyIcon> CSV</button>
        <button className="btn-secondary" disabled={!!busy} onClick={() => dl(`/reports/exam/${id}/csv?format=xlsx`, 'Results.xlsx', 'xlsx')}><BusyIcon k="xlsx"><FileSpreadsheet className="h-4 w-4" /></BusyIcon> Excel</button>
        <button className="btn-ghost text-red-600 hover:bg-red-50" disabled={!!busy} onClick={() => setAct('remove')}><Trash2 className="h-4 w-4" /> Delete</button>
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {[['monitor', 'Live monitoring'], ['config', 'Configuration'], ['report', 'Class analysis']].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 text-sm font-medium ${tab === k ? 'border-b-2 border-accent-600 text-accent-600' : 'text-slate-500 hover:text-slate-800'}`}>{l}</button>
        ))}
      </div>

      {tab === 'monitor' && <Monitoring examId={id} />}

      {tab === 'config' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card p-4">
            <h3 className="mb-2 font-medium text-slate-900">Schedule and rules</h3>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-slate-500">Opens</dt><dd>{exam.startTime ? fmtDateTime(exam.startTime) : 'any time'}</dd>
              <dt className="text-slate-500">Closes</dt><dd>{exam.endTime ? fmtDateTime(exam.endTime) : 'no deadline'}</dd>
              <dt className="text-slate-500">Pass mark</dt><dd>{exam.passPercent}%</dd>
              <dt className="text-slate-500">Question reveal</dt><dd>{exam.sequentialReveal ? 'One by one' : 'All at once'}</dd>
            </dl>
            {exam.instructions && <p className="mt-3 whitespace-pre-wrap rounded bg-slate-100 p-2 text-sm text-slate-700">{exam.instructions}</p>}
          </div>
          <div className="card p-4">
            <h3 className="mb-2 font-medium text-slate-900">Questions ({exam.questions.length})</h3>
            <ol className="max-h-80 list-decimal space-y-1 overflow-y-auto pl-5 text-sm">
              {exam.questions.map((eq) => (
                <li key={eq.questionId}>{eq.question.title} <span className="text-xs text-slate-500">({TOPIC_LABELS[eq.question.topic]}, {eq.marks ?? eq.question.maxMarks} marks)</span></li>
              ))}
            </ol>
          </div>
        </div>
      )}

      {tab === 'report' && (!report ? <PageLoader /> : (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            {Object.entries(report.stats || {}).filter(([, v]) => typeof v !== 'object').slice(0, 8).map(([k, v]) => (
              <StatCard key={k} label={k.replace(/([A-Z])/g, ' $1')} value={String(v)} />
            ))}
          </div>
          <div className="card overflow-x-auto">
            <table className="min-w-full">
              <thead className="border-b border-slate-200"><tr>{['Topic', 'Average %', 'Rating'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-200">
                {(report.topicAnalysis || []).map((t, i) => (
                  <tr key={i}><td className="td">{TOPIC_LABELS[t.topic] || t.label || t.topic}</td><td className="td">{t.avgPct ?? t.averagePct ?? t.pct ?? '-'}</td><td className="td">{t.rating || '-'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">The full per-student breakdown is in the PDF, CSV and Excel exports.</p>
        </div>
      ))}

      <ConfirmDialog
        open={!!act}
        title={act ? ACTIONS[act].label : ''}
        message={act ? ACTIONS[act].msg : ''}
        confirmLabel="Confirm"
        danger={act && ACTIONS[act].danger}
        busy={!!busy && busy === act}
        onConfirm={run}
        onCancel={() => setAct(null)}
      />
    </div>
  );
}
