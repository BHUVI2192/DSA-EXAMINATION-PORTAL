/**
 * Seed: first admin (from ADMIN_EMAIL / ADMIN_PASSWORD) + the initial 15-question bank.
 * Safe to re-run: existing admins/questions are left untouched unless --force-questions is passed.
 *   npm run seed                      (from /server)
 *   node prisma/seed.js --force-questions   (re-create questions that already exist, by title)
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const questions = require('./seed-data/questions');

const prisma = new PrismaClient();
const force = process.argv.includes('--force-questions');
const skipQuestions = process.argv.includes('--no-questions');

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) {
    console.warn('! ADMIN_EMAIL / ADMIN_PASSWORD not set - no admin created');
    return;
  }
  const existing = await prisma.admin.findUnique({ where: { email } });
  if (existing) {
    console.log(`= admin ${email} already exists (password unchanged)`);
    return;
  }
  await prisma.admin.create({
    data: { email, name: process.env.ADMIN_NAME || 'Administrator', passwordHash: await bcrypt.hash(password, parseInt(process.env.BCRYPT_ROUNDS || '10', 10)) },
  });
  console.log(`+ admin ${email} created`);
}

async function seedQuestions() {
  for (const q of questions) {
    const existing = await prisma.question.findFirst({ where: { title: q.title } });
    if (existing && !force) {
      console.log(`= question "${q.title}" exists (skipped)`);
      continue;
    }
    if (existing && force) {
      const used = await prisma.examQuestion.count({ where: { questionId: existing.id } });
      if (used) {
        console.log(`! question "${q.title}" is used by an exam - not recreated`);
        continue;
      }
      await prisma.question.delete({ where: { id: existing.id } });
    }
    const { tests, reference, ...fields } = q;
    await prisma.question.create({
      data: {
        ...fields,
        maxMarks: 10,
        timeLimitSec: 2,
        memoryLimitKb: 262144,
        languages: ['c', 'cpp', 'java', 'python'],
        referenceSolution: reference,
        referenceLanguage: 'python',
        isPublished: true,
        isActive: true,
        testCases: {
          create: tests.map((t, i) => ({
            kind: t.kind,
            isPublic: t.isPublic,
            category: t.category,
            input: t.kind === 'STATIC' ? t.input : null,
            expectedOutput: t.kind === 'STATIC' ? t.expectedOutput : null,
            template: t.kind === 'TEMPLATE' ? t.template : undefined,
            weight: t.weight || 1,
            position: i,
          })),
        },
      },
    });
    console.log(`+ question "${q.title}" (${q.topic})`);
  }
}

(async () => {
  await seedAdmin();
  if (!skipQuestions) await seedQuestions();
  const count = await prisma.question.count();
  console.log(`Done. Questions in database: ${count}`);
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
