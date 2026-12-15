#!/usr/bin/env node
/**
 * Bulk-import students from a CSV or Excel file directly into the database.
 *
 *   node scripts/import-students.js path/to/students.csv [--out credentials.csv]
 *
 * Columns (header row required): name, usn, password (optional), email (optional).
 * Blank passwords get a random 10-character password. Existing USNs are skipped, never overwritten.
 * Every imported student must change their initial password at first login.
 *
 * Needs server dependencies installed (npm run install:all) and DATABASE_URL in server/.env.
 * The generated passwords are written ONLY to the --out file (default: credentials-<timestamp>.csv in
 * the current directory). Keep that file private and delete it after distributing the passwords.
 */
const fs = require('fs');
const path = require('path');

const serverDir = path.join(__dirname, '..', 'server');
require(require.resolve('dotenv', { paths: [serverDir] })).config({ path: path.join(serverDir, '.env') });

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
const input = args.find((a, i) => !a.startsWith('--') && i !== outIdx + 1);

if (!input) {
  console.error('Usage: node scripts/import-students.js <students.csv|xlsx> [--out credentials.csv]');
  process.exit(1);
}
if (!fs.existsSync(input)) {
  console.error(`File not found: ${input}`);
  process.exit(1);
}

(async () => {
  const prisma = require(require.resolve('../server/src/config/prisma'));
  const { parseSheet, importStudents } = require('../server/src/services/studentImport');
  try {
    const rows = parseSheet(fs.readFileSync(input));
    if (!rows.length) throw new Error('The file has no data rows');
    const { created, skipped } = await importStudents(rows);
    console.log(`Created: ${created.length}   Skipped: ${skipped.length}`);
    for (const s of skipped) console.log(`  skipped row ${s.row} (${s.usn || 'no USN'}): ${s.reason}`);
    if (created.length) {
      const target = outFile || `credentials-${Date.now()}.csv`;
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = 'name,usn,email,password\n' + created.map((c) => [c.name, c.usn, c.email, c.password].map(esc).join(',')).join('\n') + '\n';
      fs.writeFileSync(target, csv, { mode: 0o600 });
      console.log(`Initial passwords written to ${target}. Keep it private and delete it after use.`);
    }
  } catch (e) {
    console.error('Import failed:', e.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
