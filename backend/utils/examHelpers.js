const Exam = require('../models/Exam');

const DUPLICATE_MESSAGE = 'This exam entity is already present. Same date, session slot, department, course code and exam type cannot be duplicated.';

const EXAM_TYPES = ['Regular', 'Arrear', 'Supplementary', 'Re-Exam'];

function normalizeExamType(examType) {
  const value = String(examType || '').trim().toLowerCase();
  const match = EXAM_TYPES.find((type) => type.toLowerCase() === value);
  if (match) return match;
  if (value === 'reexam' || value === 're exam') return 'Re-Exam';
  return 'Regular';
}

function formatDateKey(date) {
  const d = new Date(date);
  return d.toISOString().slice(0, 10);
}

function getUtcDayBounds(dateInput) {
  const key = formatDateKey(dateInput);
  return {
    start: new Date(`${key}T00:00:00.000Z`),
    end: new Date(`${key}T23:59:59.999Z`),
  };
}

function normalizeDepartment(department) {
  return String(department || '').trim();
}

function parseExamDate(dateInput) {
  if (!dateInput) return null;
  const key = String(dateInput).split('T')[0];
  return new Date(`${key}T00:00:00.000Z`);
}

function buildExamKey(date, session, courseCode, department, examType) {
  return `${formatDateKey(date)}|${session}|${String(courseCode).trim().toUpperCase()}|${normalizeDepartment(department)}|${normalizeExamType(examType)}`;
}

function getTodayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getExamDisplayStatus(exam) {
  if (exam.status === 'cancelled') return 'cancelled';
  if (exam.rescheduleType === 'prepone' || exam.rescheduleType === 'postpone') return 'rescheduled';
  const examKey = formatDateKey(exam.date);
  const todayKey = getTodayKey();
  if (examKey < todayKey) return 'completed';
  return 'active';
}

async function findDuplicateExam({ date, session, courseCode, department, examType, excludeId }) {
  const { start, end } = getUtcDayBounds(date);
  const normalizedDepartment = normalizeDepartment(department);
  const query = {
    date: { $gte: start, $lte: end },
    session,
    courseCode: String(courseCode).trim().toUpperCase(),
    department: normalizedDepartment,
    status: { $ne: 'cancelled' },
  };
  const type = normalizeExamType(examType);
  // Older records have no examType; treat them as Regular
  query.$or = type === 'Regular'
    ? [{ examType: 'Regular' }, { examType: { $exists: false } }]
    : [{ examType: type }];
  if (excludeId) {
    query._id = { $ne: excludeId };
  }
  return Exam.findOne(query);
}

function findDuplicatesInBatch(exams) {
  const seen = new Set();
  const duplicates = [];

  for (const exam of exams) {
    const key = buildExamKey(
      exam.date,
      exam.session,
      exam.courseCode,
      exam.department,
      exam.examType
    );
    if (seen.has(key)) {
      duplicates.push(key);
    } else {
      seen.add(key);
    }
  }

  return duplicates;
}

function inferRescheduleType(oldDate, newDate) {
  const oldTime = new Date(oldDate).getTime();
  const newTime = new Date(newDate).getTime();
  if (newTime < oldTime) return 'prepone';
  if (newTime > oldTime) return 'postpone';
  return null;
}

function enrichExam(examDoc) {
  const exam = examDoc.toObject ? examDoc.toObject() : { ...examDoc };
  exam.department = normalizeDepartment(exam.department);
  exam.examType = exam.examType || 'Regular';
  exam.displayStatus = getExamDisplayStatus(exam);
  return exam;
}

module.exports = {
  DUPLICATE_MESSAGE,
  EXAM_TYPES,
  normalizeExamType,
  formatDateKey,
  getUtcDayBounds,
  normalizeDepartment,
  parseExamDate,
  buildExamKey,
  getTodayKey,
  getExamDisplayStatus,
  findDuplicateExam,
  findDuplicatesInBatch,
  inferRescheduleType,
  enrichExam,
};
