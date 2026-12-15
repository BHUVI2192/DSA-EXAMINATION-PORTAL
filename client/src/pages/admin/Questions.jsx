import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import api, { errMsg } from '../../services/api';
import { Badge, ConfirmDialog, ErrorBox, PageLoader, useToast } from '../../components/ui';
import { TOPICS, TOPIC_LABELS } from '../../utils/format';

const DIFF = { EASY: 'green', MEDIUM: 'amber', HARD: 'red' };

export default function Questions() {
  const toast = useToast();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [topic, setTopic] = useState('');
  const [q, setQ] = useState('');
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/questions');
      setList(r.data.questions);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const deactivate = async () => {
    setBusy(true);
    try {
      await api.delete(`/questions/${del.id}`);
      toast('Question deactivated', 'success');
      setDel(null);
      load();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (error && !list) return <ErrorBox message={error} onRetry={load} />;
  if (!list) return <PageLoader />;
  const rows = list.filter((x) => (!topic || x.topic === topic) && (!q || x.title.toLowerCase().includes(q.toLowerCase())));
  const perTopic = TOPICS.map((t) => [t, list.filter((x) => x.topic === t && x.isActive && x.isPublished).length]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Question bank</h1>
          <p className="text-sm text-slate-500">{list.length} questions. Hidden tests and reference solutions are visible to admins only.</p>
        </div>
        <Link to="/admin/questions/new" className="btn-primary"><Plus className="h-4 w-4" /> New question</Link>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {perTopic.map(([t, n]) => <span key={t} className="rounded-full border border-slate-200 px-2 py-1 text-slate-700">{TOPIC_LABELS[t]}: <b>{n}</b></span>)}
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" /><input className="input !w-64 !pl-8" placeholder="Search title" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className="input !w-auto" value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">All topics</option>
          {TOPICS.map((t) => <option key={t} value={t}>{TOPIC_LABELS[t]}</option>)}
        </select>
      </div>

      <div className="card overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b border-slate-200"><tr>{['Title', 'Topic', 'Difficulty', 'Marks', 'Tests (public/hidden)', 'Reference', 'State', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((x) => (
              <tr key={x.id} className="hover:bg-slate-100">
                <td className="td font-medium"><Link className="hover:text-accent-600" to={`/admin/questions/${x.id}`}>{x.title}</Link></td>
                <td className="td text-xs text-slate-500">{TOPIC_LABELS[x.topic]}</td>
                <td className="td"><Badge tone={DIFF[x.difficulty]}>{x.difficulty}</Badge></td>
                <td className="td">{x.maxMarks}</td>
                <td className="td">{x.publicTests}/{x.hiddenTests}</td>
                <td className="td">{x.hasReference ? <Badge tone="green">yes</Badge> : <Badge tone="amber">none</Badge>}</td>
                <td className="td">{!x.isActive ? <Badge tone="red">Inactive</Badge> : x.isPublished ? <Badge tone="green">Published</Badge> : <Badge>Draft</Badge>}</td>
                <td className="td whitespace-nowrap">
                  <Link className="btn-ghost btn-sm" to={`/admin/questions/${x.id}`}>Edit</Link>
                  {x.isActive && <button className="btn-ghost btn-sm text-red-700" onClick={() => setDel(x)}>Deactivate</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog open={!!del} title="Deactivate question?" message={del ? `"${del.title}" will no longer be selectable for new examinations. Existing exam data is preserved.` : ''} confirmLabel="Deactivate" danger busy={busy} onConfirm={deactivate} onCancel={() => setDel(null)} />
    </div>
  );
}
