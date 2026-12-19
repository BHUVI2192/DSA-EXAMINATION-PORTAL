const { z } = require('zod');
const { TOPICS, LANGUAGES } = require('../utils/constants');

const usn = z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_-]+$/, 'USN may contain letters, digits, - and _').transform((s) => s.toUpperCase());
const initialPassword = z.string().min(6, 'Password must be at least 6 characters').max(100);
const newPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(100)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Password must contain at least one letter and one digit');
const optionalEmail = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().trim().email().max(200).nullable());
const id = z.string().uuid();

const auth = {
  login: z.object({
    identifier: z.string().trim().min(1).max(200),
    password: z.string().min(1).max(200),
    role: z.enum(['student', 'admin']),
  }),
  changePassword: z.object({ currentPassword: z.string().min(1).max(200), newPassword }),
  forgot: z.object({ usn: z.string().trim().min(1).max(40) }),
  reset: z.object({ token: z.string().min(20).max(200), newPassword }),
};

const students = {
  create: z.object({ name: z.string().trim().min(1).max(120), usn, password: initialPassword.optional(), email: optionalEmail.optional() }),
  patch: z.object({ name: z.string().trim().min(1).max(120).optional(), email: optionalEmail.optional(), isActive: z.boolean().optional() }),
  resetPassword: z.object({ password: initialPassword.optional() }),
};

const testCase = z
  .object({
    id: id.optional(),
    kind: z.enum(['STATIC', 'TEMPLATE']).default('STATIC'),
    isPublic: z.boolean().default(false),
    category: z.string().trim().max(30).default('normal'),
    input: z.string().max(200000).nullable().optional(),
    expectedOutput: z.string().max(200000).nullable().optional(),
    template: z.any().nullable().optional(),
    variantGroup: z.string().trim().max(60).nullable().optional(),
    weight: z.number().int().min(1).max(100).default(1),
  })
  .superRefine((tc, ctx) => {
    if (tc.kind === 'STATIC' && (tc.input == null || tc.input === '')) ctx.addIssue({ code: 'custom', message: 'STATIC test case needs an input', path: ['input'] });
    if (tc.kind === 'TEMPLATE' && !tc.template) ctx.addIssue({ code: 'custom', message: 'TEMPLATE test case needs a template', path: ['template'] });
  });

const questionBase = z.object({
  title: z.string().trim().min(1).max(200),
  topic: z.enum(TOPICS),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM'),
  statement: z.string().min(1).max(20000),
  inputFormat: z.string().max(5000).default(''),
  outputFormat: z.string().max(5000).default(''),
  constraints: z.string().max(5000).default(''),
  sampleInput: z.string().max(20000).default(''),
  sampleOutput: z.string().max(20000).default(''),
  notes: z.string().max(10000).nullable().optional(),
  maxMarks: z.number().int().min(1).max(1000).default(10),
  timeLimitSec: z.number().min(0.1).max(15).default(2),
  memoryLimitKb: z.number().int().min(16384).max(512000).default(262144),
  languages: z.array(z.enum(LANGUAGES)).min(1).default(LANGUAGES),
  referenceSolution: z.string().max(100000).nullable().optional(),
  referenceLanguage: z.enum(LANGUAGES).default('python'),
  starterCode: z.record(z.string().max(20000)).nullable().optional(),
  isPublished: z.boolean().optional(),
  isActive: z.boolean().optional(),
  testCases: z.array(testCase).max(60).optional(),
});

const questions = {
  create: questionBase,
  patch: questionBase.partial(),
};

const exams = {
  create: z.object({
    title: z.string().trim().min(1).max(200),
    instructions: z.string().max(10000).nullable().optional(),
    durationMinutes: z.number().int().min(1).max(600).default(180),
    startTime: z.string().datetime({ offset: true }).nullable().optional(),
    endTime: z.string().datetime({ offset: true }).nullable().optional(),
    maxViolations: z.number().int().min(1).max(20).default(3),
    passPercent: z.number().int().min(0).max(100).default(40),
    sequentialReveal: z.boolean().default(false),
    maxSubmissionsPerQuestion: z.number().int().min(1).max(100).default(15),
    questionIds: z.array(id).min(1).max(100),
    questionMarks: z.record(z.number().int().min(1).max(1000)).optional(),
    studentIds: z.array(id).max(1000).optional(),
    allStudents: z.boolean().optional(),
  }),
  patch: z.object({
    title: z.string().trim().min(1).max(200).optional(),
    instructions: z.string().max(10000).nullable().optional(),
    durationMinutes: z.number().int().min(1).max(600).optional(),
    startTime: z.string().datetime({ offset: true }).nullable().optional(),
    endTime: z.string().datetime({ offset: true }).nullable().optional(),
    maxViolations: z.number().int().min(1).max(20).optional(),
    passPercent: z.number().int().min(0).max(100).optional(),
    sequentialReveal: z.boolean().optional(),
    maxSubmissionsPerQuestion: z.number().int().min(1).max(100).optional(),
    questionIds: z.array(id).min(1).max(100).optional(),
    questionMarks: z.record(z.number().int().min(1).max(1000)).optional(),
    studentIds: z.array(id).max(1000).optional(),
  }),
  addStudents: z.object({ studentIds: z.array(id).min(1).max(1000) }),
  begin: z.object({}).passthrough(),
  terminate: z.object({ studentId: id.optional(), reason: z.string().max(300).optional() }),
  release: z.object({ release: z.boolean() }),
  studentPatch: z.object({ allowMultiSession: z.boolean() }),
};

const code = {
  run: z.object({
    examId: id,
    questionId: id,
    language: z.enum(LANGUAGES),
    code: z.string().min(1, 'Code is empty').max(100000),
    customInput: z.string().max(10000).nullable().optional(),
  }),
  submit: z.object({ examId: id, questionId: id, language: z.enum(LANGUAGES), code: z.string().min(1, 'Code is empty').max(100000) }),
  saveDraft: z.object({ examId: id, questionId: id, language: z.enum(LANGUAGES), code: z.string().max(100000) }),
};

const COUNTED_VIOLATIONS = [
  'FULLSCREEN_EXIT',
  'TAB_SWITCH',
  'WINDOW_BLUR',
  'LOOKING_AWAY',
  'NO_FACE',
  'MULTIPLE_FACES',
  'FACE_MISMATCH',
];
const INFO_EVENTS = [
  'COPY_ATTEMPT',
  'PASTE_ATTEMPT',
  'CUT_ATTEMPT',
  'CONTEXT_MENU',
  'DEVTOOLS_SHORTCUT',
  'FULLSCREEN_DENIED',
  'CAMERA_VERIFIED',
  'CAMERA_DENIED',
];
const violation = z.object({
  examId: id,
  type: z.enum([...COUNTED_VIOLATIONS, ...INFO_EVENTS]),
  details: z.string().max(300).optional(),
  snapshot: z.string().max(120000).optional(),
});

module.exports = { auth, students, questions, exams, code, violation, COUNTED_VIOLATIONS, INFO_EVENTS };
