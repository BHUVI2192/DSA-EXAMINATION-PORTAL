const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const prisma = require('../config/prisma');
const { authenticate, requireRole, requirePasswordChanged } = require('../middleware/auth');
const { validate, loginLimiter, forgotLimiter, codeLimiter } = require('../middleware/common');
const { requireActiveSession } = require('../services/examService');
const schemas = require('../validators/schemas');
const { asyncHandler } = require('../utils/errors');
const judge0 = require('../services/judge0');
const emailSvc = require('../services/email');

const authCtl = require('../controllers/auth');
const studentCtl = require('../controllers/students');
const questionCtl = require('../controllers/questions');
const examCtl = require('../controllers/exams');
const codeCtl = require('../controllers/code');
const monCtl = require('../controllers/monitoring');
const reportCtl = require('../controllers/reports');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

const adminOnly = [authenticate, requireRole('admin')];
const studentOnly = [authenticate, requireRole('student'), requirePasswordChanged];
const anyUser = [authenticate, requirePasswordChanged];

// ---- health
router.get('/health', asyncHandler(async (req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: 'ok', time: new Date().toISOString() });
}));
router.get('/admin/system', ...adminOnly, asyncHandler(async (req, res) => {
  let judge = { configured: judge0.isConfigured() };
  if (judge.configured) {
    try {
      judge = { ...judge, ...(await judge0.health()) };
    } catch (e) {
      judge = { ...judge, ok: false, error: e.message };
    }
  }
  res.json({ judge0: judge, smtpConfigured: emailSvc.isConfigured() });
}));

// ---- auth
router.post('/auth/login', loginLimiter, validate(schemas.auth.login), authCtl.login);
router.post('/auth/forgot-password', forgotLimiter, validate(schemas.auth.forgot), authCtl.forgotPassword);
router.post('/auth/reset-password', validate(schemas.auth.reset), authCtl.resetPassword);
router.post('/auth/change-password', authenticate, validate(schemas.auth.changePassword), authCtl.changePassword);
router.post('/auth/logout', authenticate, authCtl.logout);
router.get('/auth/me', authenticate, authCtl.me);

// ---- students (admin)
router.get('/students', ...adminOnly, studentCtl.list);
router.post('/students', ...adminOnly, validate(schemas.students.create), studentCtl.create);
router.post('/students/import', ...adminOnly, upload.single('file'), studentCtl.import);
router.get('/students/:id', ...adminOnly, studentCtl.get);
router.patch('/students/:id', ...adminOnly, validate(schemas.students.patch), studentCtl.patch);
router.post('/students/:id/reset-password', ...adminOnly, validate(schemas.students.resetPassword), studentCtl.resetPassword);

// ---- questions
router.get('/questions', ...adminOnly, questionCtl.list);
router.post('/questions', ...adminOnly, validate(schemas.questions.create), questionCtl.create);
router.get(
  '/questions/:id',
  ...anyUser,
  (req, res, next) => (req.user.role === 'admin' ? next() : requireActiveSession()(req, res, next)),
  questionCtl.get
);
router.patch('/questions/:id', ...adminOnly, validate(schemas.questions.patch), questionCtl.patch);
router.delete('/questions/:id', ...adminOnly, questionCtl.remove);
router.post('/questions/:id/preview-tests', ...adminOnly, questionCtl.previewTests);
router.post('/questions/:id/verify', ...adminOnly, questionCtl.verify);

// ---- exams: violations first so "/exams/violations" is not captured by "/exams/:id"
router.post('/exams/violations', ...studentOnly, validate(schemas.violation), requireActiveSession(), examCtl.recordViolation);

router.post('/exams', ...adminOnly, validate(schemas.exams.create), examCtl.create);
router.get('/exams', ...anyUser, examCtl.list);
router.get('/exams/:id', ...anyUser, examCtl.get);
router.patch('/exams/:id', ...adminOnly, validate(schemas.exams.patch), examCtl.patch);
router.delete('/exams/:id', ...adminOnly, examCtl.remove);
router.post('/exams/:id/students', ...adminOnly, validate(schemas.exams.addStudents), examCtl.addStudents);
router.delete('/exams/:id/students/:studentId', ...adminOnly, examCtl.removeStudent);
router.post('/exams/:id/publish', ...adminOnly, examCtl.publish);
router.post('/exams/:id/start', ...adminOnly, examCtl.start);
router.post('/exams/:id/terminate', ...adminOnly, validate(schemas.exams.terminate), examCtl.terminate);
router.post('/exams/:id/release-results', ...adminOnly, validate(schemas.exams.release), examCtl.releaseResults);
router.post('/exams/:id/pregenerate', ...adminOnly, examCtl.pregenerate);
router.post('/exams/:id/reallocate', ...adminOnly, examCtl.reallocate);

router.post('/exams/:id/begin', ...studentOnly, examCtl.begin);
router.post('/exams/:id/heartbeat', ...studentOnly, examCtl.heartbeat);
router.post('/exams/:id/finish', ...studentOnly, requireActiveSession(), examCtl.finish);
router.get('/exams/:id/questions', ...studentOnly, requireActiveSession(), examCtl.myQuestions);
router.post('/exams/:id/skip', ...studentOnly, validate(z.object({ questionId: z.string().uuid() })), requireActiveSession(), examCtl.skip);

// ---- coding
router.post('/code/run', ...studentOnly, validate(schemas.code.run), requireActiveSession(), codeLimiter, codeCtl.run);
router.post('/code/submit', ...studentOnly, validate(schemas.code.submit), requireActiveSession(), codeLimiter, codeCtl.submit);
router.post('/code/save-draft', ...studentOnly, validate(schemas.code.saveDraft), requireActiveSession({ allowRecentlyEnded: true }), codeCtl.saveDraft);
router.get('/code/draft', ...studentOnly, requireActiveSession({ allowRecentlyEnded: true }), codeCtl.getDraft);
router.get('/code/submissions', ...studentOnly, codeCtl.listSubmissions);
router.get('/code/submissions/:id', ...studentOnly, codeCtl.getSubmission);

// ---- monitoring (admin)
router.get('/admin/exams/:id/monitoring', ...adminOnly, monCtl.monitoring);
router.get('/admin/exams/:id/violations', ...adminOnly, monCtl.violations);
router.post('/admin/exams/:id/students/:studentId/reset-session', ...adminOnly, examCtl.resetSession);
router.post('/admin/exams/:id/students/:studentId/reenable-session', ...adminOnly, examCtl.reenableSession);
router.patch('/admin/exams/:id/students/:studentId', ...adminOnly, validate(schemas.exams.studentPatch), examCtl.setStudentOptions);

// ---- reports
router.get('/reports/student/:studentId', ...anyUser, reportCtl.studentJson);
router.get('/reports/student/:studentId/pdf', ...anyUser, reportCtl.studentPdf);
router.get('/reports/exam/:examId', ...adminOnly, reportCtl.examJson);
router.get('/reports/exam/:examId/pdf', ...adminOnly, reportCtl.examPdf);
router.get('/reports/exam/:examId/csv', ...adminOnly, reportCtl.examCsv);

module.exports = router;
