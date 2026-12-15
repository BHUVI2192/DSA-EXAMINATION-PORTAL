/**
 * Exam/session lifecycle. All exam rules are enforced here on the server:
 * time window, one session per student, expiry, termination.
 */
const prisma = require('../config/prisma');
const { ApiError } = require('../utils/errors');
const { ensureAllocation } = require('./allocation');

const HEARTBEAT_STALE_MS = 30 * 1000;
const GRACE_MS = 10 * 1000; // allow in-flight submissions right after the deadline

async function finalizeSession(sessionId, status, reason, finishedAt = new Date()) {
  return prisma.examSession.updateMany({
    where: { id: sessionId, status: 'IN_PROGRESS' },
    data: { status, terminationReason: reason || null, finishedAt, activeClientId: null },
  });
}

let lastWindowSync = 0;

/**
 * Automatically opens PUBLISHED exams whose startTime has arrived and closes
 * PUBLISHED/RUNNING exams whose endTime has passed, plus expires overdue sessions.
 * Safe to call from both the 15s background timer and serverless request handlers.
 */
async function syncExamWindows(force = false) {
  const nowMs = Date.now();
  if (!force && nowMs - lastWindowSync < 10000) return;
  lastWindowSync = nowMs;
  const now = new Date(nowMs);

  await prisma.exam.updateMany({
    where: {
      status: 'PUBLISHED',
      startTime: { lte: now },
      OR: [{ endTime: null }, { endTime: { gt: now } }],
    },
    data: { status: 'RUNNING' },
  });

  await expireOverdueSessions();
}

async function expireOverdueSessions() {
  const overdue = await prisma.examSession.findMany({
    where: { status: 'IN_PROGRESS', endsAt: { lt: new Date() } },
    select: { id: true, endsAt: true },
  });
  for (const s of overdue) await finalizeSession(s.id, 'EXPIRED', 'Time expired', s.endsAt);
  return overdue.length;
}

async function loadExamForStudent(examId, studentId) {
  const [exam, link] = await Promise.all([
    prisma.exam.findUnique({ where: { id: examId } }),
    prisma.examStudent.findUnique({ where: { examId_studentId: { examId, studentId } } }),
  ]);
  if (!exam || !link) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Examination not found or not assigned to you');
  return { exam, link };
}

function windowCheck(exam, now) {
  if (exam.status === 'DRAFT') return { ok: false, reason: 'This examination is not published yet' };
  if (exam.status === 'STOPPED') return { ok: false, reason: 'This examination has been stopped' };
  if (exam.endTime && now >= exam.endTime) return { ok: false, reason: 'The examination window has closed' };
  if (exam.startTime && now < exam.startTime) {
    const when = exam.startTime.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    return { ok: false, reason: `The examination opens at ${when}` };
  }
  if (exam.status === 'PUBLISHED' && !exam.startTime) {
    return { ok: false, reason: 'The examination has not been started by the administrator yet' };
  }
  return { ok: true };
}

/** Start (or resume) the student's session. Timer is fixed server-side at first start. */
async function beginSession({ exam, link, student, clientId, ip }) {
  const now = new Date();
  let session = await prisma.examSession.findUnique({ where: { examId_studentId: { examId: exam.id, studentId: student.id } } });

  if (session && session.status !== 'IN_PROGRESS') {
    throw new ApiError(403, `EXAM_${session.status}`, 'Your examination session has already ended', { status: session.status });
  }

  if (session) {
    if (now > session.endsAt) {
      await finalizeSession(session.id, 'EXPIRED', 'Time expired', session.endsAt);
      throw new ApiError(403, 'EXAM_EXPIRED', 'Your time is over');
    }
    const stale = !session.lastHeartbeatAt || now - session.lastHeartbeatAt > HEARTBEAT_STALE_MS;
    if (session.activeClientId && session.activeClientId !== clientId && !stale && !link.allowMultiSession) {
      throw new ApiError(
        409,
        'SESSION_ELSEWHERE',
        'This examination is already open in another window or device. Close it and retry in about 30 seconds, or ask the invigilator to reset your session.'
      );
    }
    session = await prisma.examSession.update({
      where: { id: session.id },
      data: { activeClientId: clientId, lastHeartbeatAt: now, ip },
    });
    return session;
  }

  const w = windowCheck(exam, now);
  if (!w.ok) throw new ApiError(403, 'EXAM_NOT_OPEN', w.reason);

  await ensureAllocation(exam.id, student.id);

  const endsAt = new Date(now.getTime() + exam.durationMinutes * 60000);
  try {
    session = await prisma.examSession.create({
      data: { examId: exam.id, studentId: student.id, startedAt: now, endsAt, activeClientId: clientId, lastHeartbeatAt: now, ip },
    });
  } catch (err) {
    if (err.code === 'P2002') {
      // double-click / two tabs racing: the other request created it
      return beginSession({ exam, link, student, clientId, ip });
    }
    throw err;
  }
  return session;
}

/**
 * Middleware factory: ensures the caller has an IN_PROGRESS session for the exam and that this
 * browser instance (X-Client-Id) owns it. Pass { allowRecentlyEnded: true } for draft saves.
 */
function requireActiveSession(opts = {}) {
  return async (req, res, next) => {
    try {
      const examId = (req.body && req.body.examId) || (req.query && req.query.examId) || (req.params && (req.params.examId || req.params.id));
      if (!examId) throw new ApiError(400, 'EXAM_ID_REQUIRED', 'examId is required');
      const { exam, link } = await loadExamForStudent(examId, req.user.id);
      const session = await prisma.examSession.findUnique({ where: { examId_studentId: { examId, studentId: req.user.id } } });
      if (!session) throw new ApiError(403, 'NO_SESSION', 'You have not started this examination');
      const now = new Date();

      if (session.status !== 'IN_PROGRESS') {
        const recentlyEnded = session.finishedAt && now - session.finishedAt < 60000;
        if (!(opts.allowRecentlyEnded && recentlyEnded)) {
          throw new ApiError(403, `EXAM_${session.status}`, 'Your examination session has ended', { status: session.status, reason: session.terminationReason });
        }
      } else if (now.getTime() > session.endsAt.getTime() + (opts.noGrace ? 0 : GRACE_MS)) {
        await finalizeSession(session.id, 'EXPIRED', 'Time expired', session.endsAt);
        throw new ApiError(403, 'EXAM_EXPIRED', 'Time is over', { status: 'EXPIRED' });
      }
      if (session.status === 'IN_PROGRESS' && !link.allowMultiSession && session.activeClientId && session.activeClientId !== req.headers['x-client-id']) {
        throw new ApiError(409, 'SESSION_ELSEWHERE', 'This examination is active in another window. Reload to take over (after 30s of inactivity there).');
      }
      req.exam = exam;
      req.examLink = link;
      req.examSession = session;
      next();
    } catch (err) {
      next(err);
    }
  };
}

async function stopExam(examId, reason = 'Examination stopped by administrator') {
  await prisma.exam.update({ where: { id: examId }, data: { status: 'STOPPED' } });
  const res = await prisma.examSession.updateMany({
    where: { examId, status: 'IN_PROGRESS' },
    data: { status: 'EXPIRED', terminationReason: reason, finishedAt: new Date(), activeClientId: null },
  });
  return res.count;
}

module.exports = {
  finalizeSession,
  expireOverdueSessions,
  syncExamWindows,
  loadExamForStudent,
  windowCheck,
  beginSession,
  requireActiveSession,
  stopExam,
  HEARTBEAT_STALE_MS,
};
