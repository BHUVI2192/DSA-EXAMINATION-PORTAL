const { ZodError } = require('zod');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const { ApiError } = require('../utils/errors');

const validate = (schema, source = 'body') => (req, res, next) => {
  const parsed = schema.safeParse(req[source]);
  if (!parsed.success) return next(parsed.error);
  req[source] = parsed.data;
  next();
};

function notFound(req, res, next) {
  next(new ApiError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).slice(0, 5).join('; '),
      details: err.issues,
    });
  }
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.code, message: err.message, ...(err.extra ? { extra: err.extra } : {}) });
  }
  if (err && err.code === 'P2002') {
    return res.status(409).json({ error: 'CONFLICT', message: 'A record with the same unique value already exists' });
  }
  if (err && err.code === 'P2025') {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Record not found' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' });
  }
  if (err && err.name === 'MulterError') {
    return res.status(400).json({ error: 'UPLOAD_ERROR', message: err.message });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Something went wrong on the server' });
}

const tooMany = (message) => (req, res) =>
  res.status(429).json({ error: 'RATE_LIMITED', message });

// Behind a college NAT many students share one IP, so the global limiter is generous and the
// sensitive limiters are keyed by account identifier / authenticated user instead of IP alone.
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.RATE_LIMIT_GLOBAL_PER_MIN,
  standardHeaders: true,
  legacyHeaders: false,
  handler: tooMany('Too many requests. Please slow down.'),
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String((req.body && req.body.identifier) || '').toLowerCase()}`,
  handler: tooMany('Too many login attempts. Try again in a few minutes.'),
});

const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String((req.body && req.body.usn) || '').toLowerCase()}`,
  handler: tooMany('Too many requests. Try again later.'),
});

const codeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.RATE_LIMIT_CODE_PER_MIN,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? req.user.id : 'anon'),
  handler: tooMany('You are running code too frequently. Wait a few seconds and try again.'),
});

module.exports = { validate, notFound, errorHandler, globalLimiter, loginLimiter, forgotLimiter, codeLimiter };
