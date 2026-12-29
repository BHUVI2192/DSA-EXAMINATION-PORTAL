/**
 * Report analytics. Everything here is derived from recorded evidence (submissions, per-test verdicts,
 * sessions, violations). Items that are interpretations rather than measurements are labelled
 * basis: 'Inferred'; measured facts are labelled basis: 'Measured'.
 */
const prisma = require('../config/prisma');
const { ApiError } = require('../utils/errors');
const { TOPICS, TOPIC_LABELS } = require('../utils/constants');

const TOPIC_TIPS = {
  ARRAYS: 'Practise array boundary conditions (single element, duplicates, empty results), index arithmetic and dynamic-array resizing.',
  STRINGS: 'Review string/record parsing, field access on structures and tie-breaking rules (first occurrence vs last).',
  STACKS: 'Improve stack operations (pop on empty, push order), bracket matching and postfix expression evaluation.',
  QUEUES: 'Review circular queue wrap-around ((rear+1) % capacity), full/empty conditions and size tracking.',
  LINKED_LISTS: 'Practise pointer manipulation: head/tail updates, deleting at either end and keeping prev/next links consistent.',
  BINARY_TREES: 'Review binary tree traversals (inorder, preorder, postorder), building a tree from level-order input and recursion base cases.',
  BST: 'Review BST insertion/search invariants, height computation and skewed-tree behaviour.',
  GRAPHS: 'Practise graph traversal using BFS and DFS, adjacency lists, visited-array handling and disconnected components.',
  HASHING: 'Practise hash maps / frequency tables, handling duplicates and avoiding O(n^2) pair searches.',
  PRIORITY_QUEUES: 'Review heap operations (sift up/down), extract-min on an empty structure and leftist-tree merge.',
};

const NOT_ATTEMPTED = 'Incomplete - not attempted';

function rating(pct, attempted) {
  if (!attempted) return 'Not Attempted';
  if (pct >= 85) return 'Excellent';
  if (pct >= 65) return 'Good';
  if (pct >= 40) return 'Needs Improvement';
  return 'Weak';
}

const round2 = (n) => Math.round(n * 100) / 100;
const firstLine = (s, n = 160) => String(s || '').split('\n').find((l) => l.trim()) ? String(s).split('\n').find((l) => l.trim()).trim().slice(0, n) : '';
const SYNTAX_RE = /syntax\s?error|expected\s.*before|expected\s'?[;)\]}]|';' expected|invalid syntax|unexpected token|IndentationError|missing terminating|reached end of file|class, interface, or enum expected|illegal start of/i;

function analyzeQuestion(q, qs, best, maxMarks) {
  const base = { questionId: q.id, questionTitle: q.title, topic: q.topic, topicLabel: TOPIC_LABELS[q.topic] };
  if (!qs.length) {
    return [{ ...base, category: NOT_ATTEMPTED, detail: 'No submission was made for this question.', improvement: 'Attempt every question: write a brute-force solution first, then optimise.', basis: 'Measured' }];
  }
  if (best.status === 'ACCEPTED') return [];

  const issues = [];
  if (best.status === 'COMPILATION_ERROR') {
    const line = firstLine(best.compileOutput);
    const syntax = SYNTAX_RE.test(best.compileOutput || '');
    issues.push({
      ...base,
      category: syntax ? 'Syntax error' : 'Compilation error',
      detail: `Code did not compile in any of ${qs.length} attempt(s)${line ? `. Compiler message: "${line}"` : ''}.`,
      improvement: 'Compile and run on the sample input before submitting; fix the first compiler error first.',
      basis: 'Measured',
    });
    return issues;
  }

  const res = best.results || [];
  const failed = res.filter((r) => r.verdict !== 'PASSED');
  const rt = failed.filter((r) => r.verdict === 'RUNTIME_ERROR');
  const tle = failed.filter((r) => r.verdict === 'TIME_LIMIT_EXCEEDED');
  const wa = failed.filter((r) => r.verdict === 'WRONG_ANSWER');

  if (rt.length) {
    const e = firstLine((rt.find((r) => r.stderr) || {}).stderr);
    issues.push({ ...base, category: 'Runtime error', detail: `${rt.length} of ${res.length} test(s) crashed${e ? ` (${e})` : ''}.`, improvement: 'Check array/pointer bounds, empty or minimum-size inputs, recursion depth and input parsing.', basis: 'Measured' });
  }
  if (tle.length) {
    issues.push({ ...base, category: 'Time limit exceeded', detail: `${tle.length} test(s) exceeded the time limit. Complexity concern: the approach is too slow for the larger inputs (measured).`, improvement: 'Analyse the time complexity; avoid nested scans where a better data structure or technique applies.', basis: 'Measured' });
  }
  const edge = wa.filter((r) => r.category === 'edge');
  const other = wa.filter((r) => r.category !== 'edge');
  if (edge.length) {
    issues.push({ ...base, category: 'Failed edge cases', detail: `${edge.length} edge-case test(s) produced wrong output (e.g. minimum size, duplicates, boundary values).`, improvement: 'Test minimal inputs (N=1, repeated values, extremes) before submitting.', basis: 'Measured' });
  }
  if (other.length) {
    const publicFail = other.filter((r) => r.isPublic).length;
    if (publicFail) {
      issues.push({ ...base, category: 'Incorrect output', detail: `Output differed from the expected output on ${publicFail} sample test(s) and ${other.length - publicFail} other test(s).`, improvement: 'Trace the sample by hand and compare with your output line by line; check output format.', basis: 'Measured' });
    } else {
      issues.push({ ...base, category: 'Logical error (hidden tests)', detail: `Sample tests passed but ${other.length} hidden test(s) produced wrong output; this suggests a logic or boundary mistake (inferred).`, improvement: 'Re-check the problem constraints and think of inputs your solution may not handle.', basis: 'Inferred' });
    }
  }
  if (!issues.length) {
    issues.push({ ...base, category: 'Incomplete solution', detail: `Passed ${best.passedCount} of ${best.totalCount} tests.`, improvement: 'Re-read the problem statement and check all required outputs.', basis: 'Measured' });
  } else if (best.status === 'PARTIAL') {
    issues.push({ ...base, category: 'Incomplete solution', detail: `Partially correct: passed ${best.passedCount} of ${best.totalCount} tests (${best.marks}/${maxMarks} marks).`, improvement: 'Fix the failing cases listed above to earn full marks.', basis: 'Measured' });
  }
  return issues;
}

