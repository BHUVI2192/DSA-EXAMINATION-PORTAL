const XLSX = require('xlsx');
const prisma = require('../config/prisma');
const { ApiError, asyncHandler } = require('../utils/errors');
const { buildExamDataset, computeClassReport, resultRows } = require('../services/reportData');
const { streamStudentReport, streamClassReport } = require('../services/pdf');
const { audit } = require('../services/audit');

// Students may only read their own report, and only after results are released. Admins can read any.
async function loadStudentRow(req) {
  const { studentId } = req.params;
  const examId = String(req.query.examId || '');
  if (!examId) throw new ApiError(400, 'EXAM_ID_REQUIRED', 'examId query parameter is required');
  if (req.user.role === 'student' && req.user.id !== studentId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only access your own report');
  }
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) throw new ApiError(404, 'EXAM_NOT_FOUND', 'Examination not found');
  if (req.user.role === 'student' && !exam.resultsReleased) {
    throw new ApiError(403, 'RESULTS_NOT_RELEASED', 'Results have not been released yet');
  }
  const ds = await buildExamDataset(examId, { studentId });
  const row = ds.students[0];
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'This student is not part of the examination');
  if (req.user.role === 'student' && !row.session) throw new ApiError(404, 'NO_REPORT', 'No report is available because the examination was not attempted');
  if (req.user.role === 'student' && !['SUBMITTED', 'EXPIRED'].includes(row.session.status)) {
    throw new ApiError(403, 'NOT_SUBMITTED', 'Reports are only available to students who completed and submitted the examination.');
  }
  return { exam: ds.exam, row };
}

exports.studentJson = asyncHandler(async (req, res) => {
  const { exam, row } = await loadStudentRow(req);
  res.json({ exam: { id: exam.id, title: exam.title }, report: row });
});

exports.studentPdf = asyncHandler(async (req, res) => {
  const { exam, row } = await loadStudentRow(req);
  await audit(req, 'REPORT_DOWNLOADED', 'Student', row.student.id, { examId: exam.id });
  streamStudentReport(res, exam, row);
});

exports.examJson = asyncHandler(async (req, res) => {
  const ds = await buildExamDataset(req.params.examId);
  const cls = computeClassReport(ds);
  res.json({ exam: { id: cls.exam.id, title: cls.exam.title }, stats: cls.stats, topicAnalysis: cls.topicAnalysis, questionStats: cls.questionStats, improvement: cls.improvement });
});

exports.examPdf = asyncHandler(async (req, res) => {
  const ds = await buildExamDataset(req.params.examId);
  await audit(req, 'CLASS_REPORT_DOWNLOADED', 'Exam', req.params.examId);
  streamClassReport(res, computeClassReport(ds));
});

exports.examCsv = asyncHandler(async (req, res) => {
  const ds = await buildExamDataset(req.params.examId);
  const rows = resultRows(ds);
  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
  const ws = XLSX.utils.json_to_sheet(rows);
  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Results');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="LearningActivity1_Results.xlsx"');
    return res.send(buf);
  }
  const csv = XLSX.utils.sheet_to_csv(ws);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="LearningActivity1_Results.csv"');
  res.send('﻿' + csv);
});
