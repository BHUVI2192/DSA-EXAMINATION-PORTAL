import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, Plus, Save, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import api, { errMsg } from '../../services/api';
import { Badge, ErrorBox, Field, Modal, PageLoader, Spinner, useToast } from '../../components/ui';
import { LANGUAGES, TOPICS, TOPIC_LABELS } from '../../utils/format';

const EMPTY = {
  title: '', topic: 'ARRAYS', difficulty: 'MEDIUM', statement: '', inputFormat: '', outputFormat: '', constraints: '',
  sampleInput: '', sampleOutput: '', notes: '', maxMarks: 10, timeLimitSec: 2, memoryLimitKb: 262144,
  languages: Object.keys(LANGUAGES), referenceSolution: '', referenceLanguage: 'python', isPublished: false, isActive: true,
};

const newTest = () => ({ _key: Math.random().toString(36).slice(2), kind: 'STATIC', isPublic: false, category: 'normal', input: '', expectedOutput: '', templateText: '', variantGroup: '', weight: 1 });

const toEditorTest = (t) => ({
  _key: t.id, id: t.id, kind: t.kind, isPublic: t.isPublic, category: t.category,
  input: t.input || '', expectedOutput: t.expectedOutput || '',
  templateText: t.template ? JSON.stringify(t.template, null, 2) : '', variantGroup: t.variantGroup || '', weight: t.weight,
});