function evaluateStudent(exam, link, session, subs) {
  const perQuestion = exam.questions.map((eq) => {
    const q = eq.question;
    const maxMarks = eq.marks ?? q.maxMarks;
    const qs = subs.filter((s) => s.questionId === q.id);
    const best = qs.slice().sort((a, b) => b.marks - a.marks || b.createdAt - a.createdAt)[0] || null;
    const issues = analyzeQuestion(q, qs, best, maxMarks);
    return {
      questionId: q.id,
      title: q.title,
      topic: q.topic,
      maxMarks,
      attempted: qs.length > 0,
      submissions: qs.length,
      marks: best ? best.marks : 0,
      solved: !!best && best.status === 'ACCEPTED',
      status: best ? best.status : 'NOT_ATTEMPTED',
      passed: best ? best.passedCount : 0,
      total: best ? best.totalCount : 0,
      bestLanguage: best ? best.language : null,
      bestCode: best ? best.sourceCode || null : null,
      compileErrors: qs.filter((s) => s.status === 'COMPILATION_ERROR').length,
      issues,
    };
  });

  const maxMarks = perQuestion.reduce((s, p) => s + p.maxMarks, 0);
  const marks = round2(perQuestion.reduce((s, p) => s + p.marks, 0));
  const attempted = perQuestion.filter((p) => p.attempted).length;
  const solved = perQuestion.filter((p) => p.solved).length;
  const totals = {
    maxMarks,
    marks,
    pct: maxMarks ? round2((marks / maxMarks) * 100) : 0,
    attempted,
    solved,
    failed: attempted - solved,
    testsPassed: perQuestion.reduce((s, p) => s + p.passed, 0),
    testsFailed: perQuestion.reduce((s, p) => s + (p.total - p.passed), 0),
    submissions: subs.length,
    compileErrors: subs.filter((s) => s.status === 'COMPILATION_ERROR').length,
  };

  const topics = TOPICS.map((t) => {
    const qs = perQuestion.filter((p) => p.topic === t);
    const tMax = qs.reduce((s, p) => s + p.maxMarks, 0);
    const tMarks = round2(qs.reduce((s, p) => s + p.marks, 0));
    const tAttempted = qs.filter((p) => p.attempted).length;
    const pct = tMax ? round2((tMarks / tMax) * 100) : 0;
    return {
      topic: t,
      label: TOPIC_LABELS[t],
      questions: qs.length,
      attempted: tAttempted,
      solved: qs.filter((p) => p.solved).length,
      marks: tMarks,
      maxMarks: tMax,
      pct,
      rating: qs.length ? rating(pct, tAttempted > 0) : 'No questions',
    };
  });

  const issues = perQuestion.flatMap((p) => p.issues);
  const recommendations = [];
  for (const t of topics) {
    if (t.questions && (t.rating === 'Weak' || t.rating === 'Needs Improvement' || t.rating === 'Not Attempted')) {
      recommendations.push({
        topic: t.topic,
        measured: t.rating === 'Not Attempted' ? `${t.label}: no question was attempted.` : `${t.label}: scored ${t.marks}/${t.maxMarks} (${t.pct}%), rated ${t.rating}.`,
        suggestion: TOPIC_TIPS[t.topic],
      });
    }
  }
  const countCat = (c) => issues.filter((i) => i.category === c).length;
  if (totals.compileErrors > 0) recommendations.push({ measured: `${totals.compileErrors} submission(s) failed to compile.`, suggestion: 'Compile and run on the sample input before every submission and read the first compiler error carefully.' });
  if (countCat('Failed edge cases') > 0) recommendations.push({ measured: `Edge-case tests failed in ${countCat('Failed edge cases')} question(s).`, suggestion: 'Practise boundary conditions: N=1, empty/duplicate values and maximum-size inputs.' });
  if (countCat('Time limit exceeded') > 0) recommendations.push({ measured: `Time limit exceeded in ${countCat('Time limit exceeded')} question(s).`, suggestion: 'Study time complexity and replace brute-force scans with more efficient techniques.' });
  if (countCat('Runtime error') > 0) recommendations.push({ measured: `Runtime errors in ${countCat('Runtime error')} question(s).`, suggestion: 'Check index bounds, null/empty structures and recursion depth.' });
  if (countCat(NOT_ATTEMPTED) > 0) recommendations.push({ measured: `${countCat(NOT_ATTEMPTED)} question(s) were not attempted.`, suggestion: 'Practise time management: attempt every question, starting with a simple correct solution.' });
  if (!recommendations.length) recommendations.push({ measured: 'No weaknesses were identified from this examination\'s results.', suggestion: 'Continue practising mixed-topic problems to maintain performance.' });

  const sessionStatus = session ? session.status : 'NOT_STARTED';
  const completion = {
    NOT_STARTED: 'Not started',
    IN_PROGRESS: 'In progress',
    SUBMITTED: 'Completed',
    EXPIRED: 'Completed (time expired)',
    TERMINATED: 'Terminated (violations)',
  }[sessionStatus];

  return {
    student: link.student,
    session: session
      ? { status: session.status, startedAt: session.startedAt, endsAt: session.endsAt, finishedAt: session.finishedAt, violations: session.violationCount, reason: session.terminationReason }
      : null,
    completion,
    totals,
    perQuestion,
    topics,
    issues,
    recommendations,
  };
}

