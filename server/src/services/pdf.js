const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { TOPIC_LABELS } = require('../utils/constants');

const LOGO_PATH = path.join(__dirname, '../assets/pes-logo.png');
const LANG_LABEL = { c: 'C', cpp: 'C++', java: 'Java', python: 'Python 3' };

const TZ = process.env.REPORT_TZ || 'Asia/Kolkata';
// Built-in PDF fonts are WinAnsi: replace anything outside Latin-1 so text never breaks layout.
const clean = (s) => String(s == null ? '' : s).replace(/[^\x09\x0A\x20-\x7E -ÿ]/g, '?');
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }) : '-');
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const minutesBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)) : null);

const COLORS = { primary: '#1e3a8a', text: '#111827', muted: '#64748b', head: '#e2e8f0', zebra: '#f8fafc', line: '#cbd5e1' };
const RATING_COLORS = { Excellent: '#15803d', Good: '#0369a1', 'Needs Improvement': '#b45309', Weak: '#b91c1c', 'Not Attempted': '#6b7280' };

class Report {
  constructor({ landscape = false, footer, title }) {
    this.footer = footer;
    this.doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 40, bufferPages: true, info: { Title: clean(title || 'Report'), Author: 'DSA Examination Platform' } });
  }
  get width() {
    return this.doc.page.width - this.doc.page.margins.left - this.doc.page.margins.right;
  }
  get bottom() {
    return this.doc.page.height - this.doc.page.margins.bottom;
  }
  get left() {
    return this.doc.page.margins.left;
  }
  ensure(h) {
    if (this.doc.y + h > this.bottom) this.doc.addPage();
  }
  titleBlock(subtitleLines = []) {
    const d = this.doc;
    d.font('Helvetica-Bold').fontSize(20).fillColor(COLORS.primary).text('LEARNING ACTIVITY 1', this.left, d.y, { width: this.width, align: 'center' });
    d.fontSize(16).text('COMPETITIVE PROGRAMMING ASSIGNMENTS', { width: this.width, align: 'center' });
    d.moveDown(0.4);
    d.moveTo(this.left, d.y).lineTo(this.left + this.width, d.y).strokeColor(COLORS.primary).lineWidth(1.5).stroke();
    d.moveDown(0.5);
    for (const l of subtitleLines) d.font('Helvetica').fontSize(10).fillColor(COLORS.muted).text(clean(l), this.left, d.y, { width: this.width, align: 'center' });
    d.moveDown(0.6);
    d.x = this.left;
  }
  h2(text) {
    this.ensure(60);
    const d = this.doc;
    d.moveDown(0.6);
    d.font('Helvetica-Bold').fontSize(12).fillColor(COLORS.primary).text(clean(text), this.left, d.y, { width: this.width });
    d.moveTo(this.left, d.y + 1).lineTo(this.left + this.width, d.y + 1).strokeColor(COLORS.line).lineWidth(0.7).stroke();
    d.moveDown(0.4);
    d.x = this.left;
  }
  h3(text) {
    this.ensure(30);
    this.doc.moveDown(0.3).font('Helvetica-Bold').fontSize(10).fillColor(COLORS.text).text(clean(text), this.left, this.doc.y, { width: this.width });
    this.doc.moveDown(0.2);
  }
  para(text, opt = {}) {
    this.ensure(20);
    this.doc.font(opt.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opt.size || 9).fillColor(opt.color || COLORS.text).text(clean(text), this.left, this.doc.y, { width: this.width, align: opt.align || 'left' });
    this.doc.moveDown(0.3);
  }
  bullets(items, opt = {}) {
    for (const it of items) {
      const text = clean(typeof it === 'string' ? it : it.text);
      const prefix = typeof it === 'object' && it.label ? it.label : null;
      this.ensure(24);
      const d = this.doc;
      d.font('Helvetica').fontSize(opt.size || 9).fillColor(COLORS.text);
      const y = d.y;
      d.text('-', this.left + 4, y, { width: 10 });
      d.text('', this.left + 16, y);
      if (prefix) {
        d.font('Helvetica-Bold').text(`${clean(prefix)} `, this.left + 16, y, { width: this.width - 16, continued: true }).font('Helvetica').text(text, { width: this.width - 16 });
      } else d.text(text, this.left + 16, y, { width: this.width - 16 });
      d.moveDown(0.25);
    }
    this.doc.x = this.left;
  }
  /** rows: [[label, value], ...] rendered as a bordered 2-column grid (optionally N pairs per row) */
  kv(rows, pairsPerRow = 1) {
    const d = this.doc;
    const colW = this.width / pairsPerRow;
    const keyW = colW * 0.42;
    for (let i = 0; i < rows.length; i += pairsPerRow) {
      const chunk = rows.slice(i, i + pairsPerRow);
      d.font('Helvetica').fontSize(9);
      const h = Math.max(...chunk.map(([k, v]) => Math.max(d.heightOfString(clean(k), { width: keyW - 8 }), d.heightOfString(clean(v), { width: colW - keyW - 8 })))) + 8;
      this.ensure(h);
      const y = d.y;
      chunk.forEach(([k, v], j) => {
        const x = this.left + j * colW;
        d.rect(x, y, keyW, h).fill(COLORS.zebra);
        d.rect(x, y, colW, h).strokeColor(COLORS.line).lineWidth(0.5).stroke();
        d.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(9).text(clean(k), x + 4, y + 4, { width: keyW - 8, lineBreak: true });
        d.fillColor(COLORS.text).font('Helvetica').fontSize(9).text(clean(v), x + keyW + 4, y + 4, { width: colW - keyW - 8 });
      });
      d.y = y + h;
    }
    d.x = this.left;
    d.moveDown(0.3);
  }
  /** cols: [{ label, w, align?, color?(value,row) }]; rows: arrays of values */
  table(cols, rows, opt = {}) {
    const d = this.doc;
    const fs = opt.fontSize || 8;
    const pad = 3;
    const total = cols.reduce((s, c) => s + c.w, 0);
    const widths = cols.map((c) => (c.w / total) * this.width);
    const drawRow = (cells, header, zebra, rawRow) => {
      d.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(fs);
      const texts = cells.map((c) => clean(c));
      const h = Math.max(...texts.map((t, i) => d.heightOfString(t, { width: widths[i] - pad * 2 }))) + pad * 2;
      if (d.y + h > this.bottom) {
        d.addPage();
        if (!header) drawRow(cols.map((c) => c.label), true, false);
      }
      const y = d.y;
      let x = this.left;
      d.rect(this.left, y, this.width, h).fill(header ? COLORS.head : zebra ? COLORS.zebra : '#ffffff');
      texts.forEach((t, i) => {
        const color = !header && cols[i].color ? cols[i].color(cells[i], rawRow) : COLORS.text;
        d.fillColor(color).font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(fs).text(t, x + pad, y + pad, { width: widths[i] - pad * 2, align: cols[i].align || 'left' });
        x += widths[i];
      });
      d.rect(this.left, y, this.width, h).strokeColor(COLORS.line).lineWidth(0.4).stroke();
      d.y = y + h;
    };
    drawRow(cols.map((c) => c.label), true, false);
    if (!rows.length) {
      d.font('Helvetica-Oblique').fontSize(fs);
      const msg = clean(opt.empty || 'No data');
      const h = d.heightOfString(msg, { width: this.width - pad * 2 }) + pad * 2;
      if (d.y + h > this.bottom) d.addPage();
      const y = d.y;
      d.rect(this.left, y, this.width, h).strokeColor(COLORS.line).lineWidth(0.4).stroke();
      d.fillColor(COLORS.muted).text(msg, this.left + pad, y + pad, { width: this.width - pad * 2 });
      d.y = y + h;
    }
    rows.forEach((r, i) => drawRow(r, false, i % 2 === 1, r));
    d.x = this.left;
    d.moveDown(0.5);
  }
  pipe(res, filename) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.\- ]/g, '_')}"`);
    res.setHeader('Cache-Control', 'no-store');
    this.doc.pipe(res);
  }
  end() {
    const d = this.doc;
    const range = d.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      d.switchToPage(i);
      const m = d.page.margins.bottom;
      d.page.margins.bottom = 0;
      d.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(`${clean(this.footer)}   |   Page ${i + 1} of ${range.count}`, this.left, d.page.height - 26, { width: this.width, align: 'center', lineBreak: false });
      d.page.margins.bottom = m;
    }
    d.end();
  }
}

