const prisma = require('../config/prisma');
const env = require('../config/env');
const { ApiError, asyncHandler } = require('../utils/errors');
const { audit } = require('../services/audit');
const { allocateAll, resetAllocation } = require('../services/allocation');
const { ensureExpected } = require('../services/grading');
const svc = require('../services/examService');
const { COUNTED_VIOLATIONS } = require('../validators/schemas');

const toDate = (v) => (v ? new Date(v) : v === null ? null : undefined);

async function computeTotal(examId) {
  const eqs = await prisma.examQuestion.findMany({ where: { examId }, include: { question: { select: { maxMarks: true } } } });
  return eqs.reduce((s, e) => s + (e.marks ?? e.question.maxMarks), 0);
}

async function checkQuestions(questionIds) {
  const unique = [...new Set(questionIds)];
  const qs = await prisma.question.findMany({ where: { id: { in: unique } }, select: { id: true } });
  if (qs.length !== unique.length) throw new ApiError(400, 'BAD_QUESTIONS', 'Some selected questions do not exist');
  return unique;
}

async function replaceQuestions(tx, examId, questionIds, marks = {}) {
  await tx.examQuestion.deleteMany({ where: { examId } });
  await tx.examQuestion.createMany({ data: questionIds.map((qid, i) => ({ examId, questionId: qid, position: i, marks: marks[qid] ?? null })) });
}

// ------------------------------------------------------------------ admin
exports.create = asyncHandler(async (req, res) => {
  const b = req.body;
  const questionIds = await checkQuestions(b.questionIds);
  let studentIds = b.studentIds || [];
  if (b.allStudents) studentIds = (await prisma.student.findMany({ where: { isActive: true }, select: { id: true } })).map((s) => s.id);
  if (b.startTime && b.endTime && new Date(b.endTime) <= new Date(b.startTime)) throw new ApiError(400, 'BAD_WINDOW', 'End time must be after start time');

  const exam = await prisma.$transaction(async (tx) => {
    const e = await tx.exam.create({
      data: {
        title: b.title,
        instructions: b.instructions || null,
        durationMinutes: b.durationMinutes,
        startTime: toDate(b.startTime) || null,
        endTime: toDate(b.endTime) || null,
        maxViolations: b.maxViolations,
        passPercent: b.passPercent,
        sequentialReveal: b.sequentialReveal,
        maxSubmissionsPerQuestion: b.maxSubmissionsPerQuestion,
      },
    });
    await replaceQuestions(tx, e.id, questionIds, b.questionMarks);
    if (studentIds.length) await tx.examStudent.createMany({ data: studentIds.map((studentId) => ({ examId: e.id, studentId })), skipDuplicates: true });
    return e;
  });
  const totalMarks = await computeTotal(exam.id);
  await prisma.exam.update({ where: { id: exam.id }, data: { totalMarks } });
  await audit(req, 'EXAM_CREATED', 'Exam', exam.id, { title: exam.title });
  res.status(201).json({ exam: { ...exam, totalMarks } });
});

exports.patch = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.findUnique({ where: { id: req.params.id } });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  const b = req.body;
  if ((b.questionIds || b.questionMarks) && exam.status !== 'DRAFT') {
    throw new ApiError(409, 'EXAM_LOCKED', 'Questions can only be changed while the examination is a draft');
  }
  if (b.studentIds && exam.status !== 'DRAFT') {
    throw new ApiError(409, 'EXAM_LOCKED', 'Use "Add students" once the examination is published');
  }
  const data = {};
  for (const k of ['title', 'instructions', 'durationMinutes', 'maxViolations', 'passPercent', 'sequentialReveal', 'maxSubmissionsPerQuestion']) if (b[k] !== undefined) data[k] = b[k];
  if (b.startTime !== undefined) data.startTime = toDate(b.startTime);
  if (b.endTime !== undefined) data.endTime = toDate(b.endTime);
  const st = data.startTime !== undefined ? data.startTime : exam.startTime;
  const en = data.endTime !== undefined ? data.endTime : exam.endTime;
  if (st && en && en <= st) throw new ApiError(400, 'BAD_WINDOW', 'End time must be after start time');

  await prisma.$transaction(async (tx) => {
    await tx.exam.update({ where: { id: exam.id }, data });
    if (b.questionIds) {
      const ids = await checkQuestions(b.questionIds);
      const marks = b.questionMarks || {};
      await replaceQuestions(tx, exam.id, ids, marks);
    }
    if (b.studentIds) {
      await tx.examStudent.deleteMany({ where: { examId: exam.id, studentId: { notIn: b.studentIds } } });
      await tx.examStudent.createMany({ data: b.studentIds.map((studentId) => ({ examId: exam.id, studentId })), skipDuplicates: true });
    }
  });
  const totalMarks = await computeTotal(exam.id);
  const updated = await prisma.exam.update({ where: { id: exam.id }, data: { totalMarks } });
  await audit(req, 'EXAM_UPDATED', 'Exam', exam.id, data);
  res.json({ exam: updated });
});

