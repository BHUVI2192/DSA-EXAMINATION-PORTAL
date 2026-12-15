const XLSX = require('xlsx');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { randomPassword } = require('../utils/prng');
const { students: schemas } = require('../validators/schemas');

const KEY_MAP = {
  name: 'name', studentname: 'name', fullname: 'name',
  usn: 'usn', rollno: 'usn', rollnumber: 'usn', registerno: 'usn',
  password: 'password', initialpassword: 'password', temppassword: 'password',
  email: 'email', emailaddress: 'email', mail: 'email',
};

function parseSheet(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
  return raw.map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row)) {
      const key = KEY_MAP[String(k).toLowerCase().replace(/[^a-z]/g, '')];
      if (key) out[key] = String(v).trim();
    }
    return out;
  });
}

/**
 * rows: [{ name, usn, password?, email? }]
 * Existing USNs are skipped (never silently overwritten). Blank passwords get a generated one.
 */
async function importStudents(rows, { audit } = {}) {
  const created = [];
  const skipped = [];
  const seen = new Set();
  const existing = new Set((await prisma.student.findMany({ select: { usn: true } })).map((s) => s.usn));

  for (let i = 0; i < rows.length; i++) {
    const rowNo = i + 2; // header is row 1
    const r = rows[i];
    if (!r.name && !r.usn) continue; // blank line
    const generated = !r.password;
    const parsed = schemas.create.safeParse({ name: r.name, usn: r.usn, password: r.password || undefined, email: r.email || undefined });
    if (!parsed.success) {
      skipped.push({ row: rowNo, usn: r.usn || '', reason: parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') });
      continue;
    }
    const d = parsed.data;
    if (seen.has(d.usn)) {
      skipped.push({ row: rowNo, usn: d.usn, reason: 'Duplicate USN in file' });
      continue;
    }
    seen.add(d.usn);
    if (existing.has(d.usn)) {
      skipped.push({ row: rowNo, usn: d.usn, reason: 'USN already exists' });
      continue;
    }
    const password = d.password || randomPassword(10);
    await prisma.student.create({
      data: { name: d.name, usn: d.usn, email: d.email || null, passwordHash: await hashPassword(password), mustChangePassword: true },
    });
    created.push({ name: d.name, usn: d.usn, email: d.email || '', password, generated });
  }
  if (audit) await audit('STUDENTS_IMPORTED', { created: created.length, skipped: skipped.length });
  return { created, skipped };
}

module.exports = { parseSheet, importStudents };