// ---------------------------------------------------------------- student sections
function renderStudentSections(r, row, exam, { compact = false } = {}) {
  const s = row.student;
  const ses = row.session;
  const usedMin = ses ? minutesBetween(ses.startedAt, ses.finishedAt || new Date()) : null;

  r.h2('A. Student Information');
  r.kv(
    [
      ['Student name', s.name],
      ['USN', s.usn],
      ['Examination', exam.title],
      ['Examination date', ses ? fmtDate(ses.startedAt) : exam.startTime ? fmtDate(exam.startTime) : 'Not attempted'],
      ['Examination duration', `${exam.durationMinutes} minutes allotted${usedMin != null ? `, ${usedMin} minutes used` : ''}`],
      ['Report generated on', fmtDateTime(new Date())],
    ],
    2
  );

  r.h2('B. Performance Summary');
  const t = row.totals;
  r.kv(
    [
      ['Maximum marks', t.maxMarks],
      ['Marks obtained', t.marks],
      ['Percentage', `${t.pct}%`],
      ['Completion status', row.completion + (ses && ses.violations ? ` (${ses.violations} violation${ses.violations > 1 ? 's' : ''})` : '')],
      ['Questions attempted', `${t.attempted} of ${row.perQuestion.length}`],
      ['Questions solved (all tests passed)', t.solved],
      ['Questions failed (attempted, not fully solved)', t.failed],
      ['Number of submissions', t.submissions],
      ['Test cases passed (best submissions)', t.testsPassed],
      ['Test cases failed (best submissions)', t.testsFailed],
    ],
    2
  );

  r.h2('C. Topic-wise Performance');
  r.table(
    [
      { label: 'Topic', w: 30 },
      { label: 'Solved', w: 9, align: 'center' },
      { label: 'Marks', w: 10, align: 'center' },
      { label: 'Max', w: 8, align: 'center' },
      { label: '%', w: 8, align: 'center' },
      { label: 'Rating', w: 17, color: (v) => RATING_COLORS[v] || COLORS.text },
    ],
    row.topics.map((x) => [x.label, x.questions ? `${x.solved}/${x.questions}` : '-', x.marks, x.maxMarks, x.questions ? `${x.pct}` : '-', x.rating]),
    { fontSize: 8.5 }
  );
  r.para('Ratings are computed from marks obtained in the topic: Excellent >= 85%, Good >= 65%, Needs Improvement >= 40%, Weak < 40%.', { size: 7.5, color: COLORS.muted });

  r.h2('D. Mistakes and Areas of Improvement');
  r.table(
    [
      { label: 'Question', w: 17 },
      { label: 'Topic', w: 14 },
      { label: 'Error category', w: 14 },
      { label: 'What went wrong', w: 30 },
      { label: 'Suggested improvement', w: 26 },
      { label: 'Evidence', w: 11 },
    ],
    row.issues.map((i) => [i.questionTitle, i.topicLabel, i.category, i.detail, i.improvement, i.basis]),
    { fontSize: 7.5, empty: 'No issues identified - all questions were solved.' }
  );
  if (!compact) r.para('Evidence "Measured" = taken directly from test results; "Inferred" = an interpretation of those results and not a verified diagnosis.', { size: 7.5, color: COLORS.muted });

  r.h2('E. Recommendations');
  r.bullets(row.recommendations.map((x) => ({ label: 'Measured:', text: `${x.measured}  Suggested focus (inferred): ${x.suggestion}` })), { size: 8.5 });

  if (!compact) {
    r.h2('F. Question-wise Results');
    r.table(
      [
        { label: 'Question', w: 32 },
        { label: 'Topic', w: 24 },
        { label: 'Submissions', w: 13, align: 'center' },
        { label: 'Tests passed', w: 12, align: 'center' },
        { label: 'Marks', w: 10, align: 'center' },
        { label: 'Result', w: 14 },
      ],
      row.perQuestion.map((p) => [p.title, TOPIC_LABELS[p.topic], p.submissions, p.attempted ? `${p.passed}/${p.total}` : '-', `${p.marks}/${p.maxMarks}`, p.status.replace(/_/g, ' ')]),
      { fontSize: 8 }
    );
  }
}