exports.remove = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.findUnique({ where: { id: req.params.id }, select: { id: true, title: true } });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  await prisma.exam.delete({ where: { id: exam.id } });
  await audit(req, 'EXAM_DELETED', 'Exam', exam.id, { title: exam.title });
  res.json({ message: 'Examination deleted' });
});

exports.addStudents = asyncHandler(async (req, res) => {
  await prisma.examStudent.createMany({ data: req.body.studentIds.map((studentId) => ({ examId: req.params.id, studentId })), skipDuplicates: true });
  await audit(req, 'EXAM_STUDENTS_ADDED', 'Exam', req.params.id, { count: req.body.studentIds.length });
  res.json({ message: 'Students added' });
});

exports.removeStudent = asyncHandler(async (req, res) => {
  const started = await prisma.examSession.findUnique({ where: { examId_studentId: { examId: req.params.id, studentId: req.params.studentId } } });
  if (started) throw new ApiError(409, 'ALREADY_STARTED', 'This student has already started the examination');
  await prisma.examStudent.deleteMany({ where: { examId: req.params.id, studentId: req.params.studentId } });
  res.json({ message: 'Student removed' });
});

exports.publish = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.findUnique({
    where: { id: req.params.id },
    include: { questions: { include: { question: true } }, _count: { select: { students: true } } },
  });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  if (exam.status !== 'DRAFT') throw new ApiError(409, 'ALREADY_PUBLISHED', 'This examination is already published');
  const problems = [];
  if (exam.questions.length !== env.EXAM_QUESTION_COUNT) problems.push(`it must contain exactly ${env.EXAM_QUESTION_COUNT} questions (has ${exam.questions.length})`);
  const bad = exam.questions.filter((e) => !e.question.isActive || !e.question.isPublished);
  if (bad.length) problems.push(`these questions are not active+published: ${bad.map((b) => b.question.title).join(', ')}`);
  if (exam._count.students === 0) problems.push('no students are selected');
  if (problems.length) throw new ApiError(400, 'NOT_PUBLISHABLE', `Cannot publish: ${problems.join('; ')}.`);

  const totalMarks = await computeTotal(exam.id);
  await prisma.exam.update({ where: { id: exam.id }, data: { status: 'PUBLISHED', totalMarks } });
  const allocation = await allocateAll(exam.id);
  await audit(req, 'EXAM_PUBLISHED', 'Exam', exam.id, allocation);
  res.json({ message: 'Examination published and questions allocated', allocation, totalMarks });
});

exports.start = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.findUnique({ where: { id: req.params.id } });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  if (!['PUBLISHED', 'STOPPED', 'RUNNING'].includes(exam.status)) throw new ApiError(409, 'NOT_PUBLISHED', 'Publish the examination before starting it');
  const allocation = await allocateAll(exam.id); // covers students added after publishing
  await prisma.exam.update({ where: { id: exam.id }, data: { status: 'RUNNING' } });
  await audit(req, 'EXAM_STARTED', 'Exam', exam.id);
  res.json({ message: 'Examination is now running. Students can begin.', allocation });
});

// Stop the whole exam, or (with studentId) terminate one student's session.
exports.terminate = asyncHandler(async (req, res) => {
  const { studentId, reason } = req.body;
  if (studentId) {
    const s = await prisma.examSession.findUnique({ where: { examId_studentId: { examId: req.params.id, studentId } } });
    if (!s) throw new ApiError(404, 'NO_SESSION', 'This student has not started the examination');
    await svc.finalizeSession(s.id, 'TERMINATED', reason || 'Terminated by administrator');
    await audit(req, 'SESSION_TERMINATED', 'Exam', req.params.id, { studentId, reason });
    return res.json({ message: 'Student session terminated' });
  }
  const closed = await svc.stopExam(req.params.id, reason || 'Examination stopped by administrator');
  await audit(req, 'EXAM_STOPPED', 'Exam', req.params.id, { sessionsClosed: closed });
  res.json({ message: `Examination stopped. ${closed} active session(s) were closed.` });
});

