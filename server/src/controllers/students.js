const prisma = require('../config/prisma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { hashPassword } = require('../utils/password');
const { randomPassword } = require('../utils/prng');
const { audit } = require('../services/audit');
const { parseSheet, importStudents } = require('../services/studentImport');
const { buildExamDataset, studentSummary } = require('../services/reportData');

const safe = (s) => {
  const { passwordHash, ...rest } = s;
  return rest;
};
const ONLINE_MS = 2 * 60 * 1000;

exports.list = asyncHandler(async (req, res) => {
  const { examId } = req.query;
  const [students, exam] = await Promise.all([
    prisma.student.findMany({ orderBy: { usn: 'asc' } }),
    examId ? prisma.exam.findUnique({ where: { id: String(examId) } }) : prisma.exam.findFirst({ orderBy: { createdAt: 'desc' } }),
  ]);
  let sessions = [];
  let linked = new Set();
  if (exam) {
    sessions = await prisma.examSession.findMany({ where: { examId: exam.id } });
    linked = new Set((await prisma.examStudent.findMany({ where: { examId: exam.id }, select: { studentId: true } })).map((l) => l.studentId));
  }
  const sMap = new Map(sessions.map((s) => [s.studentId, s]));
  const now = Date.now();
  res.json({
    exam: exam ? { id: exam.id, title: exam.title, status: exam.status } : null,
    students: students.map((s) => {
      const ses = sMap.get(s.id);
      return {
        ...safe(s),
        online: !!s.lastSeenAt && now - s.lastSeenAt.getTime() < ONLINE_MS,
        assignedToExam: linked.has(s.id),
        examStatus: ses ? ses.status : linked.has(s.id) ? 'NOT_STARTED' : null,
        violations: ses ? ses.violationCount : 0,
      };
    }),
  });
});

exports.create = asyncHandler(async (req, res) => {
  const { name, usn, email } = req.body;
  const password = req.body.password || randomPassword(10);
  const exists = await prisma.student.findUnique({ where: { usn } });
  if (exists) throw new ApiError(409, 'USN_EXISTS', `A student with USN ${usn} already exists`);
  const student = await prisma.student.create({
    data: { name, usn, email: email || null, passwordHash: await hashPassword(password), mustChangePassword: true },
  });
  await audit(req, 'STUDENT_CREATED', 'Student', student.id, { usn });
  res.status(201).json({ student: safe(student), credentials: { usn, password } });
});

exports.import = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'FILE_REQUIRED', 'Upload a CSV or Excel file in the "file" field');
  let rows;
  try {
    rows = parseSheet(req.file.buffer);
  } catch {
    throw new ApiError(400, 'BAD_FILE', 'Could not read the file. Upload a valid .csv or .xlsx file with columns: name, usn, password, email');
  }
  if (!rows.length) throw new ApiError(400, 'EMPTY_FILE', 'The file has no data rows');
  if (rows.length > 2000) throw new ApiError(400, 'TOO_MANY_ROWS', 'Maximum 2000 rows per import');
  const result = await importStudents(rows, { audit: (a, m) => audit(req, a, 'Student', null, m) });
  res.json(result);
});

exports.get = asyncHandler(async (req, res) => {
  const student = await prisma.student.findUnique({ where: { id: req.params.id } });
  if (!student) throw new ApiError(404, 'NOT_FOUND', 'Student not found');
  const [logins, sessions] = await Promise.all([
    prisma.auditLog.findMany({
      where: { entity: 'Student', entityId: student.id, action: { in: ['LOGIN', 'LOGIN_FAILED', 'PASSWORD_CHANGED', 'PASSWORD_RESET', 'LOGOUT'] } },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, action: true, ip: true, createdAt: true },
    }),
    prisma.examSession.findMany({ where: { studentId: student.id }, include: { exam: { select: { id: true, title: true, totalMarks: true, resultsReleased: true } } }, orderBy: { startedAt: 'desc' } }),
  ]);
  const performance = [];
  for (const s of sessions) {
    const ds = await buildExamDataset(s.examId, { studentId: student.id });
    const row = ds.students[0];
    performance.push({
      examId: s.examId,
      examTitle: s.exam.title,
      status: s.status,
      violations: s.violationCount,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      summary: row ? studentSummary(row) : null,
    });
  }
  res.json({ student: safe(student), loginActivity: logins, performance });
});

exports.patch = asyncHandler(async (req, res) => {
  const data = {};
  for (const k of ['name', 'email', 'isActive']) if (req.body[k] !== undefined) data[k] = req.body[k];
  const student = await prisma.student.update({ where: { id: req.params.id }, data });
  await audit(req, 'STUDENT_UPDATED', 'Student', student.id, data);
  res.json({ student: safe(student) });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const password = req.body.password || randomPassword(10);
  const student = await prisma.student.update({
    where: { id: req.params.id },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true },
  });
  await audit(req, 'ADMIN_PASSWORD_RESET', 'Student', student.id);
  res.json({ credentials: { usn: student.usn, password }, message: 'Password reset. The student must change it at next login.' });
});
