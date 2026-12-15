/**
 * Secure server-side run/grade pipeline. Hidden inputs, expected outputs and the reference
 * solution never leave this module toward the student.
 */
const prisma = require('../config/prisma');
const judge0 = require('./judge0');
const { outputsMatch, truncate } = require('../utils/compare');
const { ApiError } = require('../utils/errors');

function classify(res, expected) {
  switch (res.statusId) {
    case 3:
      return outputsMatch(res.stdout, expected) ? 'PASSED' : 'WRONG_ANSWER';
    case 4:
      return 'WRONG_ANSWER';
    case 5:
      return 'TIME_LIMIT_EXCEEDED';
    case 6:
      return 'COMPILATION_ERROR';
    case 13:
      throw new ApiError(502, 'JUDGE0_INTERNAL', 'The code execution service reported an internal error. Please retry.');
    default:
      return 'RUNTIME_ERROR'; // 7-12 (signals, NZEC), 14 (exec format error)
  }
}

/** Compute expected outputs for generated tests that do not have one yet (using the reference solution). */
async function ensureExpected(question, tests) {
  const missing = tests.filter((t) => t.expectedOutput == null);
  if (!missing.length) return tests;
  if (!question.referenceSolution) {
    throw new ApiError(500, 'NO_REFERENCE', `Question "${question.title}" has no reference solution and some test cases have no expected output. Contact the invigilator.`);
  }
  const results = await judge0.executeBatch(
    missing.map((t) => ({
      language: question.referenceLanguage,
      source: question.referenceSolution,
      stdin: t.input,
      timeLimitSec: Math.max(question.timeLimitSec * 3, 5),
      memoryLimitKb: Math.max(question.memoryLimitKb, 262144),
    }))
  );
  await Promise.all(
    missing.map((t, i) => {
      const r = results[i];
      if (r.statusId !== 3) {
        console.error(`Reference solution failed for question ${question.id} (${question.title}) status=${r.statusDescription}`, r.stderr || r.compileOutput || r.message);
        throw new ApiError(500, 'REFERENCE_FAILED', `The reference solution for "${question.title}" failed on a generated test. Contact the invigilator.`);
      }
      t.expectedOutput = r.stdout || '';
      return prisma.generatedTestCase.update({ where: { id: t.id }, data: { expectedOutput: t.expectedOutput } });
    })
  );
  return tests;
}

async function loadAssigned({ examId, studentId, questionId }) {
  const assignment = await prisma.studentQuestionAssignment.findUnique({
    where: { examId_studentId_questionId: { examId, studentId, questionId } },
    include: { question: true },
  });
  if (!assignment) throw new ApiError(404, 'QUESTION_NOT_ASSIGNED', 'This question is not assigned to you');
  if (!assignment.unlocked) throw new ApiError(403, 'QUESTION_LOCKED', 'This question is not unlocked yet');
  const eq = await prisma.examQuestion.findUnique({ where: { examId_questionId: { examId, questionId } } });
  const tests = await prisma.generatedTestCase.findMany({ where: { examId, studentId, questionId }, orderBy: { position: 'asc' } });
  return { assignment, question: assignment.question, maxMarks: (eq && eq.marks) || assignment.question.maxMarks, tests };
}

function assertLanguage(question, language) {
  if (!question.languages.includes(language)) throw new ApiError(400, 'LANGUAGE_NOT_ALLOWED', 'This language is not allowed for this question');
}

async function evaluate(question, language, code, tests) {
  const results = await judge0.executeBatch(
    tests.map((t) => ({ language, source: code, stdin: t.input, timeLimitSec: question.timeLimitSec, memoryLimitKb: question.memoryLimitKb }))
  );
  return tests.map((t, i) => ({ test: t, res: results[i], verdict: classify(results[i], t.expectedOutput) }));
}

/** Run Code: public tests only (or a custom stdin). Nothing is persisted. */
async function runCode({ examId, studentId, questionId, language, code, customInput }) {
  const ctx = await loadAssigned({ examId, studentId, questionId });
  assertLanguage(ctx.question, language);

  if (customInput != null && customInput !== '') {
    const [r] = await judge0.executeBatch([
      { language, source: code, stdin: customInput, timeLimitSec: ctx.question.timeLimitSec, memoryLimitKb: ctx.question.memoryLimitKb },
    ]);
    if (r.statusId === 13) throw new ApiError(502, 'JUDGE0_INTERNAL', 'The code execution service reported an internal error. Please retry.');
    return {
      mode: 'custom',
      compileOutput: truncate(r.compileOutput),
      results: [
        {
          label: 'Custom input',
          verdict: r.statusId === 3 ? 'RAN' : r.statusId === 5 ? 'TIME_LIMIT_EXCEEDED' : r.statusId === 6 ? 'COMPILATION_ERROR' : 'RUNTIME_ERROR',
          input: truncate(customInput, 1000),
          actual: truncate(r.stdout),
          stderr: truncate(r.stderr || r.message, 1500),
          timeMs: r.timeMs,
          memoryKb: r.memoryKb,
        },
      ],
    };
  }

  const publicTests = ctx.tests.filter((t) => t.isPublic);
  if (!publicTests.length) {
    return { mode: 'public', results: [], notice: 'No sample tests are configured for this question. Use Submit to evaluate your solution.' };
  }
  await ensureExpected(ctx.question, publicTests);
  const evals = await evaluate(ctx.question, language, code, publicTests);
  return {
    mode: 'public',
    compileOutput: truncate((evals.find((e) => e.verdict === 'COMPILATION_ERROR') || {}).res?.compileOutput),
    results: evals.map((e, i) => ({
      label: `Sample ${i + 1}`,
      verdict: e.verdict,
      input: truncate(e.test.input, 1000),
      expected: truncate(e.test.expectedOutput, 1000),
      actual: truncate(e.res.stdout, 1000),
      stderr: truncate(e.res.stderr || e.res.message, 1500),
      timeMs: e.res.timeMs,
      memoryKb: e.res.memoryKb,
    })),
  };
}

