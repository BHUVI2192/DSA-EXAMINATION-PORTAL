const crypto = require('crypto');
const prisma = require('../config/prisma');
const env = require('../config/env');
const { ApiError, asyncHandler } = require('../utils/errors');
const { hashPassword, verifyPassword, DUMMY_HASH } = require('../utils/password');
const { signToken } = require('../middleware/auth');
const { audit, auditAs } = require('../services/audit');
const { sendPasswordResetEmail } = require('../services/email');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const publicUser = (role, u) =>
  role === 'admin'
    ? { id: u.id, role, name: u.name, email: u.email }
    : { id: u.id, role, name: u.name, usn: u.usn, email: u.email, mustChangePassword: u.mustChangePassword };

exports.login = asyncHandler(async (req, res) => {
  const { identifier, password, role } = req.body;
  const invalid = new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');

  if (role === 'admin') {
    const admin = await prisma.admin.findUnique({ where: { email: identifier.toLowerCase() } });
    const ok = await verifyPassword(password, admin ? admin.passwordHash : DUMMY_HASH);
    if (!admin || !ok) {
      await auditAs('SYSTEM', null, 'LOGIN_FAILED', 'Admin', null, { identifier: identifier.toLowerCase() }, req.ip);
      throw invalid;
    }
    await auditAs('ADMIN', admin.id, 'LOGIN', 'Admin', admin.id, { ua: req.headers['user-agent'] }, req.ip);
    return res.json({ token: signToken(admin, 'admin'), user: publicUser('admin', admin) });
  }

  const student = await prisma.student.findUnique({ where: { usn: identifier.toUpperCase() } });
  const ok = await verifyPassword(password, student ? student.passwordHash : DUMMY_HASH);
  if (!student || !ok) {
    await auditAs('SYSTEM', null, 'LOGIN_FAILED', 'Student', student ? student.id : null, { usn: identifier.toUpperCase() }, req.ip);
    throw invalid;
  }
  if (!student.isActive) throw new ApiError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated. Contact the administrator.');
  const updated = await prisma.student.update({
    where: { id: student.id },
    data: { lastLoginAt: new Date(), lastSeenAt: new Date(), loginCount: { increment: 1 } },
  });
  await auditAs('STUDENT', student.id, 'LOGIN', 'Student', student.id, { usn: student.usn, ua: req.headers['user-agent'] }, req.ip);
  res.json({ token: signToken(student, 'student'), user: publicUser('student', updated) });
});

exports.me = asyncHandler(async (req, res) => {
  if (req.user.role === 'admin') {
    const a = await prisma.admin.findUnique({ where: { id: req.user.id } });
    return res.json({ user: publicUser('admin', a) });
  }
  const s = await prisma.student.findUnique({ where: { id: req.user.id } });
  res.json({ user: publicUser('student', s) });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const isAdmin = req.user.role === 'admin';
  const account = isAdmin
    ? await prisma.admin.findUnique({ where: { id: req.user.id } })
    : await prisma.student.findUnique({ where: { id: req.user.id } });
  if (!(await verifyPassword(currentPassword, account.passwordHash))) {
    throw new ApiError(400, 'WRONG_PASSWORD', 'Current password is incorrect');
  }
  if (currentPassword === newPassword) throw new ApiError(400, 'SAME_PASSWORD', 'New password must be different from the current password');
  const passwordHash = await hashPassword(newPassword);
  if (isAdmin) await prisma.admin.update({ where: { id: account.id }, data: { passwordHash } });
  else await prisma.student.update({ where: { id: account.id }, data: { passwordHash, mustChangePassword: false } });
  await audit(req, 'PASSWORD_CHANGED', isAdmin ? 'Admin' : 'Student', account.id);
  res.json({ message: 'Password updated', user: publicUser(req.user.role, { ...account, mustChangePassword: false }) });
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  const usn = req.body.usn.toUpperCase();
  // Identical response regardless of whether the USN/email exists. Work happens after responding.
  res.json({ message: 'If an account with a registered email exists for that USN, a password reset link has been sent.' });

  setImmediate(async () => {
    try {
      const student = await prisma.student.findUnique({ where: { usn } });
      if (!student || !student.email || !student.isActive) return;
      const token = crypto.randomBytes(32).toString('hex');
      await prisma.passwordResetToken.create({
        data: { studentId: student.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + env.RESET_TOKEN_TTL_MIN * 60000) },
      });
      const link = `${env.CLIENT_URLS[0]}/reset-password?token=${token}`;
      const sent = await sendPasswordResetEmail(student.email, student.name, link);
      await auditAs('STUDENT', student.id, sent ? 'RESET_EMAIL_SENT' : 'RESET_EMAIL_FAILED', 'Student', student.id, null, req.ip);
    } catch (err) {
      console.error('forgot-password background task failed:', err.message);
    }
  });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new ApiError(400, 'INVALID_RESET_TOKEN', 'This reset link is invalid or has expired. Request a new one.');
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    // single-use: only one request can flip usedAt from null
    const claimed = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new ApiError(400, 'INVALID_RESET_TOKEN', 'This reset link has already been used.');
    await tx.student.update({ where: { id: record.studentId }, data: { passwordHash, mustChangePassword: false } });
    await tx.passwordResetToken.updateMany({ where: { studentId: record.studentId, usedAt: null }, data: { usedAt: new Date() } });
  });
  await auditAs('STUDENT', record.studentId, 'PASSWORD_RESET', 'Student', record.studentId, null, req.ip);
  res.json({ message: 'Password has been reset. You can now log in.' });
});

exports.logout = asyncHandler(async (req, res) => {
  await audit(req, 'LOGOUT', req.user.role === 'admin' ? 'Admin' : 'Student', req.user.id);
  if (req.user.role === 'student') {
    await prisma.student.update({ where: { id: req.user.id }, data: { lastSeenAt: new Date(0) } }).catch(() => {});
  }
  res.json({ message: 'Logged out' });
});
