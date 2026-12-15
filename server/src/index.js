const env = require('./config/env');
env.assertRuntime();

const app = require('./app');
const prisma = require('./config/prisma');
const { syncExamWindows } = require('./services/examService');
const judge0 = require('./services/judge0');
const email = require('./services/email');

const server = app.listen(env.PORT, () => {
  console.log(`API listening on :${env.PORT} (${env.NODE_ENV})`);
  console.log(`Judge0: ${judge0.isConfigured() ? env.JUDGE0_URL : 'NOT CONFIGURED - code execution disabled'}`);
  console.log(`SMTP:   ${email.isConfigured() ? env.SMTP_HOST : 'NOT CONFIGURED - password reset emails disabled'}`);
});

// Server-side enforcement of exam deadlines even when nobody is polling.
const expiryTimer = setInterval(() => {
  syncExamWindows(true).catch((e) => console.error('window sync failed:', e.message));
}, 15000);

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  clearInterval(expiryTimer);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