exports.releaseResults = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.update({ where: { id: req.params.id }, data: { resultsReleased: req.body.release } });
  await audit(req, req.body.release ? 'RESULTS_RELEASED' : 'RESULTS_HIDDEN', 'Exam', exam.id);
  res.json({ exam: { id: exam.id, resultsReleased: exam.resultsReleased } });
});

// Pre-compute expected outputs for every student/question so the exam hour has less Judge0 load.
exports.pregenerate = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.findUnique({ where: { id: req.params.id }, include: { questions: { include: { question: true } } } });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  await allocateAll(exam.id);
  let computed = 0;
  for (const eq of exam.questions) {
    const tests = await prisma.generatedTestCase.findMany({ where: { examId: exam.id, questionId: eq.questionId, expectedOutput: null } });
    for (let i = 0; i < tests.length; i += 20) {
      const slice = tests.slice(i, i + 20);
      await ensureExpected(eq.question, slice);
      computed += slice.length;
    }
  }
  await audit(req, 'EXAM_PREGENERATED', 'Exam', exam.id, { computed });
  res.json({ message: `Computed expected outputs for ${computed} generated test case(s).`, computed });
});

exports.reallocate = asyncHandler(async (req, res) => {
  await resetAllocation(req.params.id);
  const allocation = await allocateAll(req.params.id);
  await audit(req, 'EXAM_REALLOCATED', 'Exam', req.params.id, allocation);
  res.json({ message: 'Questions re-allocated', allocation });
});

exports.setStudentOptions = asyncHandler(async (req, res) => {
  const link = await prisma.examStudent.update({
    where: { examId_studentId: { examId: req.params.id, studentId: req.params.studentId } },
    data: { allowMultiSession: req.body.allowMultiSession },
  });
  await audit(req, 'EXAM_STUDENT_OPTIONS', 'Exam', req.params.id, { studentId: req.params.studentId, ...req.body });
  res.json({ link });
});

exports.resetSession = asyncHandler(async (req, res) => {
  await prisma.examSession.updateMany({ where: { examId: req.params.id, studentId: req.params.studentId, status: 'IN_PROGRESS' }, data: { activeClientId: null, lastHeartbeatAt: null } });
  await audit(req, 'SESSION_RESET', 'Exam', req.params.id, { studentId: req.params.studentId });
  res.json({ message: 'Session released. The student can reconnect from any window.' });
});

exports.reenableSession = asyncHandler(async (req, res) => {
  const exam = await prisma.exam.findUnique({ where: { id: req.params.id } });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  const session = await prisma.examSession.findUnique({
    where: { examId_studentId: { examId: req.params.id, studentId: req.params.studentId } },
  });
  if (!session) throw new ApiError(404, 'NO_SESSION', 'This student has no session to re-enable');
  if (session.status !== 'TERMINATED') {
    throw new ApiError(409, 'NOT_TERMINATED', 'Only terminated sessions can be re-enabled');
  }
  const now = new Date();
  const nextEndsAt = session.endsAt > now ? session.endsAt : new Date(now.getTime() + exam.durationMinutes * 60000);
  await prisma.examSession.update({
    where: { id: session.id },
    data: {
      status: 'IN_PROGRESS',
      violationCount: 0,
      terminationReason: null,
      finishedAt: null,
      activeClientId: null,
      lastHeartbeatAt: null,
      endsAt: nextEndsAt,
    },
  });
  await audit(req, 'SESSION_REENABLED', 'Exam', req.params.id, { studentId: req.params.studentId });
  res.json({ message: 'Session re-enabled. The student can resume their examination.' });
});