function overallStatus(verdicts) {
  if (verdicts.includes('COMPILATION_ERROR')) return 'COMPILATION_ERROR';
  const passed = verdicts.filter((v) => v === 'PASSED').length;
  if (passed === verdicts.length) return 'ACCEPTED';
  if (passed > 0) return 'PARTIAL';
  if (verdicts.includes('RUNTIME_ERROR')) return 'RUNTIME_ERROR';
  if (verdicts.includes('TIME_LIMIT_EXCEEDED')) return 'TIME_LIMIT_EXCEEDED';
  return 'WRONG_ANSWER';
}

/** Submit: all public + hidden tests, persisted. */
async function submitCode({ exam, studentId, questionId, language, code }) {
  const ctx = await loadAssigned({ examId: exam.id, studentId, questionId });
  assertLanguage(ctx.question, language);
  if (!ctx.tests.length) throw new ApiError(500, 'NO_TESTS', 'No test cases are configured for this question. Contact the invigilator.');

  const used = await prisma.submission.count({ where: { examId: exam.id, studentId, questionId } });
  if (used >= exam.maxSubmissionsPerQuestion) {
    throw new ApiError(403, 'SUBMISSION_LIMIT', `Submission limit (${exam.maxSubmissionsPerQuestion}) reached for this question`);
  }

  await ensureExpected(ctx.question, ctx.tests);
  const evals = await evaluate(ctx.question, language, code, ctx.tests);

  const totalWeight = evals.reduce((s, e) => s + e.test.weight, 0) || 1;
  const passedWeight = evals.filter((e) => e.verdict === 'PASSED').reduce((s, e) => s + e.test.weight, 0);
  const passedCount = evals.filter((e) => e.verdict === 'PASSED').length;
  const marks = Math.round((passedWeight / totalWeight) * ctx.maxMarks * 100) / 100;
  const status = overallStatus(evals.map((e) => e.verdict));
  const compileOutput = status === 'COMPILATION_ERROR' ? truncate((evals.find((e) => e.verdict === 'COMPILATION_ERROR') || {}).res?.compileOutput, 4000) : null;
  const times = evals.map((e) => e.res.timeMs).filter((v) => v != null);
  const mems = evals.map((e) => e.res.memoryKb).filter((v) => v != null);

  const submission = await prisma.submission.create({
    data: {
      examId: exam.id,
      studentId,
      questionId,
      language,
      sourceCode: code,
      status,
      marks,
      passedCount,
      totalCount: evals.length,
      maxTimeMs: times.length ? Math.max(...times) : null,
      maxMemoryKb: mems.length ? Math.max(...mems) : null,
      compileOutput,
      results: {
        create: evals.map((e, i) => ({
          generatedTestCaseId: e.test.id,
          position: i,
          isPublic: e.test.isPublic,
          category: e.test.category,
          weight: e.test.weight,
          verdict: e.verdict,
          timeMs: e.res.timeMs,
          memoryKb: e.res.memoryKb,
          stderr: e.verdict === 'RUNTIME_ERROR' ? truncate(e.res.stderr || e.res.message, 1500) : null,
        })),
      },
    },
  });

  if (exam.sequentialReveal) {
    await prisma.studentQuestionAssignment.updateMany({
      where: { examId: exam.id, studentId, position: ctx.assignment.position + 1 },
      data: { unlocked: true },
    });
  }

  return {
    id: submission.id,
    status,
    marks,
    maxMarks: ctx.maxMarks,
    passedCount,
    totalCount: evals.length,
    maxTimeMs: submission.maxTimeMs,
    maxMemoryKb: submission.maxMemoryKb,
    compileOutput,
    createdAt: submission.createdAt,
    results: evals.map((e, i) => {
      const base = { label: e.test.isPublic ? `Sample ${i + 1}` : `Hidden test ${i + 1}`, isPublic: e.test.isPublic, category: e.test.category, verdict: e.verdict, timeMs: e.res.timeMs, memoryKb: e.res.memoryKb };
      if (e.test.isPublic) {
        Object.assign(base, { input: truncate(e.test.input, 1000), expected: truncate(e.test.expectedOutput, 1000), actual: truncate(e.res.stdout, 1000) });
      }
      if (e.verdict === 'RUNTIME_ERROR') base.stderr = truncate(e.res.stderr || e.res.message, 500);
      return base;
    }),
  };
}

/** Admin: run the reference solution over arbitrary inputs. */
async function runReference(question, inputs) {
  if (!question.referenceSolution) throw new ApiError(400, 'NO_REFERENCE', 'This question has no reference solution');
  return judge0.executeBatch(
    inputs.map((stdin) => ({
      language: question.referenceLanguage,
      source: question.referenceSolution,
      stdin,
      timeLimitSec: Math.max(question.timeLimitSec * 3, 5),
      memoryLimitKb: Math.max(question.memoryLimitKb, 262144),
    }))
  );
}

module.exports = { runCode, submitCode, ensureExpected, runReference, classify, overallStatus };
