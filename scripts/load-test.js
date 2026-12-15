#!/usr/bin/env node
/**
 * Load test: simulates N students (default 70) taking an exam concurrently.
 *
 *   API_URL=http://localhost:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... STUDENTS=70 node scripts/load-test.js
 *
 * It creates LT-prefixed students and one LT exam from the first 15 published questions, publishes and
 * starts it, then every simulated student: logs in, changes password, begins the session, fetches all
 * questions, saves drafts, sends heartbeats, runs sample tests and submits a (correct) solution for
 * SUBMIT_QUESTIONS questions (default 2). Finally it reports latency percentiles and error counts.
 *
 * IMPORTANT: this sends REAL code-execution jobs to whatever Judge0 the server is configured with.
 * Run it against a staging setup, not during a real exam. With the free RapidAPI tier it will hit
 * rate limits, which is useful to know, not a bug in this script. Test data is left in the database
 * (stop the exam and deactivate LT students afterwards if you wish).
 */
const questionsSeed = require('../server/prisma/seed-data/questions');
const API = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '') + '/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const N = parseInt(process.env.STUDENTS || '70', 10);
const SUBMITS = parseInt(process.env.SUBMIT_QUESTIONS || '2', 10);
const RUN = Date.now().toString(36).toUpperCase();
const PW = 'LoadTest1' + RUN.slice(-4);
const refByTitle = new Map(questionsSeed.map((q) => [q.title, q.reference]));

const lat = {}; // label -> [ms]
const errs = {}; // label -> {status: count}
async function call(label, method, path, { token, body, clientId } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (clientId) headers['X-Client-Id'] = clientId;
  if (body) headers['Content-Type'] = 'application/json';
  const t0 = Date.now();
  let status = 0;
  let json = null;
  try {
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    status = res.status;
    try { json = await res.json(); } catch { /* none */ }
  } catch (e) {
    status = -1;
  }
  (lat[label] = lat[label] || []).push(Date.now() - t0);
  if (status < 200 || status >= 300) {
    errs[label] = errs[label] || {};
    errs[label][status] = (errs[label][status] || 0) + 1;
  }
  return { status, body: json };
}
const pct = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!ADMIN_PASSWORD) throw new Error('Set ADMIN_PASSWORD');
  console.log(`Load test: ${N} students against ${API}`);
  let r = await call('admin-login', 'POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: 'admin' } });
  if (r.status !== 200) throw new Error('Admin login failed');
  const A = r.body.token;

  const qs = (await call('admin-questions', 'GET', '/questions', { token: A })).body.questions.filter((q) => q.isActive && q.isPublished);
  if (qs.length < 15) throw new Error(`Need 15 published questions, found ${qs.length}. Run the seed.`);
  const csv = ['name,usn,password,email'];
  for (let i = 1; i <= N; i++) csv.push(`LT Student ${i},LT${RUN}${String(i).padStart(3, '0')},${PW},`);
  const form = new FormData();
  form.append('file', new Blob([csv.join('\n')], { type: 'text/csv' }), 'lt.csv');
  const imp = await fetch(API + '/students/import', { method: 'POST', headers: { Authorization: `Bearer ${A}` }, body: form });
  const impBody = await imp.json();
  const created = impBody.created || [];
  console.log(`Created ${created.length} students`);
  const ids = (await call('admin-students', 'GET', '/students', { token: A })).body.students.filter((s) => s.usn.startsWith(`LT${RUN}`)).map((s) => s.id);

  r = await call('create-exam', 'POST', '/exams', { token: A, body: { title: `LOADTEST ${RUN}`, durationMinutes: 60, questionIds: qs.slice(0, 15).map((q) => q.id), studentIds: ids } });
  if (r.status !== 201) throw new Error('Exam creation failed: ' + JSON.stringify(r.body));
  const examId = r.body.exam.id;
  r = await call('publish', 'POST', `/exams/${examId}/publish`, { token: A });
  if (r.status !== 200) throw new Error('Publish failed: ' + JSON.stringify(r.body));
  await call('start', 'POST', `/exams/${examId}/start`, { token: A });

  const t0 = Date.now();
  let okStudents = 0;
  async function student(i) {
    const usn = `LT${RUN}${String(i).padStart(3, '0')}`;
    const cid = `lt-${RUN}-${i}`;
    await sleep(Math.random() * 3000); // arrival jitter
    let l = await call('student-login', 'POST', '/auth/login', { body: { identifier: usn, password: PW, role: 'student' } });
    if (l.status !== 200) return;
    let T = l.body.token;
    const np = PW + 'x';
    l = await call('change-password', 'POST', '/auth/change-password', { token: T, body: { currentPassword: PW, newPassword: np } });
    if (l.status !== 200) return;
    l = await call('student-login', 'POST', '/auth/login', { body: { identifier: usn, password: np, role: 'student' } });
    T = l.body.token;
    const b = await call('begin', 'POST', `/exams/${examId}/begin`, { token: T, clientId: cid });
    if (b.status !== 200) return;
    const list = (await call('questions-list', 'GET', `/exams/${examId}/questions`, { token: T, clientId: cid })).body;
    if (!list || !list.questions) return;
    let n = 0;
    for (const q of list.questions) {
      if (q.locked) continue;
      const full = await call('question-fetch', 'GET', `/questions/${q.id}?examId=${examId}`, { token: T, clientId: cid });
      await call('save-draft', 'POST', '/code/save-draft', { token: T, clientId: cid, body: { examId, questionId: q.id, language: 'python', code: '# draft\n' } });
      if (n < SUBMITS && full.status === 200) {
        const ref = refByTitle.get(q.title);
        if (ref) {
          await call('run-code', 'POST', '/code/run', { token: T, clientId: cid, body: { examId, questionId: q.id, language: 'python', code: ref } });
          await call('submit', 'POST', '/code/submit', { token: T, clientId: cid, body: { examId, questionId: q.id, language: 'python', code: ref } });
          n++;
        }
      }
      await call('heartbeat', 'POST', `/exams/${examId}/heartbeat`, { token: T, clientId: cid });
      await sleep(200 + Math.random() * 500);
    }
    await call('finish', 'POST', `/exams/${examId}/finish`, { token: T, clientId: cid });
    okStudents++;
  }
  await Promise.all(Array.from({ length: N }, (_, i) => student(i + 1)));
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  console.log(`\nCompleted flow for ${okStudents}/${N} students in ${secs}s\n`);
  console.log('endpoint'.padEnd(18), 'count'.padStart(6), 'p50'.padStart(7), 'p95'.padStart(7), 'max'.padStart(7), '  errors');
  for (const [k, v] of Object.entries(lat)) {
    console.log(k.padEnd(18), String(v.length).padStart(6), `${pct(v, 50)}ms`.padStart(7), `${pct(v, 95)}ms`.padStart(7), `${Math.max(...v)}ms`.padStart(7), '  ' + (errs[k] ? JSON.stringify(errs[k]) : '-'));
  }
  const totalErr = Object.values(errs).reduce((a, o) => a + Object.values(o).reduce((x, y) => x + y, 0), 0);
  console.log(`\nTotal non-2xx responses: ${totalErr}`);
  console.log('Status -1 = network failure; 429 = rate limit (server or Judge0); 502 = Judge0 error; 500 = server error.');
  console.log(`Exam "LOADTEST ${RUN}" and ${N} LT students remain in the database.`);
  process.exit(okStudents === N && totalErr === 0 ? 0 : 1);
})().catch((e) => { console.error('Load test aborted:', e.message); process.exit(2); });
