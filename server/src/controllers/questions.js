const prisma = require('../config/prisma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { validateTemplate, generate, TemplateError } = require('../services/testgen');
const { runReference, classify } = require('../services/grading');
const { audit } = require('../services/audit');
const { outputsMatch } = require('../utils/compare');
const { starterFor } = require('../utils/starter');
const { randomSeed } = require('../utils/prng');

function checkTestCases(testCases = []) {
  testCases.forEach((tc, i) => {
    if (tc.kind === 'TEMPLATE') {
      try {
        validateTemplate(tc.template);
      } catch (err) {
        if (err instanceof TemplateError) throw new ApiError(400, 'BAD_TEMPLATE', `Test case #${i + 1}: ${err.message}`);
        throw err;
      }
    }
  });
}

function checkPublishable(q, testCases) {
  const problems = [];
  if (!testCases.some((t) => t.isPublic)) problems.push('at least one public (sample) test case');
  if (!testCases.some((t) => !t.isPublic)) problems.push('at least one hidden test case');
  const needsRef = testCases.some((t) => t.kind === 'TEMPLATE' || !t.expectedOutput);
  if (needsRef && !(q.referenceSolution && q.referenceSolution.trim())) problems.push('a reference solution (needed to compute expected outputs)');
  if (!q.languages || !q.languages.length) problems.push('at least one language');
  if (problems.length) throw new ApiError(400, 'NOT_PUBLISHABLE', `To publish, the question needs: ${problems.join('; ')}.`);
}

const tcData = (tc, position) => ({
  kind: tc.kind,
  isPublic: tc.isPublic,
  category: tc.category || 'normal',
  input: tc.kind === 'STATIC' ? tc.input : null,
  expectedOutput: tc.kind === 'STATIC' ? tc.expectedOutput || null : null,
  template: tc.kind === 'TEMPLATE' ? tc.template : undefined,
  variantGroup: tc.variantGroup || null,
  weight: tc.weight || 1,
  position,
});

exports.list = asyncHandler(async (req, res) => {
  const questions = await prisma.question.findMany({
    orderBy: [{ topic: 'asc' }, { title: 'asc' }],
    include: { _count: { select: { testCases: true } }, testCases: { select: { isPublic: true } } },
  });
  res.json({
    questions: questions.map(({ testCases, referenceSolution, ...q }) => ({
      ...q,
      hasReference: !!referenceSolution,
      publicTests: testCases.filter((t) => t.isPublic).length,
      hiddenTests: testCases.filter((t) => !t.isPublic).length,
    })),
  });
});

async function adminQuestion(id) {
  const q = await prisma.question.findUnique({ where: { id }, include: { testCases: { orderBy: { position: 'asc' } } } });
  if (!q) throw new ApiError(404, 'NOT_FOUND', 'Question not found');
  return q;
}

exports.get = asyncHandler(async (req, res) => {
  if (req.user.role === 'admin') return res.json({ question: await adminQuestion(req.params.id) });

  // student: only an assigned, unlocked question of an exam with an active session
  const examId = String(req.query.examId || '');
  const assignment = await prisma.studentQuestionAssignment.findUnique({
    where: { examId_studentId_questionId: { examId, studentId: req.user.id, questionId: req.params.id } },
    include: { question: true },
  });
  if (!assignment) throw new ApiError(404, 'QUESTION_NOT_ASSIGNED', 'This question is not assigned to you');
  if (!assignment.unlocked) throw new ApiError(403, 'QUESTION_LOCKED', 'This question is not unlocked yet');
  const eq = await prisma.examQuestion.findUnique({ where: { examId_questionId: { examId, questionId: req.params.id } } });
  const q = assignment.question;
  res.json({
    question: {
      id: q.id,
      position: assignment.position + 1,
      title: q.title,
      topic: q.topic,
      difficulty: q.difficulty,
      statement: q.statement,
      inputFormat: q.inputFormat,
      outputFormat: q.outputFormat,
      constraints: q.constraints,
      sampleInput: q.sampleInput,
      sampleOutput: q.sampleOutput,
      maxMarks: (eq && eq.marks) || q.maxMarks,
      timeLimitSec: q.timeLimitSec,
      memoryLimitKb: q.memoryLimitKb,
      languages: q.languages,
      starterCode: starterFor(q),
    },
  });
});

exports.create = asyncHandler(async (req, res) => {
  const { testCases = [], isPublished, ...data } = req.body;
  checkTestCases(testCases);
  if (isPublished) checkPublishable(data, testCases);
  const q = await prisma.question.create({
    data: { ...data, starterCode: data.starterCode || undefined, isPublished: !!isPublished, testCases: { create: testCases.map((tc, i) => tcData(tc, i)) } },
    include: { testCases: true },
  });
  await audit(req, 'QUESTION_CREATED', 'Question', q.id, { title: q.title });
  res.status(201).json({ question: q });
});

exports.patch = asyncHandler(async (req, res) => {
  const existing = await adminQuestion(req.params.id);
  const { testCases, ...data } = req.body;
  if (testCases) checkTestCases(testCases);

  const merged = { ...existing, ...data };
  const finalTests = testCases || existing.testCases;
  if (data.isPublished === true || (existing.isPublished && (testCases || data.referenceSolution !== undefined))) {
    if (merged.isPublished) checkPublishable(merged, finalTests);
  }
  if (data.starterCode === null) data.starterCode = undefined;

  await prisma.$transaction(async (tx) => {
    await tx.question.update({ where: { id: existing.id }, data });
    if (testCases) {
      const keepIds = testCases.filter((t) => t.id).map((t) => t.id);
      await tx.testCase.deleteMany({ where: { questionId: existing.id, id: { notIn: keepIds } } });
      for (let i = 0; i < testCases.length; i++) {
        const tc = testCases[i];
        if (tc.id && existing.testCases.some((e) => e.id === tc.id)) await tx.testCase.update({ where: { id: tc.id }, data: tcData(tc, i) });
        else await tx.testCase.create({ data: { ...tcData(tc, i), questionId: existing.id } });
      }
    }
  });
  await audit(req, 'QUESTION_UPDATED', 'Question', existing.id, { fields: Object.keys(data), testCasesReplaced: !!testCases });
  res.json({ question: await adminQuestion(existing.id) });
});

// "Delete" = deactivate (keeps history for past exams)
exports.remove = asyncHandler(async (req, res) => {
  const q = await prisma.question.update({ where: { id: req.params.id }, data: { isActive: false, isPublished: false } });
  await audit(req, 'QUESTION_DEACTIVATED', 'Question', q.id);
  res.json({ question: { id: q.id, isActive: q.isActive }, message: 'Question deactivated (existing exam data is preserved).' });
});

// Generate sample inputs for a sample seed so the admin can preview what students will receive.
exports.previewTests = asyncHandler(async (req, res) => {
  const q = await adminQuestion(req.params.id);
  const seed = (req.body && req.body.seed) || randomSeed();
  const withExpected = !!(req.body && req.body.withExpected);
  const tests = q.testCases.map((tc) => ({
    id: tc.id,
    kind: tc.kind,
    isPublic: tc.isPublic,
    category: tc.category,
    input: tc.kind === 'TEMPLATE' ? generate(tc.template, `${seed}:${tc.id}`) : tc.input,
    expectedOutput: tc.expectedOutput,
  }));
  if (withExpected) {
    const results = await runReference(q, tests.map((t) => t.input));
    tests.forEach((t, i) => {
      t.referenceStatus = results[i].statusDescription;
      if (results[i].statusId === 3) t.expectedOutput = results[i].stdout;
      else t.referenceError = (results[i].stderr || results[i].compileOutput || results[i].message || '').slice(0, 500);
    });
  }
  res.json({ seed, tests });
});

// Run the reference solution against every test and compare with stored expected outputs.
exports.verify = asyncHandler(async (req, res) => {
  const q = await adminQuestion(req.params.id);
  if (!q.referenceSolution) throw new ApiError(400, 'NO_REFERENCE', 'Add a reference solution first');
  const seed = 'verify';
  const tests = q.testCases.map((tc) => ({ tc, input: tc.kind === 'TEMPLATE' ? generate(tc.template, `${seed}:${tc.id}`) : tc.input }));
  const results = await runReference(q, tests.map((t) => t.input));
  const report = tests.map((t, i) => {
    const r = results[i];
    const ran = r.statusId === 3;
    let verdict = ran ? 'OK' : classify(r, '');
    if (ran && t.tc.kind === 'STATIC' && t.tc.expectedOutput) verdict = outputsMatch(r.stdout, t.tc.expectedOutput) ? 'MATCHES_EXPECTED' : 'MISMATCH_EXPECTED';
    return { testCaseId: t.tc.id, kind: t.tc.kind, isPublic: t.tc.isPublic, category: t.tc.category, verdict, timeMs: r.timeMs, error: ran ? null : (r.stderr || r.compileOutput || r.message || '').slice(0, 500), output: ran ? String(r.stdout).slice(0, 300) : null };
  });
  const sampleOk = !q.sampleInput || !q.sampleOutput || (await runReference(q, [q.sampleInput]).then(([r]) => r.statusId === 3 && outputsMatch(r.stdout, q.sampleOutput)));
  res.json({ ok: report.every((r) => r.verdict === 'OK' || r.verdict === 'MATCHES_EXPECTED') && sampleOk, sampleMatchesReference: sampleOk, tests: report });
});