export default function QuestionEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState(EMPTY);
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState([]);
  const [tool, setTool] = useState(null); // { title, data }
  const [toolBusy, setToolBusy] = useState('');

  useEffect(() => {
    if (!id) return;
    api.get(`/questions/${id}`).then((r) => {
      const { testCases, ...q } = r.data.question;
      setF({ ...EMPTY, ...q, notes: q.notes || '', referenceSolution: q.referenceSolution || '' });
      setTests(testCases.map(toEditorTest));
    }).catch((e) => setError(errMsg(e))).finally(() => setLoading(false));
  }, [id]);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setT = (i, k, v) => setTests((a) => a.map((t, j) => (j === i ? { ...t, [k]: v } : t)));

  const buildBody = () => {
    const body = {
      title: f.title, topic: f.topic, difficulty: f.difficulty, statement: f.statement, inputFormat: f.inputFormat, outputFormat: f.outputFormat,
      constraints: f.constraints, sampleInput: f.sampleInput, sampleOutput: f.sampleOutput, notes: f.notes || null,
      maxMarks: Number(f.maxMarks), timeLimitSec: Number(f.timeLimitSec), memoryLimitKb: Number(f.memoryLimitKb),
      languages: f.languages, referenceSolution: f.referenceSolution || null, referenceLanguage: f.referenceLanguage,
      isPublished: !!f.isPublished, isActive: !!f.isActive,
    };
    body.testCases = tests.map((t) => {
      const o = { kind: t.kind, isPublic: t.isPublic, category: t.category || 'normal', variantGroup: t.variantGroup || null, weight: Number(t.weight) || 1 };
      if (t.id) o.id = t.id;
      if (t.kind === 'STATIC') {
        o.input = t.input;
        o.expectedOutput = t.expectedOutput || null;
      } else {
        o.template = JSON.parse(t.templateText);
      }
      return o;
    });
    return body;
  };

  const save = async (publish) => {
    setError('');
    setIssues([]);
    let body;
    try {
      body = buildBody();
    } catch {
      return setError('A test template is not valid JSON. Fix it and try again.');
    }
    if (publish !== undefined) body.isPublished = publish;
    setSaving(true);
    try {
      const r = id ? await api.patch(`/questions/${id}`, body) : await api.post('/questions', body);
      toast('Question saved', 'success');
      if (!id) nav(`/admin/questions/${r.data.question.id}`, { replace: true });
      else {
        const { testCases, ...q } = r.data.question;
        setF({ ...EMPTY, ...q, notes: q.notes || '', referenceSolution: q.referenceSolution || '' });
        setTests(testCases.map(toEditorTest));
      }
    } catch (e) {
      setError(errMsg(e));
      const d = e.response && e.response.data;
      if (d && d.details) setIssues(Array.isArray(d.details) ? d.details.map((x) => `${(x.path || []).join('.')}: ${x.message}`) : []);
    } finally {
      setSaving(false);
    }
  };

  const runTool = async (kind) => {
    if (!id) return toast('Save the question first', 'warn');
    setToolBusy(kind);
    try {
      if (kind === 'preview') {
        const r = await api.post(`/questions/${id}/preview-tests`, { withExpected: !!f.referenceSolution });
        setTool({ title: 'Generated test preview (random seed)', kind, data: r.data });
      } else {
        const r = await api.post(`/questions/${id}/verify`);
        setTool({ title: 'Reference solution verification', kind, data: r.data });
      }
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setToolBusy('');
    }
  };

  const toggleLang = (l) => set('languages', f.languages.includes(l) ? f.languages.filter((x) => x !== l) : [...f.languages, l]);

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-5 pb-24">
      <div className="flex items-center gap-3">
        <Link to="/admin/questions" className="btn-ghost btn-sm"><ArrowLeft className="h-4 w-4" /> Back</Link>
        <h1 className="text-2xl font-semibold text-slate-900">{id ? 'Edit question' : 'New question'}</h1>
        {id && (f.isPublished ? <Badge tone="green">Published</Badge> : <Badge>Draft</Badge>)}
      </div>
      <ErrorBox message={error} />
      {issues.length > 0 && <ul className="list-disc pl-6 text-sm text-red-700">{issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}

      <div className="card space-y-4 p-5">
        <div className="grid gap-4 md:grid-cols-4">
          <div className="md:col-span-2"><Field label="Title"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></Field></div>
          <Field label="Topic"><select className="input" value={f.topic} onChange={(e) => set('topic', e.target.value)}>{TOPICS.map((t) => <option key={t} value={t}>{TOPIC_LABELS[t]}</option>)}</select></Field>
          <Field label="Difficulty"><select className="input" value={f.difficulty} onChange={(e) => set('difficulty', e.target.value)}>{['EASY', 'MEDIUM', 'HARD'].map((d) => <option key={d}>{d}</option>)}</select></Field>
        </div>
        <Field label="Problem statement"><textarea className="input h-40" value={f.statement} onChange={(e) => set('statement', e.target.value)} /></Field>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Input format"><textarea className="input h-24" value={f.inputFormat} onChange={(e) => set('inputFormat', e.target.value)} /></Field>
          <Field label="Output format"><textarea className="input h-24" value={f.outputFormat} onChange={(e) => set('outputFormat', e.target.value)} /></Field>
          <Field label="Constraints"><textarea className="input h-24" value={f.constraints} onChange={(e) => set('constraints', e.target.value)} /></Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Sample input"><textarea className="input h-24 font-mono text-xs" value={f.sampleInput} onChange={(e) => set('sampleInput', e.target.value)} /></Field>
          <Field label="Sample output"><textarea className="input h-24 font-mono text-xs" value={f.sampleOutput} onChange={(e) => set('sampleOutput', e.target.value)} /></Field>
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Max marks"><input type="number" className="input" value={f.maxMarks} onChange={(e) => set('maxMarks', e.target.value)} /></Field>
          <Field label="Time limit (s)"><input type="number" step="0.1" className="input" value={f.timeLimitSec} onChange={(e) => set('timeLimitSec', e.target.value)} /></Field>
          <Field label="Memory limit (KB)"><input type="number" className="input" value={f.memoryLimitKb} onChange={(e) => set('memoryLimitKb', e.target.value)} /></Field>
          <div>
            <span className="label">Allowed languages</span>
            <div className="flex flex-wrap gap-3 pt-1.5">{Object.entries(LANGUAGES).map(([k, v]) => <label key={k} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={f.languages.includes(k)} onChange={() => toggleLang(k)} /> {v}</label>)}</div>
          </div>
        </div>
        <Field label="Admin notes (never shown to students)"><textarea className="input h-16" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>

      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Reference solution</h2>
          <select className="input !w-auto" value={f.referenceLanguage} onChange={(e) => set('referenceLanguage', e.target.value)}>{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <p className="text-xs text-slate-500">Used server-side only to compute expected outputs for generated tests. Never sent to students.</p>
        <textarea className="input h-48 font-mono text-xs" value={f.referenceSolution} onChange={(e) => set('referenceSolution', e.target.value)} spellCheck={false} />
      </div>

      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Test cases</h2>
            <p className="text-xs text-slate-500">STATIC: fixed input/output. TEMPLATE: JSON generator spec, a different input per student, expected output computed from the reference solution. Public tests are shown to students; hidden tests never are.</p>
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary btn-sm" disabled={!!toolBusy} onClick={() => runTool('preview')}>{toolBusy === 'preview' ? <Spinner className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} Preview generated</button>
            <button className="btn-secondary btn-sm" disabled={!!toolBusy} onClick={() => runTool('verify')}>{toolBusy === 'verify' ? <Spinner className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />} Verify reference</button>
            <button className="btn-primary btn-sm" onClick={() => setTests((a) => [...a, newTest()])}><Plus className="h-3.5 w-3.5" /> Add test</button>
          </div>
        </div>
        {tests.length === 0 && <p className="text-sm text-slate-500">No test cases yet.</p>}
        {tests.map((t, i) => (
          <div key={t._key} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-slate-700">#{i + 1}</span>
              <select className="input !w-auto !py-1" value={t.kind} onChange={(e) => setT(i, 'kind', e.target.value)}><option>STATIC</option><option>TEMPLATE</option></select>
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={t.isPublic} onChange={(e) => setT(i, 'isPublic', e.target.checked)} /> Public</label>
              <input className="input !w-28 !py-1" value={t.category} onChange={(e) => setT(i, 'category', e.target.value)} placeholder="category" title="normal, edge, large..." />
              <label className="flex items-center gap-1.5 text-sm">Weight <input type="number" className="input !w-16 !py-1" value={t.weight} onChange={(e) => setT(i, 'weight', e.target.value)} /></label>
              <input className="input !w-32 !py-1" value={t.variantGroup} onChange={(e) => setT(i, 'variantGroup', e.target.value)} placeholder="variant group" />
              <button className="btn-ghost btn-sm ml-auto text-red-700" onClick={() => setTests((a) => a.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            </div>
            {t.kind === 'STATIC' ? (
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <Field label="Input"><textarea className="input h-24 font-mono text-xs" value={t.input} onChange={(e) => setT(i, 'input', e.target.value)} /></Field>
                <Field label="Expected output (blank = compute from reference)"><textarea className="input h-24 font-mono text-xs" value={t.expectedOutput} onChange={(e) => setT(i, 'expectedOutput', e.target.value)} /></Field>
              </div>
            ) : (
              <div className="mt-2"><Field label='Template JSON, e.g. {"lines":[{"type":"int","var":"n","min":1,"max":10},{"type":"intArray","length":"n","min":1,"max":100}]}'><textarea className="input h-36 font-mono text-xs" value={t.templateText} onChange={(e) => setT(i, 'templateText', e.target.value)} spellCheck={false} /></Field></div>
            )}
          </div>
        ))}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-slate-50 px-6 py-3 md:left-60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Active</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isPublished} onChange={(e) => set('isPublished', e.target.checked)} /> Published (selectable for exams)</label>
          <div className="ml-auto flex gap-2">
            <button className="btn-secondary" onClick={() => nav('/admin/questions')}>Cancel</button>
            <button className="btn-primary" disabled={saving} onClick={() => save()}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} Save</button>
          </div>
        </div>
      </div>

      <Modal open={!!tool} onClose={() => setTool(null)} title={tool ? tool.title : ''} wide footer={<button className="btn-primary" onClick={() => setTool(null)}>Close</button>}>
        {tool && tool.kind === 'verify' && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2">{tool.data.ok ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <XCircle className="h-5 w-5 text-red-400" />}<b>{tool.data.ok ? 'Reference solution runs on every test' : 'Problems found'}</b>{!tool.data.sampleMatchesReference && <Badge tone="red">sample output differs from reference</Badge>}</div>
            <table className="min-w-full"><thead><tr>{['Kind', 'Category', 'Public', 'Verdict', 'Time', 'Detail'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-200">{tool.data.tests.map((r, i) => (
                <tr key={i}><td className="td">{r.kind}</td><td className="td">{r.category}</td><td className="td">{r.isPublic ? 'yes' : 'no'}</td>
                  <td className="td"><Badge tone={r.verdict === 'OK' || r.verdict === 'MATCHES_EXPECTED' ? 'green' : 'red'}>{r.verdict}</Badge></td><td className="td">{r.timeMs ?? '-'} ms</td>
                  <td className="td font-mono text-xs text-slate-500">{r.error || ''}</td></tr>))}</tbody></table>
          </div>
        )}
        {tool && tool.kind === 'preview' && (
          <div className="max-h-[28rem] space-y-3 overflow-y-auto text-sm">
            <p className="text-xs text-slate-500">Seed: {tool.data.seed}. Each student gets their own seed.</p>
            {tool.data.tests.map((t, i) => (
              <div key={t.id} className="rounded border border-slate-200 p-2">
                <div className="mb-1 flex gap-2 text-xs text-slate-500">#{i + 1} <Badge>{t.kind}</Badge> <Badge tone={t.isPublic ? 'blue' : 'gray'}>{t.isPublic ? 'public' : 'hidden'}</Badge> {t.category}{t.referenceStatus && <Badge tone={t.referenceStatus === 'Accepted' ? 'green' : 'red'}>{t.referenceStatus}</Badge>}</div>
                <pre className="max-h-32 overflow-auto rounded bg-slate-100 p-2 font-mono text-xs text-slate-800">{String(t.input).slice(0, 1500)}</pre>
                {t.expectedOutput != null && <pre className="mt-1 max-h-24 overflow-auto rounded bg-slate-100 p-2 font-mono text-xs text-emerald-800">{String(t.expectedOutput).slice(0, 800)}</pre>}
                {t.referenceError && <pre className="mt-1 text-xs text-red-700">{t.referenceError}</pre>}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
