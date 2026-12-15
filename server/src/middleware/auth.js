const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../config/prisma');
const { ApiError, asyncHandler } = require('../utils/errors');

const lastTouch = new Map(); // studentId -> ms

function signToken(user, role) {
  return jwt.sign({ sub: user.id, role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
}

const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN', 'Session expired or invalid. Please log in again.');
  }

  if (payload.role === 'admin') {
    const admin = await prisma.admin.findUnique({ where: { id: payload.sub } });
    if (!admin) throw new ApiError(401, 'INVALID_TOKEN', 'Account not found');
    req.user = { id: admin.id, role: 'admin', name: admin.name, email: admin.email };
  } else if (payload.role === 'student') {
    const s = await prisma.student.findUnique({ where: { id: payload.sub } });
    if (!s) throw new ApiError(401, 'INVALID_TOKEN', 'Account not found');
    if (!s.isActive) throw new ApiError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated. Contact the administrator.');
    req.user = { id: s.id, role: 'student', name: s.name, usn: s.usn, mustChangePassword: s.mustChangePassword };
    const now = Date.now();
    if (now - (lastTouch.get(s.id) || 0) > 30000) {
      lastTouch.set(s.id, now);
      prisma.student.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
    }
  } else {
    throw new ApiError(401, 'INVALID_TOKEN', 'Invalid token');
  }
  next();
});

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
  }
  next();
};

// Students who still use their initial password may only change it.
const requirePasswordChanged = (req, res, next) => {
  if (req.user && req.user.role === 'student' && req.user.mustChangePassword) {
    return next(new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your initial password first'));
  }
  next();
};

module.exports = { authenticate, requireRole, requirePasswordChanged, signToken };
