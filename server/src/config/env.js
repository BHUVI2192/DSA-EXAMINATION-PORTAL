const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const int = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};

const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: int(process.env.PORT, 4000),
  CLIENT_URLS: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean),
  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',
  BCRYPT_ROUNDS: int(process.env.BCRYPT_ROUNDS, 10),

  JUDGE0_URL: (process.env.JUDGE0_URL || '').replace(/\/$/, ''),
  JUDGE0_API_KEY: process.env.JUDGE0_API_KEY || '',
  JUDGE0_API_HOST: process.env.JUDGE0_API_HOST || 'judge0-ce.p.rapidapi.com',
  JUDGE0_AUTH_HEADER: process.env.JUDGE0_AUTH_HEADER || 'X-Auth-Token',
  JUDGE0_AUTH_TOKEN: process.env.JUDGE0_AUTH_TOKEN || '',
  JUDGE0_MAX_CONCURRENT: int(process.env.JUDGE0_MAX_CONCURRENT, 10),
  JUDGE0_LANGUAGE_IDS: process.env.JUDGE0_LANGUAGE_IDS || '',

  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: int(process.env.SMTP_PORT, 465),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || process.env.SMTP_USER || '',
  RESET_TOKEN_TTL_MIN: int(process.env.RESET_TOKEN_TTL_MIN, 30),

  EXAM_QUESTION_COUNT: int(process.env.EXAM_QUESTION_COUNT, 15),

  ADMIN_EMAIL: process.env.ADMIN_EMAIL || '',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
  ADMIN_NAME: process.env.ADMIN_NAME || 'Administrator',

  RATE_LIMIT_GLOBAL_PER_MIN: int(process.env.RATE_LIMIT_GLOBAL_PER_MIN, 3000),
  RATE_LIMIT_CODE_PER_MIN: int(process.env.RATE_LIMIT_CODE_PER_MIN, 40),
};

env.isProd = env.NODE_ENV === 'production';

env.assertRuntime = () => {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set');
  }
};

module.exports = env;
