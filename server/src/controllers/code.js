const prisma = require('../config/prisma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { runCode, submitCode } = require('../services/grading');

exports.run = asyncHandler(async (req, res) => {
  const { examId, questionId, language, code, customInput } = req.body;
  const result = await runCode({ examId, studentId: req.user.id, questionId, language, code, customInput });
  res.json(result);
});

exports.submit = asyncHandler(async (req, res) => {
  const { questionId, language, code } = req.body;
  const result = await submitCode({ exam: req.exam, studentId: req.user.id, questionId, language, code });
  // keep the draft in sync with what was submitted
  await prisma.codeDraft
    .upsert({
      where: { examId_studentId_questionId_language: { examId: req.exam.id, studentId: req.user.id, questionId, language } },
      create: { examId: req.exam.id, studentId: req.user.id, questionId, language, code },
      update: { code },
    })
    .catch(() => {});
  res.json({ submission: result });
});

exports.saveDraft = asyncHandler(async (req, res) => {
  const { examId, questionId, language, code } = req.body;
  const assigned = await prisma.studentQuestionAssignment.findUnique({
    where: { examId_studentId_questionId: { examId, studentId: req.user.id, questionId } },
    select: { unlocked: true },
  });
  if (!assigned || !assigned.unlocked) throw new ApiError(404, 'QUESTION_NOT_ASSIGNED', 'This question is not assigned to you');
  const draft = await prisma.codeDraft.upsert({
    where: { examId_studentId_questionId_language: { examId, studentId: req.user.id, questionId, language } },
    create: { examId, studentId: req.user.id, questionId, language, code },
    update: { code },
    select: { updatedAt: true },
  });
  res.json({ savedAt: draft.updatedAt });
});

// All saved drafts for a question (one per language) + the most recently used language.
exports.getDraft = asyncHandler(async (req, res) => {
  const { examId, questionId } = req.query;
  if (!questionId) throw new ApiError(400, 'QUESTION_ID_REQUIRED', 'questionId is required');
  const drafts = await prisma.codeDraft.findMany({
    where: { examId: String(examId), studentId: req.user.id, questionId: String(questionId) },
    orderBy: { updatedAt: 'desc' },
    select: { language: true, code: true, updatedAt: true },
  });
  res.json({ drafts, lastLanguage: drafts[0] ? drafts[0].language : null });
});

exports.listSubmissions = asyncHandler(async (req, res) => {
  const examId = String(req.query.examId || '');
  if (!examId) throw new ApiError(400, 'EXAM_ID_REQUIRED', 'examId is required');
  const link = await prisma.examStudent.findUnique({ where: { examId_studentId: { examId, studentId: req.user.id } } });
  if (!link) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Examination not found or not assigned to you');
  const subs = await prisma.submission.findMany({
    where: { examId, studentId: req.user.id },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, questionId: true, language: true, status: true, marks: true, passedCount: true, totalCount: true, maxTimeMs: true, maxMemoryKb: true, createdAt: true, question: { select: { title: true } } },
  });
  res.json({ submissions: subs.map(({ question, ...s }) => ({ ...s, questionTitle: question.title })) });
});

exports.getSubmission = asyncHandler(async (req, res) => {
  const s = await prisma.submission.findUnique({
    where: { id: req.params.id },
    include: { question: { select: { title: true } }, results: { orderBy: { position: 'asc' }, select: { position: true, isPublic: true, category: true, verdict: true, timeMs: true, memoryKb: true } } },
  });
  if (!s || s.studentId !== req.user.id) throw new ApiError(404, 'NOT_FOUND', 'Submission not found');
  res.json({ submission: s });
});
