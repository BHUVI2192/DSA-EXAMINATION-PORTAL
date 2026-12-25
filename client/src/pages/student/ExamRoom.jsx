import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Camera, CameraOff, CheckCircle2, ChevronDown, ChevronUp, Clock, Lock, Maximize, Mic, MonitorX, Play, RotateCcw, Send, ShieldAlert, SkipForward, XCircle,
} from 'lucide-react';
import api, { errCode, errMsg, saveDraftKeepalive } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import CodeEditor from '../../editor/CodeEditor';
import useExamSecurity from '../../hooks/useExamSecurity';
import useFaceProctor from '../../hooks/useFaceProctor';
import useCountdown from '../../hooks/useCountdown';
import { Badge, ConfirmDialog, Modal, PageLoader, Spinner, StatusBadge } from '../../components/ui';
import { LANGUAGES, TOPIC_LABELS, fmtClock } from '../../utils/format';

const HEARTBEAT_MS = 10000;
const AUTOSAVE_MS = 10000;
const DIFF_TONE = { EASY: 'green', MEDIUM: 'amber', HARD: 'red' };
const VERDICT_TONE = { PASSED: 'green', RAN: 'blue', WRONG_ANSWER: 'red', RUNTIME_ERROR: 'red', COMPILATION_ERROR: 'red', TIME_LIMIT_EXCEEDED: 'amber' };

const endMessage = (status, reason) => {
  if (status === 'TERMINATED') return { title: 'Examination terminated', tone: 'text-red-400', body: reason || 'Your session was terminated.' };
  if (status === 'EXPIRED') return { title: 'Time is up', tone: 'text-amber-400', body: 'The allotted time is over. Your saved work and submissions were recorded.' };
  return { title: 'Examination submitted', tone: 'text-emerald-400', body: 'Your answers have been recorded. Thank you.' };
};

function Verdict({ v }) {
  return <Badge tone={VERDICT_TONE[v] || 'gray'}>{String(v).replace(/_/g, ' ')}</Badge>;
}