function drawPesCoverPage(doc, exam, row) {
  const pw = doc.page.width;
  const ph = doc.page.height;
  const s = row.student;
  const ses = row.session;
  const t = row.totals;
  const subDate = ses && (ses.finishedAt || ses.startedAt) ? fmtDate(ses.finishedAt || ses.startedAt) : fmtDate(new Date());

  // Double outer border
  doc.rect(24, 24, pw - 48, ph - 48).lineWidth(2).strokeColor('#111827').stroke();
  doc.rect(28, 28, pw - 56, ph - 56).lineWidth(0.75).strokeColor('#111827').stroke();

  // Institutional header box
  const hdrX = 42;
  const hdrY = 48;
  const hdrW = pw - 84;
  const hdrTopH = 62;
  const hdrBotH = 22;
  doc.rect(hdrX, hdrY, hdrW, hdrTopH + hdrBotH).lineWidth(1.1).strokeColor('#1e3a8a').stroke();
  doc.moveTo(hdrX + 68, hdrY).lineTo(hdrX + 68, hdrY + hdrTopH).strokeColor('#1e3a8a').lineWidth(1).stroke();
  doc.moveTo(hdrX, hdrY + hdrTopH).lineTo(hdrX + hdrW, hdrY + hdrTopH).strokeColor('#1e3a8a').lineWidth(1).stroke();

  if (fs.existsSync(LOGO_PATH)) {
    doc.image(LOGO_PATH, hdrX + 10, hdrY + 7, { fit: [48, 48], align: 'center', valign: 'center' });
  }

  doc.font('Times-Bold').fontSize(10.5).fillColor('#111827')
    .text(clean('Prerana Educational and Social Trust®'), hdrX + 68, hdrY + 9, { width: hdrW - 68, align: 'center' });
  doc.font('Times-Bold').fontSize(14).fillColor('#111827')
    .text('PES Institute of Technology and Management', hdrX + 68, hdrY + 24, { width: hdrW - 68, align: 'center' });
  doc.font('Times-Bold').fontSize(9.5).fillColor('#111827')
    .text('NH-206, Sagar Road, Shivamogga-577204', hdrX + 68, hdrY + 43, { width: hdrW - 68, align: 'center' });
  doc.font('Times-Bold').fontSize(12).fillColor('#111827')
    .text('Department of Computer Engineering', hdrX, hdrY + hdrTopH + 5, { width: hdrW, align: 'center' });

  // Subtle faded center watermark
  if (fs.existsSync(LOGO_PATH)) {
    doc.save();
    doc.opacity(0.08);
    doc.image(LOGO_PATH, (pw - 280) / 2, 320, { width: 280, height: 280 });
    doc.restore();
  }

  // Framed title box
  const titleY = 175;
  const titleX = 58;
  const titleW = pw - 116;
  const titleH = 122;
  doc.roundedRect(titleX, titleY, titleW, titleH, 10).lineWidth(1.5).strokeColor('#111827').stroke();
  doc.roundedRect(titleX + 4, titleY + 4, titleW - 8, titleH - 8, 8).lineWidth(0.5).strokeColor('#64748b').stroke();

  doc.font('Times-Roman').fontSize(22).fillColor('#111827')
    .text('Program Report', titleX, titleY + 24, { width: titleW, align: 'center' });
  doc.font('Times-Roman').fontSize(19).fillColor('#111827')
    .text('Data Structures & Algorithms', titleX, titleY + 58, { width: titleW, align: 'center' });
  doc.font('Times-Italic').fontSize(12).fillColor('#475569')
    .text(clean(exam.title || 'Learning Activity 1 — Competitive Programming Assignments'), titleX + 10, titleY + 88, { width: titleW - 20, align: 'center' });

  // Metadata lines
  doc.font('Times-Roman').fontSize(13).fillColor('#111827');
  doc.text(`Date of Submission:   ${subDate}`, 70, 360);
  doc.text(`Marks Obtained:   ${t.marks} / ${t.maxMarks}`, 70, 405);
  doc.text('Submitted By:', 70, 452);

  // Centered Submitted By table
  const col1W = 145;
  const col2W = 265;
  const tblW = col1W + col2W;
  const tblX = (pw - tblW) / 2;
  let ry = 486;
  const tblRows = [
    ['Activity Number', 'Learning Activity 01'],
    ['Name:', clean(s.name)],
    ['USN:', clean(s.usn)],
    ['Semester:', '3rd Semester'],
  ];
  for (const [k, v] of tblRows) {
    const rh = 34;
    doc.rect(tblX, ry, col1W, rh).lineWidth(0.8).strokeColor('#1e293b').stroke();
    doc.rect(tblX + col1W, ry, col2W, rh).lineWidth(0.8).strokeColor('#1e293b').stroke();
    doc.font('Times-Roman').fontSize(12.5).fillColor('#111827').text(k, tblX + 8, ry + 10, { width: col1W - 16, align: 'center' });
    doc.font(k === 'USN:' ? 'Courier-Bold' : 'Times-Bold').fontSize(12).fillColor('#111827').text(v, tblX + col1W + 8, ry + 10, { width: col2W - 16, align: 'center' });
    ry += rh;
  }

  // Footer signatures
  doc.font('Times-Roman').fontSize(12).fillColor('#111827')
    .text('Submitted To,', 300, 682, { width: 225, align: 'left' });
  doc.font('Times-Roman').fontSize(12).fillColor('#111827')
    .text('Dr. Arjun U,', 300, 700, { width: 225, align: 'right' })
    .text('Professor and HOD', 300, 716, { width: 225, align: 'right' })
    .text('Department of CE, PESITM,', 300, 732, { width: 225, align: 'right' })
    .text('Shivamogga.', 300, 748, { width: 225, align: 'right' });

  doc.font('Times-Bold').fontSize(12.5).fillColor('#111827')
    .text('Signature of the Student', 68, 728);
}