// ------------------------------------------------------------------ shared reads
exports.list = asyncHandler(async (req, res) => {
  await svc.syncExamWindows();
  if (req.user.role === 'admin') {
    const exams = await prisma.exam.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { students: true, questions: true, sessions: true } } } });
    return res.json({ exams });
  }
  const links = await prisma.examStudent.findMany({
    where: { studentId: req.user.id, exam: { status: { in: ['PUBLISHED', 'RUNNING', 'STOPPED'] } } },
    include: { exam: { include: { _count: { select: { questions: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  const sessions = await prisma.examSession.findMany({ where: { studentId: req.user.id, examId: { in: links.map((l) => l.examId) } } });
  const sMap = new Map(sessions.map((s) => [s.examId, s]));
  res.json({ exams: links.map((l) => studentExamView(l.exam, sMap.get(l.examId))) });
});

function studentExamView(exam, session) {
  const w = svc.windowCheck(exam, new Date());
  return {
    id: exam.id,
    title: exam.title,
    instructions: exam.instructions,
    durationMinutes: exam.durationMinutes,
    questionCount: exam._count ? exam._count.questions : undefined,
    totalMarks: exam.totalMarks,
    maxViolations: exam.maxViolations,
    status: exam.status,
    startTime: exam.startTime,
    endTime: exam.endTime,
    resultsReleased: exam.resultsReleased,
    canStart: !session && w.ok,
    canResume: !!session && session.status === 'IN_PROGRESS' && new Date() < session.endsAt,
    notice: !session && !w.ok ? w.reason : null,
    session: session ? { status: session.status, startedAt: session.startedAt, endsAt: session.endsAt, violationCount: session.violationCount, finishedAt: session.finishedAt, reason: session.terminationReason } : null,
  };
}

exports.get = asyncHandler(async (req, res) => {
  await svc.syncExamWindows();
  const exam = await prisma.exam.findUnique({
    where: { id: req.params.id },
    include: {
      questions: { include: { question: { select: { id: true, title: true, topic: true, difficulty: true, maxMarks: true, isPublished: true, isActive: true } } }, orderBy: { position: 'asc' } },
      _count: { select: { students: true, questions: true } },
    },
  });
  if (!exam) throw new ApiError(404, 'NOT_FOUND', 'Examination not found');
  if (req.user.role === 'admin') return res.json({ exam });

  const link = await prisma.examStudent.findUnique({ where: { examId_studentId: { examId: exam.id, studentId: req.user.id } } });
  if (!link || exam.status === 'DRAFT') throw new ApiError(404, 'EXAM_NOT_FOUND', 'Examination not found or not assigned to you');
  const session = await prisma.examSession.findUnique({ where: { examId_studentId: { examId: exam.id, studentId: req.user.id } } });
  res.json({ exam: studentExamView(exam, session) });
});

async function getStudentQuestionsList(examId, studentId) {
  const [assignments, subs, eqs] = await Promise.all([
    prisma.studentQuestionAssignment.findMany({
      where: { examId, studentId },
      orderBy: { position: 'asc' },
      include: { question: { select: { id: true, title: true, topic: true, difficulty: true, maxMarks: true } } },
    }),
    prisma.submission.findMany({ where: { examId, studentId }, select: { questionId: true, marks: true, status: true } }),
    prisma.examQuestion.findMany({ where: { examId } }),
  ]);
  const marksOf = new Map(eqs.map((e) => [e.questionId, e.marks]));
  const best = new Map();
  const count = new Map();
  for (const s of subs) {
    count.set(s.questionId, (count.get(s.questionId) || 0) + 1);
    const b = best.get(s.questionId);
    if (!b || s.marks > b.marks) best.set(s.questionId, s);
  }
  return assignments.map((a) =>
    a.unlocked
      ? {
          id: a.question.id,
          position: a.position + 1,
          title: a.question.title,
          topic: a.question.topic,
          difficulty: a.question.difficulty,
          maxMarks: marksOf.get(a.questionId) ?? a.question.maxMarks,
          locked: false,
          submissions: count.get(a.questionId) || 0,
          bestMarks: best.has(a.questionId) ? best.get(a.questionId).marks : null,
          bestStatus: best.has(a.questionId) ? best.get(a.questionId).status : null,
        }
      : { position: a.position + 1, locked: true }
  );
}

// ------------------------------------------------------------------ student exam lifecycle
exports.begin = asyncHandler(async (req, res) => {
  const clientId = req.headers['x-client-id'];
  if (!clientId) throw new ApiError(400, 'CLIENT_ID_REQUIRED', 'Missing X-Client-Id header');
  const { exam, link } = await svc.loadExamForStudent(req.params.id, req.user.id);
  if (exam.status === 'PUBLISHED' || (exam.endTime && new Date() >= exam.endTime)) {
    await svc.syncExamWindows();
  }
  const session = await svc.beginSession({ exam, link, student: { id: req.user.id }, clientId: String(clientId), ip: req.ip });
  const [questions] = await Promise.all([
    getStudentQuestionsList(exam.id, req.user.id),
    audit(req, 'EXAM_SESSION_BEGIN', 'Exam', exam.id),
  ]);
  res.json({ session: sessionView(session, exam), sequentialReveal: exam.sequentialReveal, questions });
});

const sessionView = (session, exam) => ({
  status: session.status,
  startedAt: session.startedAt,
  endsAt: session.endsAt,
  serverNow: new Date(),
  violationCount: session.violationCount,
  maxViolations: exam.maxViolations,
  reason: session.terminationReason,
});

exports.heartbeat = asyncHandler(async (req, res) => {
  const { exam, link } = await svc.loadExamForStudent(req.params.id, req.user.id);
  let session = await prisma.examSession.findUnique({ where: { examId_studentId: { examId: exam.id, studentId: req.user.id } } });
  if (!session) throw new ApiError(404, 'NO_SESSION', 'No session');
  const now = new Date();
  if (session.status === 'IN_PROGRESS' && now > session.endsAt) {
    await svc.finalizeSession(session.id, 'EXPIRED', 'Time expired', session.endsAt);
    session = await prisma.examSession.findUnique({ where: { id: session.id } });
  }
  let conflict = false;
  if (session.status === 'IN_PROGRESS') {
    const cid = req.headers['x-client-id'];
    if (!link.allowMultiSession && session.activeClientId && session.activeClientId !== cid) conflict = true;
    else session = await prisma.examSession.update({ where: { id: session.id }, data: { lastHeartbeatAt: now, activeClientId: link.allowMultiSession ? session.activeClientId : cid } });
  }
  res.json({ ...sessionView(session, exam), conflict, examStatus: exam.status });
});

exports.finish = asyncHandler(async (req, res) => {
  await svc.finalizeSession(req.examSession.id, 'SUBMITTED', 'Submitted by student');
  await audit(req, 'EXAM_FINISHED', 'Exam', req.exam.id);
  res.json({ message: 'Examination submitted. Your answers have been recorded.' });
});

// Ordered question list for THIS student only (titles only; statements are fetched one at a time).
exports.myQuestions = asyncHandler(async (req, res) => {
  const questions = await getStudentQuestionsList(req.exam.id, req.user.id);
  res.json({
    sequentialReveal: req.exam.sequentialReveal,
    questions,
  });
});

exports.skip = asyncHandler(async (req, res) => {
  if (!req.exam.sequentialReveal) return res.json({ message: 'All questions are already visible' });
  const a = await prisma.studentQuestionAssignment.findUnique({
    where: { examId_studentId_questionId: { examId: req.exam.id, studentId: req.user.id, questionId: req.body.questionId } },
  });
  if (!a || !a.unlocked) throw new ApiError(404, 'QUESTION_NOT_ASSIGNED', 'Question not available');
  await prisma.studentQuestionAssignment.updateMany({ where: { examId: req.exam.id, studentId: req.user.id, position: a.position + 1 }, data: { unlocked: true } });
  res.json({ message: 'Next question unlocked' });
});

// ------------------------------------------------------------------ violations
exports.recordViolation = asyncHandler(async (req, res) => {
  const { type, details, snapshot } = req.body;
  const session = req.examSession;
  const exam = req.exam;
  const counted = COUNTED_VIOLATIONS.includes(type);
  const safeSnap = snapshot && snapshot.startsWith('data:image/jpeg;base64,') ? snapshot : null;
  const storedDetails = safeSnap ? JSON.stringify({ text: details || '', snapshot: safeSnap }) : details || null;

  if (!counted) {
    await prisma.examViolation.create({ data: { examId: exam.id, studentId: req.user.id, sessionId: session.id, usn: req.user.usn, type, counted: false, violationCount: session.violationCount, details: storedDetails } });
    return res.json({ counted: false, count: session.violationCount, max: exam.maxViolations, terminated: false });
  }

  // one physical action (e.g. Alt+Tab) fires several browser events; count it once
  const last = await prisma.examViolation.findFirst({ where: { sessionId: session.id, counted: true }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < 1500) {
    return res.json({ counted: false, deduped: true, count: session.violationCount, max: exam.maxViolations, terminated: false });
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.examSession.update({ where: { id: session.id }, data: { violationCount: { increment: 1 } } });
    await tx.examViolation.create({
      data: { examId: exam.id, studentId: req.user.id, sessionId: session.id, usn: req.user.usn, type, counted: true, violationCount: updated.violationCount, details: storedDetails },
    });
    let terminated = false;
    if (updated.violationCount >= exam.maxViolations) {
      const r = await tx.examSession.updateMany({
        where: { id: session.id, status: 'IN_PROGRESS' },
        data: { status: 'TERMINATED', terminationReason: `Terminated after ${updated.violationCount} violations (last: ${type})`, finishedAt: new Date(), activeClientId: null },
      });
      terminated = r.count === 1;
    }
    return { count: updated.violationCount, terminated };
  });
  res.json({ counted: true, count: result.count, max: exam.maxViolations, terminated: result.terminated, level: result.terminated ? 'terminated' : result.count === exam.maxViolations - 1 ? 'final' : 'warning' });
});
