const PDFDocument = require('pdfkit');
const { TOPIC_LABELS } = require('../utils/constants');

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

function streamStudentReport(res, exam, row) {
  const r = new Report({ footer: `${row.student.name} (${row.student.usn})  |  Learning Activity 1`, title: `Learning Activity 1 - ${row.student.usn}` });
  r.pipe(res, `LearningActivity1_${row.student.usn}.pdf`);
  r.titleBlock([exam.title]);
  renderStudentSections(r, row, exam);
  r.para('Note: browser-based examination restrictions are deterrents; results above reflect automated evaluation of submitted code against test cases.', { size: 7.5, color: COLORS.muted });
  r.end();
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