async function buildExamDataset(examId, { studentId } = {}) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { questions: { include: { question: { select: { id: true, title: true, topic: true, maxMarks: true } } }, orderBy: { position: 'asc' } } },
  });
  if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Examination not found');
  const scope = studentId ? { studentId } : {};
  const [links, sessions, subs] = await Promise.all([
    prisma.examStudent.findMany({ where: { examId, ...scope }, include: { student: { select: { id: true, name: true, usn: true, email: true } } }, orderBy: { student: { usn: 'asc' } } }),
    prisma.examSession.findMany({ where: { examId, ...scope } }),
    prisma.submission.findMany({
      where: { examId, ...scope },
      select: {
        id: true, studentId: true, questionId: true, language: true, status: true, marks: true, passedCount: true, totalCount: true, createdAt: true, compileOutput: true,
        ...(studentId ? { sourceCode: true } : {}),
        results: { select: { verdict: true, category: true, isPublic: true, stderr: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const sessByStudent = new Map(sessions.map((s) => [s.studentId, s]));
  const subsByStudent = new Map();
  for (const s of subs) {
    if (!subsByStudent.has(s.studentId)) subsByStudent.set(s.studentId, []);
    subsByStudent.get(s.studentId).push(s);
  }
  const students = links.map((l) => evaluateStudent(exam, l, sessByStudent.get(l.studentId) || null, subsByStudent.get(l.studentId) || []));
  return { exam, students };
}

const studentSummary = (row) => ({
  marks: row.totals.marks,
  maxMarks: row.totals.maxMarks,
  pct: row.totals.pct,
  solved: row.totals.solved,
  attempted: row.totals.attempted,
  completion: row.completion,
});

const avg = (arr) => (arr.length ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return round2(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}
const topN = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ category: k, count: v }));

function computeClassReport(ds) {
  const { exam, students } = ds;
  const participants = students.filter((s) => s.session);
  const completed = participants.filter((s) => s.session.status !== 'IN_PROGRESS');
  const pcts = participants.map((s) => s.totals.pct);
  const marks = participants.map((s) => s.totals.marks);
  const passed = participants.filter((s) => s.totals.pct >= exam.passPercent);
  const maxMarks = students[0] ? students[0].totals.maxMarks : exam.totalMarks;

  const stats = {
    registered: students.length,
    started: participants.length,
    completed: completed.length,
    notStarted: students.length - participants.length,
    terminated: participants.filter((s) => s.session.status === 'TERMINATED').length,
    completionRate: students.length ? round2((completed.length / students.length) * 100) : 0,
    maxMarks,
    average: avg(marks),
    averagePct: avg(pcts),
    highest: marks.length ? Math.max(...marks) : 0,
    lowest: marks.length ? Math.min(...marks) : 0,
    median: median(marks),
    passPercent: exam.passPercent,
    passed: passed.length,
    failed: participants.length - passed.length,
    passRate: participants.length ? round2((passed.length / participants.length) * 100) : 0,
  };

  const questionStats = exam.questions.map((eq) => {
    const q = eq.question;
    const rows = participants.map((s) => s.perQuestion.find((p) => p.questionId === q.id));
    const solved = rows.filter((r) => r && r.solved).length;
    const attempted = rows.filter((r) => r && r.attempted).length;
    const maxM = eq.marks ?? q.maxMarks;
    return {
      questionId: q.id,
      title: q.title,
      topic: q.topic,
      maxMarks: maxM,
      attempted,
      solved,
      avgPct: participants.length ? round2((rows.reduce((s, r) => s + (r ? r.marks : 0), 0) / (participants.length * maxM)) * 100) : 0,
      failRate: participants.length ? round2(((participants.length - solved) / participants.length) * 100) : 0,
    };
  });

  const topicAnalysis = TOPICS.map((t) => {
    const rows = participants.map((s) => s.topics.find((x) => x.topic === t)).filter((x) => x && x.questions);
    const errs = new Map();
    for (const s of participants) {
      for (const i of s.issues) if (i.topic === t) errs.set(i.category, (errs.get(i.category) || 0) + 1);
    }
    const qStats = questionStats.filter((q) => q.topic === t);
    const hardest = qStats.slice().sort((a, b) => a.avgPct - b.avgPct)[0] || null;
    return {
      topic: t,
      label: TOPIC_LABELS[t],
      questions: qStats.length,
      avgMarks: avg(rows.map((r) => r.marks)),
      maxMarks: rows[0] ? rows[0].maxMarks : qStats.reduce((s, q) => s + q.maxMarks, 0),
      avgPct: avg(rows.map((r) => r.pct)),
      performingWell: rows.filter((r) => r.pct >= 65).length,
      needImprovement: rows.filter((r) => r.pct < 65).length,
      commonErrors: topN(errs, 3),
      hardestQuestion: hardest ? { title: hardest.title, avgPct: hardest.avgPct } : null,
    };
  });

  const mistakes = new Map();
  for (const s of participants) for (const i of s.issues) if (i.category !== NOT_ATTEMPTED) mistakes.set(i.category, (mistakes.get(i.category) || 0) + 1);

  const improvement = {
    needSupport: participants
      .filter((s) => s.totals.pct < exam.passPercent)
      .sort((a, b) => a.totals.pct - b.totals.pct)
      .map((s) => ({ name: s.student.name, usn: s.student.usn, pct: s.totals.pct, weakTopics: s.topics.filter((t) => t.rating === 'Weak').map((t) => t.label) })),
    weakTopics: topicAnalysis.filter((t) => t.questions && t.avgPct < 50).sort((a, b) => a.avgPct - b.avgPct).map((t) => ({ label: t.label, avgPct: t.avgPct })),
    commonMistakes: topN(mistakes, 8),
    highestFailureQuestions: questionStats.slice().sort((a, b) => b.failRate - a.failRate).slice(0, 5),
    strong: participants
      .filter((s) => s.totals.pct >= 75)
      .sort((a, b) => b.totals.pct - a.totals.pct)
      .slice(0, 15)
      .map((s) => ({ name: s.student.name, usn: s.student.usn, pct: s.totals.pct })),
  };

  return { exam, stats, topicAnalysis, questionStats, improvement, students };
}

function resultRows(ds) {
  return ds.students.map((s) => ({
    'Student Name': s.student.name,
    USN: s.student.usn,
    'Marks Obtained': s.totals.marks,
    'Maximum Marks': s.totals.maxMarks,
    'Percentage': s.totals.pct,
    'Questions Attempted': s.totals.attempted,
    'Questions Solved': s.totals.solved,
    'Questions Failed': s.totals.failed,
    'Test Cases Passed': s.totals.testsPassed,
    'Test Cases Failed': s.totals.testsFailed,
    Submissions: s.totals.submissions,
    Violations: s.session ? s.session.violations : 0,
    'Completion Status': s.completion,
    ...Object.fromEntries(s.topics.map((t) => [`${t.label} (%)`, t.questions ? t.pct : ''])),
  }));
}

module.exports = { buildExamDataset, computeClassReport, evaluateStudent, studentSummary, resultRows, rating, TOPIC_TIPS };