function ResultList({ data }) {
  if (!data) return null;
  return (
    <div className="space-y-2">
      {data.compileOutput && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase text-red-700">Compiler output</div>
          <pre className="max-h-40 overflow-auto rounded bg-slate-100 p-2 font-mono text-xs text-red-800">{data.compileOutput}</pre>
        </div>
      )}
      {data.notice && <div className="text-sm text-slate-500">{data.notice}</div>}
      {(data.results || []).map((r, i) => (
        <div key={i} className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-slate-800">{r.label}</span>
            <Verdict v={r.verdict} />
            {r.category && !r.isPublic && <span className="text-xs text-zinc-500">{r.category}</span>}
            {r.timeMs != null && <span className="text-xs text-zinc-500">{r.timeMs} ms</span>}
            {r.memoryKb != null && <span className="text-xs text-zinc-500">{Math.round(r.memoryKb / 1024)} MB</span>}
          </div>
          {(r.input != null || r.expected != null || r.actual != null || r.stderr) && (
            <div className="mt-2 grid gap-2 md:grid-cols-3">
              {r.input != null && <Box title="Input" text={r.input} />}
              {r.expected != null && <Box title="Expected" text={r.expected} />}
              {r.actual != null && <Box title="Your output" text={r.actual} />}
              {r.stderr && <div className="md:col-span-3"><Box title="Error output" text={r.stderr} danger /></div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
const Box = ({ title, text, danger }) => (
  <div>
    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title}</div>
    <pre className={`max-h-28 overflow-auto whitespace-pre-wrap rounded bg-slate-100 p-2 font-mono text-xs ${danger ? 'text-red-800' : 'text-slate-800'}`}>{text === '' ? '(empty)' : text}</pre>
  </div>
);

export default function ExamRoom() {
  const { examId } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();

  const [phase, setPhase] = useState('loading'); // loading | intro | running | ended | conflict | error
  const [fatal, setFatal] = useState('');
  const [exam, setExam] = useState(null);
  const [session, setSession] = useState(null); // { endsAt(ms), offset, violationCount, maxViolations }
  const [endInfo, setEndInfo] = useState(null);
  const [ack, setAck] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  const [questions, setQuestions] = useState([]);
  const [seqReveal, setSeqReveal] = useState(false);
  const [qid, setQid] = useState(null);
  const [qData, setQData] = useState(null);
  const [qLoading, setQLoading] = useState(false);
  const [lang, setLang] = useState('python');
  const [code, setCode] = useState('');
  const [saveState, setSaveState] = useState('saved');

  const [tab, setTab] = useState('samples');
  const [customInput, setCustomInput] = useState('');
  const [runRes, setRunRes] = useState(null);
  const [subRes, setSubRes] = useState(null);
  const [busy, setBusy] = useState(''); // '' | run | submit
  const [panelOpen, setPanelOpen] = useState(true);
  const [apiErr, setApiErr] = useState('');

  const [warn, setWarn] = useState(null); // { count, max, level }
  const [needFs, setNeedFs] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'finish' | 'reset'
  const [confirmBusy, setConfirmBusy] = useState(false);

  // mutable stores
  const codes = useRef({}); // qid -> lang -> code
  const dirty = useRef(new Set()); // `${qid}|${lang}`
  const qCache = useRef({});
  const cur = useRef({ qid: null, lang: 'python', code: '' });
  cur.current = { qid, lang, code };
  const violating = useRef(false);
  const lastTypedAtRef = useRef(Date.now());

  const remaining = useCountdown(session && session.endsAt, session ? session.offset : 0);

  // ---------------------------------------------------------------- helpers
  const endExam = useCallback((status, reason) => {
    setEndInfo(endMessage(status, reason));
    setPhase('ended');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);

  const applySession = useCallback((s) => {
    setSession({
      endsAt: new Date(s.endsAt).getTime(),
      offset: s.serverNow ? new Date(s.serverNow).getTime() - Date.now() : 0,
      violationCount: s.violationCount,
      maxViolations: s.maxViolations,
    });
  }, []);

  const handleApiError = useCallback(
    (e) => {
      const code = errCode(e);
      if (code === 'SESSION_ELSEWHERE') return setPhase('conflict');
      if (code && code.startsWith('EXAM_') && e.response && e.response.data && e.response.data.extra) {
        const st = e.response.data.extra.status || code.replace('EXAM_', '');
        if (['TERMINATED', 'EXPIRED', 'SUBMITTED'].includes(st)) return endExam(st, e.response.data.extra.reason);
      }
      return null;
    },
    [endExam]
  );

  const flushDraft = useCallback(
    async (keepalive = false) => {
      const { qid: q, lang: l, code: c } = cur.current;
      if (!q) return;
      codes.current[q] = { ...(codes.current[q] || {}), [l]: c };
      const key = `${q}|${l}`;
      if (!dirty.current.has(key)) return;
      const payload = { examId, questionId: q, language: l, code: c };
      if (keepalive) return saveDraftKeepalive(payload);
      try {
        setSaveState('saving');
        await api.post('/code/save-draft', payload);
        dirty.current.delete(key);
        setSaveState('saved');
      } catch (e) {
        setSaveState('error');
        handleApiError(e);
      }
      return undefined;
    },
    [examId, handleApiError]
  );

  // ---------------------------------------------------------------- initial load
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api.get(`/exams/${examId}`);
        if (!alive) return;
        const ex = r.data.exam;
        setExam(ex);
        if (ex.session && ex.session.status !== 'IN_PROGRESS') {
          endExam(ex.session.status, ex.session.reason);
        } else if (ex.canStart || ex.canResume) {
          setPhase('intro');
        } else {
          setFatal(ex.notice || 'This examination cannot be started right now.');
          setPhase('error');
        }
      } catch (e) {
        if (!alive) return;
        setFatal(errMsg(e));
        setPhase('error');
      }
    })();
    return () => {
      alive = false;
    };
  }, [examId, endExam]);

  const loadQuestions = useCallback(async () => {
    const r = await api.get(`/exams/${examId}/questions`);
    setQuestions(r.data.questions);
    setSeqReveal(r.data.sequentialReveal);
    return r.data.questions;
  }, [examId]);

  const selectQuestion = useCallback(
    async (id, list) => {
      if (id === cur.current.qid) return;
      await flushDraft();
      setQLoading(true);
      setApiErr('');
      try {
        let q = qCache.current[id];
        let drafts = codes.current[id];
        let last = null;
        const [qRes, dRes] = await Promise.all([
          q ? null : api.get(`/questions/${id}`, { params: { examId } }),
          drafts ? null : api.get('/code/draft', { params: { examId, questionId: id } }),
        ]);
        if (qRes) {
          q = qRes.data.question;
          qCache.current[id] = q;
        }
        if (dRes) {
          drafts = {};
          dRes.data.drafts.forEach((x) => { drafts[x.language] = x.code; });
          last = dRes.data.lastLanguage;
          codes.current[id] = drafts;
        }
        const allowed = q.languages && q.languages.length ? q.languages : Object.keys(LANGUAGES);
        const prevLang = cur.current.lang;
        const l = last && allowed.includes(last) ? last : allowed.includes(prevLang) ? prevLang : allowed[0];
        setQData(q);
        setQid(id);
        setLang(l);
        setCode(drafts[l] ?? (q.starterCode && q.starterCode[l]) ?? '');
        setRunRes(null);
        setSubRes(null);
        setTab('samples');
        setSaveState('saved');
      } catch (e) {
        if (!handleApiError(e)) setApiErr(errMsg(e));
      } finally {
        setQLoading(false);
      }
      return list;
    },
    [examId, flushDraft, handleApiError]
  );

  // ---------------------------------------------------------------- start / resume
  const start = async () => {
    setStartError('');
    setStarting(true);
    try {
      if (!document.documentElement.requestFullscreen) throw new Error('This browser does not support full-screen mode. Please use a recent desktop version of Chrome, Edge or Firefox.');
      await document.documentElement.requestFullscreen();
      const r = await api.post(`/exams/${examId}/begin`);
      const s = r.data.session;
      if (s.status !== 'IN_PROGRESS') return endExam(s.status, s.reason);
      applySession(s);
      let list = r.data.questions;
      if (list) {
        setQuestions(list);
        setSeqReveal(r.data.sequentialReveal);
      } else {
        list = await loadQuestions();
      }
      setPhase('running');
      const first = list.find((q) => !q.locked);
      if (first) await selectQuestion(first.id, list);
    } catch (e) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (!handleApiError(e)) setStartError(errMsg(e));
    } finally {
      setStarting(false);
    }
    return undefined;
  };

  // ---------------------------------------------------------------- violations
  const sendInfo = useCallback(
    (type, details) => {
      api.post('/exams/violations', { examId, type, ...(details ? { details } : {}) }).catch(() => {});
    },
    [examId]
  );

  const reportViolation = useCallback(
    async (type, details, snapshot) => {
      if (type === 'FULLSCREEN_EXIT') setNeedFs(true);
      if (violating.current) return;
      violating.current = true;
      setTimeout(() => { violating.current = false; }, 1600);
      await flushDraft();
      try {
        const r = await api.post('/exams/violations', {
          examId,
          type,
          ...(details ? { details } : {}),
          ...(snapshot ? { snapshot } : {}),
        });
        const d = r.data;
        setSession((s) => (s ? { ...s, violationCount: d.count } : s));
        if (d.terminated) return endExam('TERMINATED', `Terminated after ${d.count} violations.`);
        if (d.counted) setWarn({ count: d.count, max: d.max, level: d.level, type });
      } catch (e) {
        handleApiError(e);
      }
      return undefined;
    },
    [examId, flushDraft, endExam, handleApiError]
  );

  const handleFaceEvent = useCallback(
    (type, details, snapshot) => {
      if (['LOOKING_AWAY', 'NO_FACE', 'MULTIPLE_FACES', 'FACE_MISMATCH'].includes(type)) {
        return reportViolation(type, details, snapshot);
      }
      return sendInfo(type, details);
    },
    [reportViolation, sendInfo]
  );

  useExamSecurity({ active: phase === 'running', onViolation: reportViolation, onInfo: sendInfo });
  const face = useFaceProctor({
    enabled: phase === 'intro' || phase === 'running',
    trackingActive: phase === 'running',
    lastTypedAtRef,
    onEvent: handleFaceEvent,
  });

  const reenterFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
      setNeedFs(false);
    } catch {
      sendInfo('FULLSCREEN_DENIED');
    }
  };
  useEffect(() => {
    if (phase !== 'running') return undefined;
    const h = () => setNeedFs(!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    h();
    return () => document.removeEventListener('fullscreenchange', h);
  }, [phase]);

  // ---------------------------------------------------------------- heartbeat, autosave, unload
  useEffect(() => {
    if (phase !== 'running') return undefined;
    let stop = false;
    const beat = async () => {
      try {
        const r = await api.post(`/exams/${examId}/heartbeat`);
        if (stop) return;
        const d = r.data;
        if (d.conflict) return setPhase('conflict');
        if (d.status !== 'IN_PROGRESS') return endExam(d.status, d.reason);
        setSession((s) => (s ? { ...s, violationCount: d.violationCount, offset: new Date(d.serverNow).getTime() - Date.now() } : s));
      } catch (e) {
        handleApiError(e);
      }
      return undefined;
    };
    const hb = setInterval(beat, HEARTBEAT_MS);
    const as = setInterval(() => flushDraft(), AUTOSAVE_MS);
    const unload = (e) => {
      flushDraft(true);
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      stop = true;
      clearInterval(hb);
      clearInterval(as);
      window.removeEventListener('beforeunload', unload);
    };
  }, [phase, examId, flushDraft, endExam, handleApiError]);

  // timer reached zero: ask the server (authoritative)
  const expiredOnce = useRef(false);
  useEffect(() => {
    if (phase === 'running' && remaining === 0 && !expiredOnce.current) {
      expiredOnce.current = true;
      (async () => {
        await flushDraft();
        try {
          const r = await api.post(`/exams/${examId}/heartbeat`);
          endExam(r.data.status === 'IN_PROGRESS' ? 'EXPIRED' : r.data.status, r.data.reason);
        } catch {
          endExam('EXPIRED');
        }
      })();
    }
  }, [phase, remaining, examId, flushDraft, endExam]);

  // ---------------------------------------------------------------- editor actions
  const onCode = (v) => {
    setCode(v);
    lastTypedAtRef.current = Date.now();
    dirty.current.add(`${cur.current.qid}|${cur.current.lang}`);
    setSaveState('dirty');
  };

  const changeLang = async (l) => {
    if (l === lang) return;
    await flushDraft();
    const drafts = codes.current[qid] || {};
    setLang(l);
    setCode(drafts[l] ?? (qData.starterCode && qData.starterCode[l]) ?? '');
    cur.current = { qid, lang: l, code: drafts[l] ?? (qData.starterCode && qData.starterCode[l]) ?? '' };
  };

  const doReset = () => {
    const tpl = (qData.starterCode && qData.starterCode[lang]) || '';
    setCode(tpl);
    dirty.current.add(`${qid}|${lang}`);
    setSaveState('dirty');
    setConfirm(null);
  };

  const run = async () => {
    setBusy('run');
    setApiErr('');
    setPanelOpen(true);
    await flushDraft();
    try {
      const useCustom = tab === 'custom';
      const r = await api.post('/code/run', { examId, questionId: qid, language: lang, code, customInput: useCustom ? customInput : null });
      setRunRes(r.data);
      setTab(useCustom ? 'custom' : 'samples');
    } catch (e) {
      if (!handleApiError(e)) setApiErr(errMsg(e));
    } finally {
      setBusy('');
    }
  };

  const submit = async () => {
    setBusy('submit');
    setApiErr('');
    setPanelOpen(true);
    await flushDraft();
    try {
      const r = await api.post('/code/submit', { examId, questionId: qid, language: lang, code });
      setSubRes(r.data.submission);
      setTab('submission');
      await loadQuestions();
    } catch (e) {
      if (!handleApiError(e)) setApiErr(errMsg(e));
    } finally {
      setBusy('');
    }
  };

  const skip = async () => {
    try {
      await api.post(`/exams/${examId}/skip`, { questionId: qid });
      await loadQuestions();
    } catch (e) {
      if (!handleApiError(e)) setApiErr(errMsg(e));
    }
  };

  const finish = async () => {
    setConfirmBusy(true);
    await flushDraft();
    try {
      await api.post(`/exams/${examId}/finish`);
      setConfirm(null);
      endExam('SUBMITTED');
    } catch (e) {
      setConfirm(null);
      if (!handleApiError(e)) setApiErr(errMsg(e));
    } finally {
      setConfirmBusy(false);
    }
  };

  const totalBest = useMemo(() => questions.reduce((a, q) => a + (q.bestMarks || 0), 0), [questions]);
  const idx = questions.findIndex((q) => q.id === qid);
  const curMeta = questions[idx];
  const lowTime = remaining != null && remaining <= 300;

  // ================================================================ renders
  if (phase === 'loading') return <div className="theme-student min-h-full bg-slate-50"><PageLoader /></div>;

  if (phase === 'error')
    return (
      <Centered>
        <XCircle className="mx-auto h-10 w-10 text-red-400" />
        <h1 className="mt-3 text-xl font-semibold text-slate-900">Cannot open examination</h1>
        <p className="mt-2 text-slate-500">{fatal}</p>
        <button className="btn-secondary mt-5" onClick={() => nav('/student')}><ArrowLeft className="h-4 w-4" /> Back to dashboard</button>
      </Centered>
    );

  if (phase === 'ended' && endInfo)
    return (
      <Centered>
        <CheckCircle2 className={`mx-auto h-10 w-10 ${endInfo.tone}`} />
        <h1 className={`mt-3 text-xl font-semibold ${endInfo.tone}`}>{endInfo.title}</h1>
        <p className="mt-2 text-slate-500">{endInfo.body}</p>
        <button className="btn-primary mt-5" onClick={() => nav('/student', { replace: true })}>Back to dashboard</button>
      </Centered>
    );

  if (phase === 'conflict')
    return (
      <Centered>
        <MonitorX className="mx-auto h-10 w-10 text-amber-400" />
        <h1 className="mt-3 text-xl font-semibold text-slate-900">Examination is open in another window</h1>
        <p className="mt-2 text-slate-500">Only one window per account can be active. Close the other window, then reload this page. If the other window is gone, you can take over after about 30 seconds, or ask the invigilator to release your session.</p>
        <button className="btn-primary mt-5" onClick={() => window.location.reload()}>Reload</button>
      </Centered>
    );

  if (phase === 'intro')
    return (
      <Centered wide>
        <h1 className="text-xl font-semibold text-slate-900">{exam.title}</h1>
        <p className="mt-1 text-sm text-slate-500">{user.name} ({user.usn})</p>
        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          <Stat label="Duration" value={`${exam.durationMinutes} min`} />
          <Stat label="Questions" value={exam.questionCount} />
          <Stat label="Total marks" value={exam.totalMarks} />
        </div>
        {exam.instructions && <p className="mt-4 whitespace-pre-wrap rounded-lg bg-white p-3 text-left text-sm text-slate-700">{exam.instructions}</p>}
        <ul className="mt-4 list-disc space-y-1.5 pl-5 text-left text-sm text-slate-700">
          <li>The examination opens in <b>full-screen</b>. Exiting full-screen, switching tabs or switching windows is a violation.</li>
          <li>After <b>{exam.maxViolations} violations</b> the examination is terminated automatically ({exam.maxViolations - 1 > 0 ? `warning${exam.maxViolations > 2 ? 's' : ''} first` : 'no warning'}).</li>
          <li>Copy, paste, cut, right-click and developer-tool shortcuts are blocked and logged.</li>
          <li>Strict webcam proctoring is active. Even briefly looking away, leaving the frame, showing multiple faces, or a face mismatch counts as a violation with a snapshot sent to the invigilator.</li>
          <li>Your code autosaves. If you are disconnected you can resume; the timer keeps running on the server.</li>
          <li>Only the best submission per question counts. Hidden tests are used for marking.</li>
          <li>These browser restrictions are deterrents and cannot guarantee a secure environment. Do not attempt to bypass them.</li>
        </ul>
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-left sm:flex-row sm:items-center">
          <div className="flex shrink-0 items-center gap-2">
            <video ref={face.attachVideo} autoPlay muted playsInline className="h-20 w-28 -scale-x-100 rounded border border-slate-200 bg-slate-200 object-cover" />
            {face.brightnessPhoto && (
              <img src={face.brightnessPhoto} alt="Captured check" className={`h-20 w-28 -scale-x-100 rounded border object-cover ${face.brightnessOk ? 'border-emerald-400' : 'border-red-400'}`} />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
              <span className="inline-flex items-center gap-1">
                {face.mediaStatus === 'ready' ? <Camera className="h-4 w-4 text-emerald-600" /> : <CameraOff className="h-4 w-4 text-amber-600" />}
                {face.mediaStatus === 'ready' ? 'Camera ready' : face.mediaStatus === 'requesting' ? 'Requesting camera & mic...' : 'Camera & mic required'}
              </span>
              {face.micActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 ring-1 ring-emerald-200">
                  <Mic className="h-3 w-3" /> Mic active
                </span>
              )}
              {face.brightnessScore != null && (
                <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs ring-1 ${face.brightnessOk ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>
                  Brightness {face.brightnessScore}/255
                </span>
              )}
            </div>
            <p className={`text-xs ${face.mediaStatus === 'denied' || (face.brightnessScore != null && !face.brightnessOk) ? 'text-red-700' : face.brightnessOk ? 'text-emerald-700' : 'text-slate-500'}`}>
              {face.mediaStatus === 'denied'
                ? face.mediaError
                : face.brightnessMsg || 'Sit in a brightly lit area, then capture a photo to verify lighting before starting.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {face.mediaStatus !== 'ready' && (
                <button type="button" className="btn-secondary btn-sm" onClick={face.requestMedia}>
                  Allow Camera &amp; Mic
                </button>
              )}
              {face.mediaStatus === 'ready' && (
                <button type="button" className={face.brightnessOk ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'} onClick={face.checkBrightness}>
                  <Camera className="h-3.5 w-3.5" /> {face.brightnessPhoto ? 'Recapture Photo' : 'Capture Photo & Check Brightness'}
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="mt-4 flex items-start gap-2 text-left text-sm text-slate-800">
          <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          I have read the instructions and agree to follow the examination rules.
        </label>
        {startError && <div className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{startError}</div>}
        <div className="mt-5 flex justify-center gap-2">
          <button className="btn-secondary" onClick={() => nav('/student')}>Cancel</button>
          <button className="btn-primary" disabled={!ack || starting || face.mediaStatus !== 'ready' || !face.brightnessOk} onClick={start}>
            {starting ? <Spinner className="h-4 w-4" /> : <Maximize className="h-4 w-4" />} {exam.canResume ? 'Resume in full-screen' : 'Start in full-screen'}
          </button>
        </div>
      </Centered>
    );

  // ---------------------------------------------------------------- running
  return (
    <div className="theme-student exam-root flex h-screen flex-col bg-slate-50 text-slate-800">
      {/* top bar */}
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2">
        <div className="hidden min-w-0 max-w-[16rem] truncate text-sm font-semibold text-slate-900 lg:block">{exam.title}</div>
        <div className="flex flex-1 flex-wrap items-center gap-1">
          {questions.map((q, i) => (
            <button
              key={i}
              disabled={q.locked}
              onClick={() => selectQuestion(q.id)}
              title={q.locked ? 'Locked' : `${q.title}${q.bestMarks != null ? ` (best ${q.bestMarks}/${q.maxMarks})` : ''}`}
              className={`relative h-8 w-8 rounded text-xs font-semibold ${q.locked ? 'cursor-not-allowed bg-slate-100 text-zinc-600' : q.id === qid ? 'bg-accent-600 text-white' : q.bestStatus === 'ACCEPTED' ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : q.submissions ? 'bg-amber-100 text-amber-800 hover:bg-amber-200' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
            >
              {q.locked ? <Lock className="mx-auto h-3 w-3" /> : q.position}
            </button>
          ))}
        </div>
        <div className="hidden items-center gap-1.5 sm:flex" title="Webcam & mic proctoring">
          <span className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${face.alert ? 'bg-amber-100 text-amber-800' : face.mediaStatus === 'denied' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'}`}>
            {face.mediaStatus === 'denied' ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
            {face.alert === 'NO_FACE' ? 'No face' : face.alert === 'MULTIPLE_FACES' ? '2+ faces' : face.alert === 'LOOKING_AWAY' ? 'Look away' : face.alert === 'FACE_MISMATCH' ? 'Face check' : face.mediaStatus === 'ready' ? 'Cam OK' : 'Cam off'}
          </span>
          {face.micActive && (
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-1 text-xs text-emerald-700" title="Microphone active">
              <Mic className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
        <div className="hidden text-right text-xs text-slate-500 md:block">
          Score <span className="font-semibold text-slate-800">{Math.round(totalBest * 100) / 100}</span> / {exam.totalMarks}
        </div>
        <div className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${session && session.violationCount > 0 ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'}`} title="Violations">
          <ShieldAlert className="h-4 w-4" /> {session ? session.violationCount : 0}/{session ? session.maxViolations : exam.maxViolations}
        </div>
        <div className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-mono text-sm font-semibold ${lowTime ? 'animate-pulse bg-red-100 text-red-700' : 'bg-slate-100 text-slate-900'}`}>
          <Clock className="h-4 w-4" /> {remaining == null ? '--:--' : fmtClock(remaining)}
        </div>
        <button className="btn-danger btn-sm" onClick={() => setConfirm('finish')}><Send className="h-3.5 w-3.5" /> Finish</button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* problem panel */}
        <aside className="w-[36%] min-w-[280px] max-w-[560px] overflow-y-auto border-r border-slate-200 bg-white p-4">
          {qLoading && <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" /> Loading question...</div>}
          {qData && !qLoading && (
            <div className="space-y-4 text-sm">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-zinc-500">Q{qData.position}</span>
                  <Badge tone={DIFF_TONE[qData.difficulty]}>{qData.difficulty}</Badge>
                  <Badge tone="purple">{TOPIC_LABELS[qData.topic] || qData.topic}</Badge>
                  <span className="ml-auto text-xs text-slate-500">{curMeta && curMeta.bestMarks != null ? `Best ${curMeta.bestMarks}/` : ''}{qData.maxMarks} marks</span>
                </div>
                <h2 className="mt-2 text-lg font-semibold text-slate-900">{qData.title}</h2>
                <div className="mt-1 text-xs text-zinc-500">Time limit {qData.timeLimitSec}s, memory {Math.round(qData.memoryLimitKb / 1024)} MB{curMeta ? `, ${curMeta.submissions} submission(s)` : ''}</div>
              </div>
              <Section title="Problem"><div className="whitespace-pre-wrap text-slate-800">{qData.statement}</div></Section>
              {qData.inputFormat && <Section title="Input format"><div className="whitespace-pre-wrap">{qData.inputFormat}</div></Section>}
              {qData.outputFormat && <Section title="Output format"><div className="whitespace-pre-wrap">{qData.outputFormat}</div></Section>}
              {qData.constraints && <Section title="Constraints"><div className="whitespace-pre-wrap font-mono text-xs">{qData.constraints}</div></Section>}
              {qData.sampleInput !== '' && (
                <div className="grid gap-2">
                  <Box title="Sample input" text={qData.sampleInput} />
                  <Box title="Sample output" text={qData.sampleOutput} />
                </div>
              )}
              {seqReveal && curMeta && idx < questions.length - 1 && questions[idx + 1].locked && (
                <button className="btn-secondary btn-sm" onClick={skip}><SkipForward className="h-3.5 w-3.5" /> Skip and unlock next question</button>
              )}
            </div>
          )}
          {!qData && !qLoading && apiErr && <div className="text-sm text-red-700">{apiErr}</div>}
        </aside>

        {/* editor + results */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
            <select className="input !w-auto !py-1.5" value={lang} onChange={(e) => changeLang(e.target.value)} disabled={!qData}>
              {((qData && qData.languages) || Object.keys(LANGUAGES)).map((l) => <option key={l} value={l}>{LANGUAGES[l]}</option>)}
            </select>
            <button className="btn-ghost btn-sm" onClick={() => setConfirm('reset')} disabled={!qData} title="Reset to starter template"><RotateCcw className="h-3.5 w-3.5" /> Reset</button>
            <span className="text-xs text-zinc-500">{saveState === 'saving' ? 'Saving...' : saveState === 'dirty' ? 'Unsaved changes' : saveState === 'error' ? 'Autosave failed (will retry)' : 'All changes saved'}</span>
            <div className="ml-auto flex gap-2">
              <button className="btn-secondary btn-sm" onClick={run} disabled={!qData || !!busy}>{busy === 'run' ? <Spinner className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} Run code</button>
              <button className="btn-primary btn-sm" onClick={submit} disabled={!qData || !!busy}>{busy === 'submit' ? <Spinner className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />} Submit</button>
            </div>
          </div>
          <div className="min-h-0 flex-1 bg-white">{qData && <CodeEditor pathKey={qid} language={lang} value={code} onChange={onCode} />}</div>

          {/* results panel */}
          <div className={`border-t border-slate-200 bg-white ${panelOpen ? 'h-72' : 'h-9'} flex shrink-0 flex-col`}>
            <div className="flex items-center gap-1 border-b border-slate-200 px-2">
              {[['samples', 'Sample tests'], ['custom', 'Custom input'], ['submission', 'Submission result']].map(([k, label]) => (
                <button key={k} onClick={() => { setTab(k); setPanelOpen(true); }} className={`px-3 py-2 text-xs font-medium ${tab === k && panelOpen ? 'border-b-2 border-accent-600 text-accent-600' : 'text-slate-500 hover:text-slate-800'}`}>{label}</button>
              ))}
              <button className="ml-auto rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setPanelOpen((o) => !o)} aria-label="Toggle results panel">{panelOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}</button>
            </div>
            {panelOpen && (
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {apiErr && <div className="mb-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{apiErr}</div>}
                {busy && <div className="mb-2 flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" /> {busy === 'run' ? 'Running...' : 'Judging against all tests...'}</div>}
                {tab === 'samples' && (runRes && runRes.mode === 'public' ? <ResultList data={runRes} /> : <p className="text-sm text-zinc-500">Press <b>Run code</b> to test against the sample cases.</p>)}
                {tab === 'custom' && (
                  <div className="space-y-3">
                    <div>
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Custom input (stdin)</div>
                      <textarea className="input h-24 font-mono text-xs" value={customInput} onChange={(e) => setCustomInput(e.target.value)} placeholder="Type input here, then press Run code" />
                    </div>
                    {runRes && runRes.mode === 'custom' && <ResultList data={runRes} />}
                  </div>
                )}
                {tab === 'submission' && (subRes ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <StatusBadge status={subRes.status} />
                      <span className="text-sm text-slate-800">Marks <b>{subRes.marks}</b> / {subRes.maxMarks}</span>
                      <span className="text-sm text-slate-500">Passed {subRes.passedCount}/{subRes.totalCount} tests</span>
                      {subRes.maxTimeMs != null && <span className="text-xs text-zinc-500">max {subRes.maxTimeMs} ms</span>}
                    </div>
                    <ResultList data={subRes} />
                  </div>
                ) : <p className="text-sm text-zinc-500">Press <b>Submit</b> to be evaluated against all sample and hidden tests. Your best submission counts.</p>)}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* fullscreen gate */}
      {needFs && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-50/95 p-6 text-center">
          <div className="card max-w-md p-8">
            <Maximize className="mx-auto h-10 w-10 text-amber-500" />
            <h2 className="mt-3 text-xl font-semibold text-slate-900">Full-screen is required</h2>
            <p className="mt-2 text-sm text-slate-500">The timer is still running. Return to full-screen to continue.</p>
            <button className="btn-primary mt-5" onClick={reenterFullscreen}><Maximize className="h-4 w-4" /> Return to full-screen</button>
          </div>
        </div>
      )}

      {/* violation warning */}
      <Modal
        open={!!warn}
        onClose={() => setWarn(null)}
        title={warn && warn.level === 'final' ? 'Final warning' : 'Warning: violation recorded'}
        footer={<button className="btn-primary" onClick={() => setWarn(null)}>I understand</button>}
      >
        {warn && (
          <div className="flex gap-3 text-sm text-slate-700">
            <AlertTriangle className="h-6 w-6 shrink-0 text-red-400" />
            <div>
              <p>
                Violation <b>{warn.count} of {warn.max}</b> recorded
                ({warn.type === 'FULLSCREEN_EXIT'
                  ? 'left full-screen'
                  : warn.type === 'TAB_SWITCH'
                    ? 'switched tab'
                    : warn.type === 'LOOKING_AWAY'
                      ? 'looked away from the screen'
                      : warn.type === 'NO_FACE'
                        ? 'face not visible in camera'
                        : warn.type === 'MULTIPLE_FACES'
                          ? 'multiple faces detected in camera'
                          : warn.type === 'FACE_MISMATCH'
                            ? 'face did not match baseline photo'
                            : 'window lost focus'}).
              </p>
              <p className="mt-2 text-red-700">
                {warn.level === 'final' ? 'One more violation will terminate your examination immediately.' : `Your examination will be terminated after ${warn.max} violations.`}
              </p>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirm === 'finish'}
        title="Finish examination?"
        message="This submits your examination now. You will not be able to return to it. Make sure you have submitted the solutions you want evaluated."
        confirmLabel="Finish examination"
        danger
        busy={confirmBusy}
        onConfirm={finish}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'reset'}
        title="Reset code?"
        message={`Replace your current ${LANGUAGES[lang]} code with the starter template? This cannot be undone.`}
        confirmLabel="Reset code"
        danger
        onConfirm={doReset}
        onCancel={() => setConfirm(null)}
      />

      {/* Always-visible live camera & mic indicator */}
      <div className="pointer-events-none fixed bottom-3 right-3 z-30 flex flex-col items-end gap-1">
        <div className={`overflow-hidden rounded-lg border bg-white shadow-lg ${face.alert ? 'border-amber-400 ring-2 ring-amber-300' : 'border-slate-300'}`}>
          <video ref={face.attachVideo} autoPlay muted playsInline className="h-52 w-72 -scale-x-100 bg-slate-900 object-cover" />
          <div className={`flex items-center justify-between px-2.5 py-1 text-xs font-medium ${face.alert ? 'bg-amber-100 text-amber-800' : face.modelStatus === 'error' ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-700'}`}>
            <span>
              {face.alert
                ? face.alert.replace('_', ' ')
                : face.typingGlance
                  ? 'Typing (looking down)'
                  : face.modelStatus === 'loading'
                    ? 'Loading AI...'
                    : face.modelStatus === 'error'
                      ? 'AI unavailable'
                      : 'Cam Active'}
            </span>
            {face.micActive && <Mic className="h-3.5 w-3.5 text-emerald-600" />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Centered({ children, wide }) {
  return (
    <div className="theme-student flex min-h-full items-center justify-center bg-slate-50 p-4">
      <div className={`card w-full ${wide ? 'max-w-2xl' : 'max-w-md'} p-8 text-center`}>{children}</div>
    </div>
  );
}
const Stat = ({ label, value }) => (
  <div className="rounded-lg bg-white p-3">
    <div className="text-xs uppercase text-zinc-500">{label}</div>
    <div className="text-lg font-semibold text-slate-900">{value}</div>
  </div>
);
const Section = ({ title, children }) => (
  <div>
    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{title}</div>
    {children}
  </div>
);
