const { PrismaClient } = require('@prisma/client');

// Single shared client. DATABASE_URL should be the Supabase *pooled* connection string.
const prisma = new PrismaClient({
  log: process.env.PRISMA_LOG_QUERIES === '1' ? ['query', 'warn', 'error'] : ['warn', 'error'],
});

module.exports = prisma;