function streamStudentReport(res, exam, row) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    bufferPages: true,
    info: { Title: clean(`Program Report - ${row.student.usn}`), Author: 'DSA Examination Platform' },
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${`ProgramReport_${row.student.usn}.pdf`.replace(/[^\w.\- ]/g, '_')}"`);
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  // Page 1: Cover page
  drawPesCoverPage(doc, exam, row);

  // Page 2: Summary Table + Programs & Code
  const left = 40;
  const contentW = doc.page.width - 80;
  const bottom = doc.page.height - 46;
  const ensure = (h) => {
    if (doc.y + h > bottom) doc.addPage();
  };

  doc.addPage();
  doc.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.primary)
    .text(clean(`Marks Summary — ${row.student.name} (${row.student.usn})`), left, 45, { width: contentW });
  doc.moveTo(left, doc.y + 3).lineTo(left + contentW, doc.y + 3).lineWidth(1).strokeColor(COLORS.primary).stroke();
  doc.moveDown(0.7);

  const cols = [
    { label: '#', w: 22, align: 'center' },
    { label: 'Program Title', w: 192 },
    { label: 'Topic', w: 86 },
    { label: 'Lang', w: 46, align: 'center' },
    { label: 'Tests', w: 40, align: 'center' },
    { label: 'Marks', w: 44, align: 'center' },
    { label: 'Status', w: 85, align: 'center' },
  ];
  const totalW = cols.reduce((s, c) => s + c.w, 0);
  const drawRow = (cells, isHdr, zebra) => {
    doc.font(isHdr ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
    const h = Math.max(
      ...cells.map((val, i) => {
        const cw = (cols[i].w / totalW) * contentW;
        return doc.heightOfString(clean(val), { width: cw - 6 });
      })
    ) + 9;
    ensure(h);
    const y = doc.y;
    doc.rect(left, y, contentW, h).fill(isHdr ? COLORS.head : zebra ? COLORS.zebra : '#ffffff');
    let x = left;
    cells.forEach((val, i) => {
      const cw = (cols[i].w / totalW) * contentW;
      doc.fillColor('#111827').font(isHdr ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5)
        .text(clean(val), x + 3, y + 4.5, { width: cw - 6, align: cols[i].align || 'left' });
      x += cw;
    });
    doc.rect(left, y, contentW, h).lineWidth(0.4).strokeColor(COLORS.line).stroke();
    doc.y = y + h;
  };

  drawRow(cols.map((c) => c.label), true, false);
  row.perQuestion.forEach((p, i) => {
    drawRow(
      [
        String(i + 1),
        p.title,
        TOPIC_LABELS[p.topic] || p.topic,
        p.bestLanguage ? (LANG_LABEL[p.bestLanguage] || p.bestLanguage) : '-',
        p.attempted ? `${p.passed}/${p.total}` : '-',
        `${p.marks}/${p.maxMarks}`,
        String(p.status || '').replace(/_/g, ' '),
      ],
      false,
      i % 2 === 1
    );
  });

  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text)
    .text(`Total Marks Obtained: ${row.totals.marks} / ${row.totals.maxMarks}   (${row.totals.pct}%)   |   Solved: ${row.totals.solved} / ${row.perQuestion.length}`, left, doc.y, { width: contentW, align: 'right' });

  doc.moveDown(1);
  ensure(50);
  doc.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.primary).text('Submitted Programs & Source Code', left, doc.y, { width: contentW });
  doc.moveTo(left, doc.y + 3).lineTo(left + contentW, doc.y + 3).lineWidth(1).strokeColor(COLORS.primary).stroke();
  doc.moveDown(0.7);

  row.perQuestion.forEach((p, i) => {
    const langText = p.bestLanguage ? (LANG_LABEL[p.bestLanguage] || p.bestLanguage) : 'No submission';
    const testsText = p.attempted ? `${p.passed}/${p.total} passed` : 'Not attempted';
    const metaText = `${langText}  |  ${testsText}  |  Marks: ${p.marks} / ${p.maxMarks}`;

    const codeStr = clean(p.bestCode || 'Not attempted');
    doc.font('Courier').fontSize(7.5);
    const codeLines = codeStr.split('\n');
    const maxBlockH = doc.page.height - 130;
    ensure(60);

    // Header strip
    const hy = doc.y;
    doc.rect(left, hy, contentW, 23).fill('#eff6ff');
    doc.rect(left, hy, contentW, 23).lineWidth(0.7).strokeColor('#93c5fd').stroke();
    doc.font('Helvetica-Bold').fontSize(9).fillColor(COLORS.primary)
      .text(clean(`Q${i + 1}. ${p.title}`), left + 7, hy + 6.5, { width: contentW - 220, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827')
      .text(clean(metaText), left + contentW - 216, hy + 7, { width: 208, align: 'right', lineBreak: false });
    doc.y = hy + 23;

    // Code block (split cleanly across pages if very long)
    const fullH = doc.font('Courier').fontSize(7.5).heightOfString(codeStr, { width: contentW - 14 }) + 12;
    if (fullH <= maxBlockH) {
      if (doc.y + fullH > bottom) {
        doc.addPage();
        doc.y = 45;
      }
      const cy = doc.y;
      doc.rect(left, cy, contentW, fullH).fill('#f8fafc');
      doc.rect(left, cy, contentW, fullH).lineWidth(0.5).strokeColor(COLORS.line).stroke();
      doc.font('Courier').fontSize(7.5).fillColor('#0f172a')
        .text(codeStr, left + 7, cy + 6, { width: contentW - 14 });
      doc.y = cy + fullH + 12;
    } else {
      // Chunk lines across pages
      const chunkSize = 42;
      for (let k = 0; k < codeLines.length; k += chunkSize) {
        const chunk = codeLines.slice(k, k + chunkSize).join('\n');
        const ch = doc.font('Courier').fontSize(7.5).heightOfString(chunk, { width: contentW - 14 }) + 10;
        if (doc.y + ch > bottom) doc.addPage();
        const cy = doc.y;
        doc.rect(left, cy, contentW, ch).fill('#f8fafc');
        doc.rect(left, cy, contentW, ch).lineWidth(0.5).strokeColor(COLORS.line).stroke();
        doc.font('Courier').fontSize(7.5).fillColor('#0f172a')
          .text(chunk, left + 7, cy + 5, { width: contentW - 14 });
        doc.y = cy + ch;
      }
      doc.y += 12;
    }
  });

  // Footer page numbers on pages 2+
  const range = doc.bufferedPageRange();
  for (let i = 1; i < range.count; i++) {
    doc.switchToPage(i);
    const m = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted)
      .text(clean(`${row.student.name} (${row.student.usn})  |  Learning Activity 1   |   Page ${i + 1} of ${range.count}`), left, doc.page.height - 26, { width: contentW, align: 'center', lineBreak: false });
    doc.page.margins.bottom = m;
  }

  doc.end();
}

