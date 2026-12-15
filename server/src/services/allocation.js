/**
 * Randomised, position-balanced question allocation + per-student test generation.
 *
 * Every student receives all questions of the exam in an individually randomised order.
 * For each student we fill position 0 first, then the remaining positions in random order; for each
 * slot we pick (at random) among the questions that have been used the FEWEST times at that
 * position so far. This keeps the first question (and every other position) evenly spread over the
 * class instead of purely random. Allocation, seeds and generated tests are persisted, and the
 * whole thing runs under a per-exam advisory lock so concurrent calls cannot double-allocate.
 */
const prisma = require('../config/prisma');
const { makeRng, randomSeed } = require('../utils/prng');
const { buildStudentTests } = require('./testgen');
const { ApiError } = require('../utils/errors');

function chooseOrder(questionIds, counts, rng) {
  const Q = questionIds.length;
  const slots = [0, ...rng.shuffle(Array.from({ length: Q - 1 }, (_, i) => i + 1))];
  const remaining = new Set(questionIds);
  const order = new Array(Q);
  for (const p of slots) {
    let best = [];
    let min = Infinity;
    for (const q of remaining) {
      const c = counts[q][p];
      if (c < min) {
        min = c;
        best = [q];
      } else if (c === min) best.push(q);
    }
    const q = best[rng.int(0, best.length - 1)];
    order[p] = q;
    remaining.delete(q);
    counts[q][p] += 1;
  }
  return order;
}

async function ensureAllocation(examId, studentId) {
  const existing = await prisma.studentQuestionAssignment.count({ where: { examId, studentId } });
  if (existing > 0) return false;

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${examId}))`;
      const again = await tx.studentQuestionAssignment.count({ where: { examId, studentId } });
      if (again > 0) return false;

      const exam = await tx.exam.findUnique({ where: { id: examId } });
      const eqs = await tx.examQuestion.findMany({ where: { examId }, orderBy: { position: 'asc' } });
      if (!eqs.length) throw new ApiError(400, 'NO_QUESTIONS', 'The examination has no questions');
      const questionIds = eqs.map((e) => e.questionId);

      // Position usage so far (class-wide) for balance
      const counts = {};
      for (const q of questionIds) counts[q] = new Array(questionIds.length).fill(0);
      const prior = await tx.studentQuestionAssignment.groupBy({ by: ['questionId', 'position'], where: { examId }, _count: { _all: true } });
      for (const row of prior) if (counts[row.questionId] && row.position < questionIds.length) counts[row.questionId][row.position] = row._count._all;

      const studentSeed = randomSeed();
      const rng = makeRng(`${examId}:${studentId}:${studentSeed}`);
      const order = chooseOrder(questionIds, counts, rng);

      const testCases = await tx.testCase.findMany({ where: { questionId: { in: questionIds } } });
      const byQuestion = new Map();
      for (const tc of testCases) {
        if (!byQuestion.has(tc.questionId)) byQuestion.set(tc.questionId, []);
        byQuestion.get(tc.questionId).push(tc);
      }

      const assignments = [];
      const generated = [];
      order.forEach((questionId, position) => {
        const seed = `${studentSeed}:${questionId}`;
        assignments.push({ examId, studentId, questionId, position, seed, unlocked: exam.sequentialReveal ? position === 0 : true });
        const tests = buildStudentTests(byQuestion.get(questionId) || [], seed);
        for (const t of tests) generated.push({ examId, studentId, questionId, ...t });
      });

      await tx.studentQuestionAssignment.createMany({ data: assignments });
      if (generated.length) await tx.generatedTestCase.createMany({ data: generated });
      return true;
    },
    { timeout: 60000, maxWait: 30000 }
  );
}

/** Admin-only: wipe allocation + generated tests for an exam (only when no session has started). */
async function resetAllocation(examId) {
  const started = await prisma.examSession.count({ where: { examId } });
  if (started > 0) throw new ApiError(409, 'EXAM_HAS_SESSIONS', 'Cannot reallocate: students have already started this examination');
  await prisma.$transaction([
    prisma.generatedTestCase.deleteMany({ where: { examId } }),
    prisma.studentQuestionAssignment.deleteMany({ where: { examId } }),
  ]);
}

async function allocateAll(examId) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${examId}))`;

      const [exam, links, eqs, prior] = await Promise.all([
        tx.exam.findUnique({ where: { id: examId } }),
        tx.examStudent.findMany({ where: { examId }, select: { studentId: true } }),
        tx.examQuestion.findMany({ where: { examId }, orderBy: { position: 'asc' } }),
        tx.studentQuestionAssignment.findMany({
          where: { examId },
          select: { studentId: true, questionId: true, position: true },
        }),
      ]);
      if (!exam || !links.length) return { students: links.length, newlyAllocated: 0 };
      if (!eqs.length) throw new ApiError(400, 'NO_QUESTIONS', 'The examination has no questions');

      const allocatedStudents = new Set(prior.map((a) => a.studentId));
      const missing = links.filter((l) => !allocatedStudents.has(l.studentId));
      if (!missing.length) return { students: links.length, newlyAllocated: 0 };

      const questionIds = eqs.map((e) => e.questionId);
      const counts = {};
      for (const q of questionIds) counts[q] = new Array(questionIds.length).fill(0);
      for (const row of prior) {
        if (counts[row.questionId] && row.position < questionIds.length) counts[row.questionId][row.position] += 1;
      }

      const testCases = await tx.testCase.findMany({ where: { questionId: { in: questionIds } } });
      const byQuestion = new Map();
      for (const tc of testCases) {
        if (!byQuestion.has(tc.questionId)) byQuestion.set(tc.questionId, []);
        byQuestion.get(tc.questionId).push(tc);
      }

      const assignments = [];
      const generated = [];
      for (const { studentId } of missing) {
        const studentSeed = randomSeed();
        const rng = makeRng(`${examId}:${studentId}:${studentSeed}`);
        const order = chooseOrder(questionIds, counts, rng);
        order.forEach((questionId, position) => {
          const seed = `${studentSeed}:${questionId}`;
          assignments.push({
            examId,
            studentId,
            questionId,
            position,
            seed,
            unlocked: exam.sequentialReveal ? position === 0 : true,
          });
          const tests = buildStudentTests(byQuestion.get(questionId) || [], seed);
          for (const t of tests) generated.push({ examId, studentId, questionId, ...t });
        });
      }

      if (assignments.length) await tx.studentQuestionAssignment.createMany({ data: assignments });
      for (let i = 0; i < generated.length; i += 2000) {
        await tx.generatedTestCase.createMany({ data: generated.slice(i, i + 2000) });
      }
      return { students: links.length, newlyAllocated: missing.length };
    },
    { timeout: 60000, maxWait: 30000 }
  );
}

module.exports = { ensureAllocation, allocateAll, resetAllocation, chooseOrder };
