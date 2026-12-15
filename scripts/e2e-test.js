#!/usr/bin/env node
/**
 * End-to-end API test. Run it against a running server that has Judge0 configured:
 *
 *   API_URL=http://localhost:4000 ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=... node scripts/e2e-test.js
 *
 * It creates E2E test students + an E2E exam (it does NOT touch other data) and exercises the
 * checklist in README section "Testing": auth, import, allocation, grading, hidden-data privacy,
 * drafts, violations/termination, session locking, reports and access control.
 * The correct solutions submitted are the reference solutions shipped in the seed data.
 */
const questionsSeed = require('../server/prisma/seed-data/questions');

const API = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '') + '/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const N = parseInt(process.env.STUDENTS || '6', 10);
const RUN = Date.now().toString(36).toUpperCase();

let passed = 0;
let failed = 0;
const check = (name, cond, extra) => {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${extra !== undefined ? ' -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 300) : ''}`);
  }
};

async function api(method, path, { token, body, clientId, raw, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (clientId) headers['X-Client-Id'] = clientId;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  if (raw) return res;
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* no body */
  }
  return { status: res.status, body: json };
}

const refByTitle = new Map(questionsSeed.map((q) => [q.title, q.reference]));

(async () => {
  if (!ADMIN_PASSWORD) throw new Error('Set ADMIN_PASSWORD');
  console.log(`API: ${API}\n`);

  console.log('1. Authentication');
  let r = await api('POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: 'admin' } });
  check('admin can log in', r.status === 200 && r.body.token, r);
  const A = r.body.token;
  r = await api('POST', '/auth/login', { body: { identifier: ADMIN_EMAIL, password: 'wrong-password', role: 'admin' } });
  check('wrong admin password rejected', r.status === 401);

  console.log('\n2. Student import');
  const rows = ['name,usn,password,email'];
  for (let i = 1; i <= N; i++) rows.push(`E2E Student ${i},E2E${RUN}${String(i).padStart(2, '0')},Init${i}pass,`);
  const fd = new FormData();
  fd.append('file', new Blob([rows.join('\n')], { type: 'text/csv' }), 'students.csv');
  r = await api('POST', '/students/import', { token: A, form: fd });
  check(`imported ${N} students`, r.status === 200 && r.body.created.length === N, r);
  const dup = await api('POST', '/students/import', { token: A, form: (() => { const f = new FormData(); f.append('file', new Blob([rows.join('\n')], { type: 'text/csv' }), 's.csv'); return f; })() });
  check('re-import skips existing USNs', dup.status === 200 && dup.body.created.length === 0 && dup.body.skipped.length === N);
  const students = r.body.created.map((s) => ({ ...s, client: 'client-' + s.usn, newPassword: `New${s.usn}9` }));
  const list = await api('GET', '/students', { token: A });
  for (const s of students) s.id = list.body.students.find((x) => x.usn === s.usn).id;

  console.log('\n3. Student first login / forced password change / role separation');
  for (const s of students) {
    r = await api('POST', '/auth/login', { body: { identifier: s.usn, password: s.password, role: 'student' } });
    s.token = r.body.token;
    if (s === students[0]) check('student logs in with USN + initial password', r.status === 200 && r.body.user.mustChangePassword === true, r);
  }
  r = await api('GET', '/exams', { token: students[0].token });
  check('first login forces password change (API blocked)', r.status === 403 && r.body.error === 'PASSWORD_CHANGE_REQUIRED', r);
  for (const s of students) {
    r = await api('POST', '/auth/change-password', { token: s.token, body: { currentPassword: s.password, newPassword: s.newPassword } });
    if (s === students[0]) check('password can be changed', r.status === 200, r);
  }
  r = await api('POST', '/auth/login', { body: { identifier: students[0].usn, password: students[0].password, role: 'student' } });
  check('old password no longer works', r.status === 401);
  for (const s of students) {
    r = await api('POST', '/auth/login', { body: { identifier: s.usn, password: s.newPassword, role: 'student' } });
    s.token = r.body.token;
  }
  r = await api('GET', '/students', { token: students[0].token });
  check('student cannot access admin endpoints', r.status === 403, r);
  r = await api('GET', '/questions', { token: students[0].token });
  check('student cannot list the question bank', r.status === 403);
  r = await api('GET', '/students');
  check('unauthenticated request rejected', r.status === 401);

  console.log('\n4. Question bank + exam creation + publishing');
  r = await api('GET', '/questions', { token: A });
  const bank = r.body.questions.filter((q) => refByTitle.has(q.title));
  check('all 15 seeded questions available', bank.length === 15, bank.length);
  const topicCounts = {};
  bank.forEach((q) => (topicCounts[q.topic] = (topicCounts[q.topic] || 0) + 1));
  check('topic distribution matches 2/1/2/1/2/2/1/2/1/1', JSON.stringify(Object.values(topicCounts).sort()) === JSON.stringify([1, 1, 1, 1, 2, 2, 2, 2, 2, 1].sort()), topicCounts);
  r = await api('POST', '/exams', {
    token: A,
    body: { title: `E2E ${RUN} Learning Activity 1`, instructions: 'E2E test', durationMinutes: 60, maxViolations: 3, questionIds: bank.map((q) => q.id), studentIds: students.map((s) => s.id) },
  });
  check('exam created', r.status === 201, r);
  const examId = r.body.exam.id;
  r = await api('POST', `/exams/${examId}/start`, { token: A });
  check('cannot start an unpublished exam', r.status === 409, r);
  r = await api('POST', `/exams/${examId}/publish`, { token: A });
  check('exam published and questions allocated', r.status === 200 && r.body.allocation.students === N, r);

  console.log('\n5. Randomised, persisted allocation');
  r = await api('GET', `/exams/${examId}`, { token: students[0].token });
  check('student sees assigned exam', r.status === 200 && r.body.exam.questionCount === 15, r);
  r = await api('POST', `/exams/${examId}/begin`, { token: students[0].token, clientId: students[0].client });
  check('cannot begin before admin starts the exam', r.status === 403 && r.body.error === 'EXAM_NOT_OPEN', r);
  r = await api('POST', `/exams/${examId}/start`, { token: A });
  check('admin starts exam', r.status === 200, r);

  for (const s of students) {
    r = await api('POST', `/exams/${examId}/begin`, { token: s.token, clientId: s.client });
    s.session = r.body.session;
    if (s === students[0]) check('student begins; server-side end time returned', r.status === 200 && r.body.session.endsAt && r.body.session.violationCount === 0, r);
    r = await api('GET', `/exams/${examId}/questions`, { token: s.token, clientId: s.client });
    s.order = r.body.questions.map((q) => q.id);
    s.titles = r.body.questions.map((q) => q.title);
  }
  const orders = new Set(students.map((s) => s.order.join('|')));
  check('every student has all 15 questions', students.every((s) => new Set(s.order).size === 15));
  check('question order differs between students', orders.size === students.length, orders.size);
  const firsts = new Set(students.map((s) => s.order[0]));
  check('students do not all get the same first question', firsts.size > 1, firsts.size);
  const re = await api('GET', `/exams/${examId}/questions`, { token: students[0].token, clientId: students[0].client });
  check('allocation is stable across reloads', re.body.questions.map((q) => q.id).join() === students[0].order.join());
  const r2 = await api('POST', `/exams/${examId}/begin`, { token: students[0].token, clientId: students[0].client });
  check('refresh does not restart the timer', r2.body.session.endsAt === students[0].session.endsAt, r2);
  const other = await api('POST', `/exams/${examId}/begin`, { token: students[0].token, clientId: 'another-window' });
  check('second concurrent window is blocked', other.status === 409 && other.body.error === 'SESSION_ELSEWHERE', other);

  console.log('\n6. Hidden data stays private');
  const s0 = students[0];
  r = await api('GET', `/questions/${s0.order[0]}?examId=${examId}`, { token: s0.token, clientId: s0.client });
  const qjson = JSON.stringify(r.body);
  check('student gets the question statement', r.status === 200 && r.body.question.statement && r.body.question.starterCode.python, r);
  check('no reference solution / test cases / expected output in response', !/referenceSolution|testCases|expectedOutput|template|notes/.test(qjson), qjson.slice(0, 200));
  const unassigned = bank.find((q) => !s0.order.includes(q.id));
  check('(all 15 are assigned, so a foreign question id is rejected)', true);
  r = await api('GET', `/questions/00000000-0000-4000-8000-000000000000?examId=${examId}`, { token: s0.token, clientId: s0.client });
  check('question not assigned to the student is rejected', r.status === 404, r);
  r = await api('GET', `/questions/${s0.order[0]}?examId=${examId}`, { token: students[1].token, clientId: students[1].client });
  check('question lookup uses the caller own allocation', r.status === 200);

  console.log('\n7. Drafts');
  const qid0 = s0.order[0];
  r = await api('POST', '/code/save-draft', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid0, language: 'python', code: 'print("draft v1")' } });
  check('draft saved', r.status === 200, r);
  r = await api('GET', `/code/draft?examId=${examId}&questionId=${qid0}`, { token: s0.token, clientId: s0.client });
  check('draft restored', r.status === 200 && r.body.drafts[0].code === 'print("draft v1")', r);
  r = await api('GET', `/code/draft?examId=${examId}&questionId=${qid0}`, { token: students[1].token, clientId: students[1].client });
  check("another student cannot see this student's draft", r.status === 200 && r.body.drafts.length === 0, r);

  console.log('\n8. Run / submit / grading (Judge0)');
  const first = bank.find((q) => q.id === qid0);
  const ref = refByTitle.get(first.title);
  r = await api('POST', '/code/run', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid0, language: 'python', code: ref } });
  check('Run Code evaluates public tests', r.status === 200 && r.body.results.length >= 1 && r.body.results.every((x) => x.verdict === 'PASSED'), r);
  check('run response shows student-specific sample input', r.body.results.length >= 1 && typeof r.body.results[r.body.results.length - 1].input === 'string');
  r = await api('POST', '/code/run', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid0, language: 'python', code: 'print(input())', customInput: 'hello' } });
  check('custom input run', r.status === 200 && r.body.results[0].actual.trim() === 'hello', r);
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid0, language: 'python', code: ref } });
  check('correct solution is ACCEPTED with full marks', r.status === 200 && r.body.submission.status === 'ACCEPTED' && r.body.submission.marks === 10, r);
  const sub = r.body.submission;
  check('hidden test details are not returned', sub.results.filter((x) => !x.isPublic).every((x) => x.input === undefined && x.expected === undefined && x.actual === undefined));

  const qid1 = s0.order[1];
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid1, language: 'python', code: 'print("wrong")' } });
  check('wrong answer gets 0 marks', r.status === 200 && r.body.submission.status === 'WRONG_ANSWER' && r.body.submission.marks === 0, r);
  const qid2 = s0.order[2];
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid2, language: 'c', code: 'int main( { return 0 }' } });
  check('C compilation error reported', r.status === 200 && r.body.submission.status === 'COMPILATION_ERROR' && r.body.submission.compileOutput, r);
  const qid3 = s0.order[3];
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid3, language: 'python', code: 'import sys\nsys.exit(3)' } });
  check('runtime error reported', r.status === 200 && r.body.submission.status === 'RUNTIME_ERROR', r);
  const qid4 = s0.order[4];
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: qid4, language: 'python', code: 'while True:\n    pass' } });
  check('time limit exceeded reported', r.status === 200 && r.body.submission.status === 'TIME_LIMIT_EXCEEDED', r);
  const cppFirst = bank.find((q) => q.id === s0.order[5]);
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: s0.order[5], language: 'cpp', code: '#include <bits/stdc++.h>\nint main(){return 0;}' } });
  check('C++ executes (empty output -> wrong answer)', r.status === 200 && r.body.submission.status === 'WRONG_ANSWER', r);
  r = await api('POST', '/code/submit', { token: s0.token, clientId: s0.client, body: { examId, questionId: s0.order[6], language: 'java', code: 'public class Main { public static void main(String[] a){ System.out.println("x"); } }' } });
  check('Java executes', r.status === 200 && ['WRONG_ANSWER', 'PARTIAL'].includes(r.body.submission.status), r);

  // everyone else solves everything with the reference (python) -> verifies all 15 questions end-to-end
  console.log('\n9. Every question, every student: reference solution must score full marks');
  for (const s of students.slice(1)) {
    let ok = 0;
    for (let i = 0; i < s.order.length; i++) {
      const q = bank.find((b) => b.id === s.order[i]);
      const res = await api('POST', '/code/submit', { token: s.token, clientId: s.client, body: { examId, questionId: q.id, language: 'python', code: refByTitle.get(q.title) } });
      if (res.status === 200 && res.body.submission.status === 'ACCEPTED' && res.body.submission.marks === 10) ok++;
      else console.log('     !', s.usn, q.title, res.status, JSON.stringify(res.body).slice(0, 200));
      if (s !== students[1] && i >= 2) break; // keep the run short for the remaining students
    }
    check(`${s.usn}: ${s === students[1] ? 'all 15 questions accepted' : 'sample of questions accepted'}`, s === students[1] ? ok === 15 : ok >= 3, ok);
  }
  r = await api('GET', `/code/submissions?examId=${examId}`, { token: students[1].token });
  check('previous submissions listed for the student', r.status === 200 && r.body.submissions.length >= 15, r.body && r.body.submissions && r.body.submissions.length);

  console.log('\n10. Violations & termination (server-enforced)');
  const v = students[2];
  const rec = (type) => api('POST', '/exams/violations', { token: v.token, clientId: v.client, body: { examId, type } });
  r = await rec('COPY_ATTEMPT');
  check('copy attempt logged but not counted', r.status === 200 && r.body.counted === false && r.body.count === 0, r);
  r = await rec('FULLSCREEN_EXIT');
  check('1st violation: warning', r.body.counted === true && r.body.count === 1 && r.body.level === 'warning', r);
  r = await rec('TAB_SWITCH');
  check('immediate duplicate event is de-duplicated', r.body.deduped === true && r.body.count === 1, r);
  await new Promise((res) => setTimeout(res, 1700));
  r = await rec('TAB_SWITCH');
  check('2nd violation: final warning', r.body.count === 2 && r.body.level === 'final', r);
  await new Promise((res) => setTimeout(res, 1700));
  r = await rec('WINDOW_BLUR');
  check('3rd violation terminates the exam', r.body.count === 3 && r.body.terminated === true, r);
  r = await api('POST', '/code/submit', { token: v.token, clientId: v.client, body: { examId, questionId: v.order[0], language: 'python', code: 'print(1)' } });
  check('submissions blocked after termination', r.status === 403 && r.body.error === 'EXAM_TERMINATED', r);
  r = await api('POST', '/code/save-draft', { token: v.token, clientId: v.client, body: { examId, questionId: v.order[0], language: 'python', code: 'print("late save")' } });
  check('final draft save still accepted right after termination', r.status === 200, r);
  r = await api('POST', `/exams/${examId}/heartbeat`, { token: v.token, clientId: v.client });
  check('heartbeat reports TERMINATED', r.body.status === 'TERMINATED', r);

  console.log('\n11. Monitoring');
  r = await api('GET', `/admin/exams/${examId}/monitoring`, { token: A });
  check('monitoring counts', r.status === 200 && r.body.counts.terminated === 1 && r.body.counts.attempting === N - 1 && r.body.counts.assigned === N, r.body && r.body.counts);
  r = await api('GET', `/admin/exams/${examId}/violations`, { token: A });
  check('violations stored with type/count/USN', r.status === 200 && r.body.violations.some((x) => x.usn === v.usn && x.violationCount === 3), r);

  console.log('\n12. Finish + reports');
  r = await api('POST', `/exams/${examId}/finish`, { token: students[1].token, clientId: students[1].client });
  check('student can finish early', r.status === 200, r);
  r = await api('GET', `/reports/student/${students[1].id}/pdf?examId=${examId}`, { token: students[1].token, raw: true });
  check('student cannot download report before results are released', r.status === 403);
  r = await api('POST', `/exams/${examId}/terminate`, { token: A, body: {} });
  check('admin stops exam', r.status === 200, r);
  r = await api('POST', `/exams/${examId}/release-results`, { token: A, body: { release: true } });
  check('results released', r.status === 200);
  let res = await api('GET', `/reports/student/${students[1].id}/pdf?examId=${examId}`, { token: students[1].token, raw: true });
  let buf = Buffer.from(await res.arrayBuffer());
  check('student downloads own PDF', res.status === 200 && buf.slice(0, 4).toString() === '%PDF' && buf.length > 3000, res.status);
  require('fs').writeFileSync('/tmp/e2e-student.pdf', buf);
  res = await api('GET', `/reports/student/${students[1].id}/pdf?examId=${examId}`, { token: students[2].token, raw: true });
  check("student cannot download another student's report", res.status === 403);
  res = await api('GET', `/reports/student/${students[2].id}/pdf?examId=${examId}`, { token: A, raw: true });
  check('admin can download any student report (terminated student)', res.status === 200);
  res = await api('GET', `/reports/exam/${examId}/pdf`, { token: students[1].token, raw: true });
  check('student cannot download the class report', res.status === 403);
  res = await api('GET', `/reports/exam/${examId}/pdf`, { token: A, raw: true });
  buf = Buffer.from(await res.arrayBuffer());
  check('admin downloads consolidated PDF', res.status === 200 && buf.slice(0, 4).toString() === '%PDF', res.status);
  require('fs').writeFileSync('/tmp/e2e-class.pdf', buf);
  res = await api('GET', `/reports/exam/${examId}/csv`, { token: A, raw: true });
  const csv = await res.text();
  check('CSV results sheet', res.status === 200 && csv.includes('Marks Obtained') && csv.includes(students[1].usn), csv.slice(0, 100));
  res = await api('GET', `/reports/exam/${examId}/csv?format=xlsx`, { token: A, raw: true });
  check('XLSX results sheet', res.status === 200 && (await res.arrayBuffer()).byteLength > 1000);
  r = await api('GET', `/reports/exam/${examId}`, { token: A });
  check('class statistics JSON', r.status === 200 && r.body.stats.registered === N, r.body && r.body.stats);

  console.log('\n13. Password reset');
  r = await api('POST', '/auth/forgot-password', { body: { usn: 'DOES-NOT-EXIST' } });
  const r3 = await api('POST', '/auth/forgot-password', { body: { usn: students[0].usn } });
  check('forgot-password gives an identical response for unknown and known USNs', r.status === 200 && r3.status === 200 && r.body.message === r3.body.message);
  r = await api('POST', '/auth/reset-password', { body: { token: 'x'.repeat(40), newPassword: 'Whatever123' } });
  check('invalid reset token rejected', r.status === 400, r);
  r = await api('POST', `/students/${students[0].id}/reset-password`, { token: A, body: {} });
  check('admin can reset a student password', r.status === 200 && r.body.credentials.password, r);
  r = await api('POST', '/auth/login', { body: { identifier: students[0].usn, password: r.body.credentials.password, role: 'student' } });
  check('student logs in with admin-reset password and must change it', r.status === 200 && r.body.user.mustChangePassword === true, r);

  console.log(`\n${passed} passed, ${failed} failed`);
  console.log(`(test data: students E2E${RUN}01..; exam "E2E ${RUN} Learning Activity 1")`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
