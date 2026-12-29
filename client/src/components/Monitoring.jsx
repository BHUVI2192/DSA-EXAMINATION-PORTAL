import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Bell, CheckCircle2, LogIn, Power, RefreshCw, ShieldAlert, Users, UserX } from 'lucide-react';
import api, { errMsg } from '../services/api';
import { Badge, ConfirmDialog, ErrorBox, Modal, PageLoader, StatCard, StatusBadge, useToast } from './ui';
import { fmtDateTime, fmtTime, timeAgo } from '../utils/format';

export default function Monitoring({ examId, refreshMs = 5000 }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [auto, setAuto] = useState(true);
  const [filter, setFilter] = useState('');
  const [vio, setVio] = useState(null); // { name, rows }
  const [alerts, setAlerts] = useState([]);
  const [act, setAct] = useState(null); // { type, row }
  const [busy, setBusy] = useState(false);
  const seenAlertIds = useRef(null);

  const load = useCallback(async () => {
    try {
      const [r, vRes] = await Promise.all([
        api.get(`/admin/exams/${examId}/monitoring`),
        api.get(`/admin/exams/${examId}/violations`),
      ]);
      setData(r.data);
      const countedOrSnap = (vRes.data.violations || []).filter((v) => v.counted || v.snapshot);
      if (seenAlertIds.current === null) {
        seenAlertIds.current = new Set(countedOrSnap.map((v) => v.id));
      } else {
        for (const v of countedOrSnap) {
          if (!seenAlertIds.current.has(v.id)) {
            seenAlertIds.current.add(v.id);
            if (v.counted) {
              const label = v.type.replace(/_/g, ' ').toLowerCase();
              toast(`${v.name} (${v.usn}): ${label}`, 'error');
            }
          }
        }
      }
      setAlerts(countedOrSnap.slice(0, 12));
      setError('');
    } catch (e) {
      setError(errMsg(e));
    }
  }, [examId, toast]);

  useEffect(() => {
    load();
    if (!auto) return undefined;
    const t = setInterval(load, refreshMs);
    return () => clearInterval(t);
  }, [load, auto, refreshMs]);

  const showViolations = async (row) => {
    try {
      const r = await api.get(`/admin/exams/${examId}/violations`, { params: { studentId: row.studentId } });
      setVio({ name: `${row.name} (${row.usn})`, rows: r.data.violations });
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const doAct = async () => {
    setBusy(true);
    try {
      if (act.type === 'terminate') await api.post(`/exams/${examId}/terminate`, { studentId: act.row.studentId, reason: 'Terminated by administrator' });
      if (act.type === 'reset') await api.post(`/admin/exams/${examId}/students/${act.row.studentId}/reset-session`);
      if (act.type === 'reenable') await api.post(`/admin/exams/${examId}/students/${act.row.studentId}/reenable-session`);
      toast(act.type === 'reset' ? 'Session released' : act.type === 'reenable' ? 'Session re-enabled' : 'Session terminated', 'success');
      setAct(null);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <PageLoader />;
  const c = data.counts;
  const rows = data.students.filter((s) => !filter || `${s.name} ${s.usn}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <StatCard icon={Users} label="Assigned" value={c.assigned} sub={`${c.totalRegistered} registered`} />
        <StatCard icon={LogIn} label="Logged in" value={c.loggedIn} sub="seen in last 2 min" />
        <StatCard icon={Activity} label="Attempting" value={c.attempting} tone="text-sky-400" />
        <StatCard icon={CheckCircle2} label="Submitted" value={c.submitted} tone="text-emerald-400" />
        <StatCard icon={UserX} label="Not started" value={c.notStarted} tone="text-slate-500" />
        <StatCard icon={Power} label="Completed" value={c.completed} />
        <StatCard icon={ShieldAlert} label="Terminated" value={c.terminated} tone="text-red-400" />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input className="input !w-64" placeholder="Filter by name or USN" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-slate-500"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-refresh ({refreshMs / 1000}s)</label>
        <button className="btn-secondary btn-sm" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
        <span className="ml-auto text-xs text-slate-500">Updated {fmtTime(data.serverNow)}</span>
      </div>
      {error && <ErrorBox message={error} />}

      {alerts.length > 0 && (
        <div className="card p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Bell className="h-4 w-4 text-amber-600" />
            Proctoring Notifications &amp; Snapshots ({alerts.length})
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {alerts.map((a) => (
              <div key={a.id} className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                {a.snapshot && (
                  <img src={a.snapshot} alt={`${a.name} snapshot`} className="h-16 w-20 shrink-0 rounded border border-slate-200 object-cover" />
                )}
                <div className="min-w-0 flex-1 text-xs">
                  <div className="truncate font-semibold text-slate-900">{a.name}</div>
                  <div className="font-mono text-slate-500">{a.usn}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge tone={a.counted ? 'red' : 'gray'}>{a.type.replace(/_/g, ' ')}</Badge>
                    <span className="text-slate-500">#{a.violationCount}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">{fmtTime(a.createdAt)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b border-slate-200"><tr>{['USN', 'Name', 'Online', 'Status', 'Started', 'Solved', 'Marks', 'Violations', 'Last seen', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">
            {rows.length === 0 && <tr><td colSpan={10} className="td py-8 text-center text-slate-500">No students</td></tr>}
            {rows.map((s) => (
              <tr key={s.studentId} className="hover:bg-slate-100">
                <td className="td font-mono text-xs">{s.usn}</td>
                <td className="td">{s.name}</td>
                <td className="td"><span className={`inline-block h-2.5 w-2.5 rounded-full ${s.online ? 'bg-emerald-400' : 'bg-slate-600'}`} /></td>
                <td className="td"><StatusBadge status={s.status} /></td>
                <td className="td whitespace-nowrap text-xs">{s.startedAt ? fmtTime(s.startedAt) : '-'}</td>
                <td className="td">{s.questionsSolved}/{s.questionsAttempted}<span className="text-xs text-slate-500"> / {data.exam.questionCount}</span></td>
                <td className="td font-semibold">{s.marks}</td>
                <td className="td">
                  {s.violations > 0 ? <button className="underline decoration-dotted" onClick={() => showViolations(s)}><Badge tone={s.violations >= data.exam.maxViolations ? 'red' : 'amber'}>{s.violations}</Badge></button> : <span className="text-slate-500">0</span>}
                </td>
                <td className="td whitespace-nowrap text-xs text-slate-500">{timeAgo(s.lastSeenAt)}</td>
                <td className="td whitespace-nowrap">
                  {s.status === 'IN_PROGRESS' && (
                    <div className="flex gap-1">
                      <button className="btn-secondary btn-sm" onClick={() => setAct({ type: 'reset', row: s })}>Release session</button>
                      <button className="btn-danger btn-sm" onClick={() => setAct({ type: 'terminate', row: s })}>Terminate</button>
                    </div>
                  )}
                  {['TERMINATED', 'SUBMITTED', 'EXPIRED'].includes(s.status) && (
                    <div className="flex items-center gap-2">
                      <button className="btn-primary btn-sm" onClick={() => setAct({ type: 'reenable', row: s })}>Re-enable session</button>
                      {s.status === 'TERMINATED' && s.terminationReason && <span className="text-xs text-slate-500" title={s.terminationReason}>reason</span>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={!!vio} onClose={() => setVio(null)} title={vio ? `Violation log: ${vio.name}` : ''} wide>
        {vio && (
          <div className="max-h-96 overflow-y-auto">
            <table className="min-w-full">
              <thead><tr>{['Time', 'Event', 'Counted', 'Count after', 'Snapshot'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-200">
                {vio.rows.length === 0 && <tr><td colSpan={5} className="td text-center text-slate-500">No events</td></tr>}
                {vio.rows.map((v) => (
                  <tr key={v.id}>
                    <td className="td whitespace-nowrap text-xs">{fmtDateTime(v.createdAt)}</td>
                    <td className="td">{v.type.replace(/_/g, ' ')}</td>
                    <td className="td">{v.counted ? <Badge tone="red">counted</Badge> : <Badge>info</Badge>}</td>
                    <td className="td">{v.violationCount}</td>
                    <td className="td">{v.snapshot ? <img src={v.snapshot} alt="Snapshot" className="h-14 w-20 rounded border border-slate-200 object-cover" /> : <span className="text-xs text-slate-400">-</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!act}
        title={act && act.type === 'reset' ? 'Release session?' : act && act.type === 'reenable' ? 'Re-enable session?' : 'Terminate session?'}
        message={
          act
            ? act.type === 'reset'
              ? `Allow ${act.row.name} to reconnect from a different window. Their timer is not reset.`
              : act.type === 'reenable'
                ? `Re-enable ${act.row.name} (${act.row.usn})'s terminated session, reset violations to 0, and allow them to resume?`
                : `End the examination for ${act.row.name} (${act.row.usn}) immediately. This cannot be undone.`
            : ''
        }
        confirmLabel={act && act.type === 'reset' ? 'Release' : act && act.type === 'reenable' ? 'Re-enable' : 'Terminate'}
        danger={act && act.type === 'terminate'}
        busy={busy}
        onConfirm={doAct}
        onCancel={() => setAct(null)}
      />
    </div>
  );
}