// ---------------------------------------------------------------- consolidated report
function streamClassReport(res, cls) {
  const { exam, stats, topicAnalysis, questionStats, improvement, students } = cls;
  const r = new Report({ landscape: true, footer: `Consolidated Class Report  |  ${exam.title}`, title: 'Learning Activity 1 - Consolidated Report' });
  r.pipe(res, 'LearningActivity1_Consolidated_Report.pdf');
  r.titleBlock(['Consolidated Class Report', exam.title]);

  r.h2('A. Examination Details');
  const dates = students.filter((s) => s.session).map((s) => s.session.startedAt).sort((a, b) => new Date(a) - new Date(b));
  r.kv(
    [
      ['Examination title', exam.title],
      ['Date', dates.length ? fmtDate(dates[0]) : exam.startTime ? fmtDate(exam.startTime) : '-'],
      ['Registered students', stats.registered],
      ['Completed examinations', `${stats.completed} (${stats.terminated} terminated for violations)`],
      ['Started / not started', `${stats.started} / ${stats.notStarted}`],
      ['Duration / maximum marks', `${exam.durationMinutes} min / ${stats.maxMarks}`],
      ['Report generated on', fmtDateTime(new Date())],
      ['Violation threshold', exam.maxViolations],
    ],
    2
  );

  r.h2('B. Class Performance');
  r.para('Statistics are computed over students who started the examination.', { size: 8, color: COLORS.muted });
  r.kv(
    [
      ['Class average', `${stats.average} / ${stats.maxMarks} (${stats.averagePct}%)`],
      ['Highest score', stats.highest],
      ['Lowest score', stats.lowest],
      ['Median score', stats.median],
      ['Completion rate', `${stats.completionRate}% of registered students`],
      ['Pass mark', `${stats.passPercent}%`],
      ['Passed', `${stats.passed} (${stats.passRate}%)`],
      ['Failed', stats.failed],
    ],
    2
  );

  r.h2('C. Student-wise Performance');
  r.table(
    [
      { label: 'Student', w: 20 },
      { label: 'USN', w: 12 },
      { label: 'Marks', w: 7, align: 'center' },
      { label: 'Max', w: 6, align: 'center' },
      { label: '%', w: 6, align: 'center' },
      { label: 'Solved', w: 7, align: 'center' },
      { label: 'Failed', w: 7, align: 'center' },
      { label: 'TC passed', w: 8, align: 'center' },
      { label: 'TC failed', w: 8, align: 'center' },
      { label: 'Viol.', w: 6, align: 'center' },
      { label: 'Status', w: 16 },
    ],
    students.map((s) => [s.student.name, s.student.usn, s.totals.marks, s.totals.maxMarks, s.totals.pct, s.totals.solved, s.totals.failed, s.totals.testsPassed, s.totals.testsFailed, s.session ? s.session.violations : 0, s.completion]),
    { fontSize: 8 }
  );

  r.h2('D. Topic-wise Analysis');
  r.table(
    [
      { label: 'Topic', w: 20 },
      { label: 'Avg marks', w: 8, align: 'center' },
      { label: 'Avg %', w: 7, align: 'center' },
      { label: 'Performing well (>=65%)', w: 10, align: 'center' },
      { label: 'Need improvement', w: 10, align: 'center' },
      { label: 'Common errors', w: 24 },
      { label: 'Most difficult question', w: 21 },
    ],
    topicAnalysis.map((t) => [
      t.label,
      `${t.avgMarks}/${t.maxMarks}`,
      t.avgPct,
      t.performingWell,
      t.needImprovement,
      t.commonErrors.length ? t.commonErrors.map((e) => `${e.category} (${e.count})`).join('; ') : 'None recorded',
      t.hardestQuestion ? `${t.hardestQuestion.title} (avg ${t.hardestQuestion.avgPct}%)` : '-',
    ]),
    { fontSize: 8 }
  );

  r.h2('E. Student Improvement Analysis');
  r.h3('Questions with the highest failure rate');
  r.table(
    [
      { label: 'Question', w: 36 },
      { label: 'Topic', w: 26 },
      { label: 'Solved by', w: 10, align: 'center' },
      { label: 'Failure rate %', w: 12, align: 'center' },
      { label: 'Average score %', w: 12, align: 'center' },
    ],
    improvement.highestFailureQuestions.map((q) => [q.title, TOPIC_LABELS[q.topic], q.solved, q.failRate, q.avgPct]),
    { fontSize: 8 }
  );
  r.h3('Topics where the class performs poorly (average below 50%)');
  r.bullets(improvement.weakTopics.length ? improvement.weakTopics.map((t) => `${t.label} - class average ${t.avgPct}%`) : ['No topic had a class average below 50%.'], { size: 8.5 });
  r.h3('Common programming mistakes (count of questions affected, all students)');
  r.bullets(improvement.commonMistakes.length ? improvement.commonMistakes.map((m) => `${m.category}: ${m.count}`) : ['No mistakes recorded.'], { size: 8.5 });
  r.h3(`Students requiring additional support (below ${stats.passPercent}%)`);
  r.table(
    [
      { label: 'Student', w: 24 },
      { label: 'USN', w: 14 },
      { label: '%', w: 8, align: 'center' },
      { label: 'Weak topics (rated Weak)', w: 54 },
    ],
    improvement.needSupport.map((s) => [s.name, s.usn, s.pct, s.weakTopics.join('; ') || '-']),
    { fontSize: 8, empty: 'No student is below the pass mark.' }
  );
  r.h3('Students with strong performance (75% and above)');
  r.table(
    [
      { label: 'Student', w: 40 },
      { label: 'USN', w: 30 },
      { label: '%', w: 10, align: 'center' },
    ],
    improvement.strong.map((s) => [s.name, s.usn, s.pct]),
    { fontSize: 8, empty: 'No student scored 75% or above.' }
  );

  r.h2('Question-wise Statistics');
  r.table(
    [
      { label: 'Question', w: 34 },
      { label: 'Topic', w: 24 },
      { label: 'Attempted', w: 9, align: 'center' },
      { label: 'Solved', w: 8, align: 'center' },
      { label: 'Avg score %', w: 10, align: 'center' },
      { label: 'Failure rate %', w: 10, align: 'center' },
    ],
    questionStats.map((q) => [q.title, TOPIC_LABELS[q.topic], q.attempted, q.solved, q.avgPct, q.failRate]),
    { fontSize: 8 }
  );

  r.doc.addPage();
  r.doc.font('Helvetica-Bold').fontSize(14).fillColor(COLORS.primary).text('F. Individual Student Details', r.left, r.doc.y, { width: r.width });
  for (const row of students) {
    r.doc.addPage();
    r.doc.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.primary).text(`${row.student.name} (${row.student.usn})`, r.left, r.doc.y, { width: r.width });
    renderStudentSections(r, row, exam, { compact: true });
  }
  r.end();
}

module.exports = { streamStudentReport, streamClassReport };
