const prisma = require('../config/prisma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { syncExamWindows } = require('../services/examService');

const ONLINE_MS = 2 * 60 * 1000;

exports.monitoring = asyncHandler(async (req, res) => {
  await syncExamWindows();
  const examId = req.params.id;
  const exam = await prisma.exam.findUnique({ where: { id: examId }, include: { _count: { select: { questions: true } } } });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');

  const [links, sessions, subs, onlineCount, totalStudents, activeStudents] = await Promise.all([
    prisma.examStudent.findMany({ where: { examId }, include: { student: { select: { id: true, name: true, usn: true, lastSeenAt: true, isActive: true } } }, orderBy: { student: { usn: 'asc' } } }),
    prisma.examSession.findMany({ where: { examId } }),
    prisma.submission.findMany({ where: { examId }, select: { studentId: true, questionId: true, marks: true, status: true } }),
    prisma.student.count({ where: { lastSeenAt: { gt: new Date(Date.now() - ONLINE_MS) } } }),
    prisma.student.count(),
    prisma.student.count({ where: { isActive: true } }),
  ]);

  const sMap = new Map(sessions.map((s) => [s.studentId, s]));
  const progress = new Map(); // studentId -> { best: Map(questionId -> {marks,status}), }
  for (const s of subs) {
    if (!progress.has(s.studentId)) progress.set(s.studentId, new Map());
    const m = progress.get(s.studentId);
    const b = m.get(s.questionId);
    if (!b || s.marks > b.marks) m.set(s.questionId, { marks: s.marks, status: s.status });
  }

  const now = Date.now();
  const rows = links.map((l) => {
    const ses = sMap.get(l.studentId);
    const best = progress.get(l.studentId) || new Map();
    const marks = [...best.values()].reduce((a, b) => a + b.marks, 0);
    return {
      studentId: l.studentId,
      name: l.student.name,
      usn: l.student.usn,
      online: !!l.student.lastSeenAt && now - l.student.lastSeenAt.getTime() < ONLINE_MS,
      lastSeenAt: l.student.lastSeenAt,
      allowMultiSession: l.allowMultiSession,
      status: ses ? ses.status : 'NOT_STARTED',
      startedAt: ses ? ses.startedAt : null,
      endsAt: ses ? ses.endsAt : null,
      finishedAt: ses ? ses.finishedAt : null,
      violations: ses ? ses.violationCount : 0,
      terminationReason: ses ? ses.terminationReason : null,
      questionsAttempted: best.size,
      questionsSolved: [...best.values()].filter((b) => b.status === 'ACCEPTED').length,
      marks: Math.round(marks * 100) / 100,
      lastHeartbeatAt: ses ? ses.lastHeartbeatAt : null,
    };
  });

  const count = (fn) => rows.filter(fn).length;
  res.json({
    exam: { id: exam.id, title: exam.title, status: exam.status, totalMarks: exam.totalMarks, durationMinutes: exam.durationMinutes, questionCount: exam._count.questions, resultsReleased: exam.resultsReleased, maxViolations: exam.maxViolations },
    serverNow: new Date(),
    counts: {
      totalRegistered: totalStudents,
      activeAccounts: activeStudents,
      assigned: rows.length,
      loggedIn: onlineCount,
      attempting: count((r) => r.status === 'IN_PROGRESS'),
      submitted: count((r) => r.status === 'SUBMITTED' || r.status === 'EXPIRED'),
      notStarted: count((r) => r.status === 'NOT_STARTED'),
      completed: count((r) => ['SUBMITTED', 'EXPIRED', 'TERMINATED'].includes(r.status)),
      terminated: count((r) => r.status === 'TERMINATED'),
    },
    students: rows,
  });
});

function unpackDetails(raw) {
  if (!raw) return { detailsText: null, snapshot: null };
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      return { detailsText: parsed.text || null, snapshot: parsed.snapshot || null };
    } catch {
      /* fall through */
    }
  }
  return { detailsText: raw, snapshot: null };
}

exports.violations = asyncHandler(async (req, res) => {
  const where = { examId: req.params.id };
  if (req.query.studentId) where.studentId = String(req.query.studentId);
  const violations = await prisma.examViolation.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, studentId: true, usn: true, type: true, counted: true, violationCount: true, details: true, createdAt: true, student: { select: { name: true } } },
  });
  res.json({
    violations: violations.map(({ student, details, ...v }) => ({
      ...v,
      name: student.name,
      ...unpackDetails(details),
    })),
  });
});
