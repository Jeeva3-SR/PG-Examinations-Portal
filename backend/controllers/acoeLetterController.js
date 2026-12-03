/**
 * Item 15 — separate evaluation and invigilation letters to the ACoE.
 */
const AcoeLetter = require('../models/AcoeLetter');
const Exam = require('../models/Exam');
const QPOrder = require('../models/QPOrder');
const SubjectAssignment = require('../models/SubjectAssignment');
const StudentInput = require('../models/StudentInput');
const Duty = require('../models/Duty');
const SeatingArrangement = require('../models/SeatingArrangement');
const { describeActor } = require('../middleware/roles');
const sendEmail = require('../utils/email');
const { buildEvaluationRows, buildInvigilationRows, buildLetterText, makeRefNo } = require('../utils/acoeLetters');
const { normalizeExamType } = require('../utils/examHelpers');

const TYPES = ['evaluation', 'invigilation'];

function dateRange(from, to) {
  const range = {};
  if (from) range.$gte = new Date(`${String(from).slice(0, 10)}T00:00:00.000Z`);
  if (to) range.$lte = new Date(`${String(to).slice(0, 10)}T23:59:59.999Z`);
  return Object.keys(range).length ? range : null;
}

async function buildLetter({ type, from, to, examType }, req) {
  const range = dateRange(from, to);
  let rows;
  if (type === 'evaluation') {
    const examQuery = { status: { $ne: 'cancelled' } };
    if (range) examQuery.date = range;
    if (examType && examType !== 'All') {
      const t = normalizeExamType(examType);
      examQuery.$or = t === 'Regular' ? [{ examType: 'Regular' }, { examType: { $exists: false } }] : [{ examType: t }];
    }
    const exams = await Exam.find(examQuery).sort({ date: 1, session: 1 }).lean();
    const codes = [...new Set(exams.map((e) => e.courseCode))];
    const [qpOrders, subjectAssignments, studentInputs] = await Promise.all([
      QPOrder.find({ courseCode: { $in: codes } }).lean(),
      SubjectAssignment.find({ courseCode: { $in: codes } }).lean(),
      StudentInput.find({ courseCode: { $in: codes } }).lean(),
    ]);
    rows = buildEvaluationRows({ exams, qpOrders, subjectAssignments, studentInputs });
  } else {
    const dutyQuery = {};
    if (from || to) {
      dutyQuery.date = {};
      if (from) dutyQuery.date.$gte = String(from).slice(0, 10);
      if (to) dutyQuery.date.$lte = String(to).slice(0, 10);
    }
    const seatQuery = range ? { date: range } : {};
    const [duties, seatings] = await Promise.all([
      Duty.find(dutyQuery).lean(),
      SeatingArrangement.find(seatQuery, 'date session roomNumber courseCode students.regNo').lean(),
    ]);
    rows = buildInvigilationRows({ duties, seatings });
  }

  const count = await AcoeLetter.countDocuments({ type });
  const refNo = makeRefNo(type, count);
  const signer = describeActor(req);
  const letterText = buildLetterText({ type, rows, fromDate: from, toDate: to, refNo, signer });
  const subject = type === 'evaluation'
    ? 'PG examinations – Nomination of evaluators'
    : 'PG examinations – Invigilation duty allotment';
  return { type, refNo, subject, rows, letterText, signer };
}

// GET /api/acoe-letters/preview?type=evaluation|invigilation&from&to&examType
exports.preview = async (req, res) => {
  const { type } = req.query;
  if (!TYPES.includes(type)) return res.status(400).json({ error: "type must be 'evaluation' or 'invigilation'" });
  try {
    res.json(await buildLetter(req.query, req));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// POST /api/acoe-letters  { type, from, to, examType, letterText?, email? } — save (and optionally email) the letter
exports.create = async (req, res) => {
  const { type, from, to, examType, letterText: editedText, email } = req.body;
  if (!TYPES.includes(type)) return res.status(400).json({ error: "type must be 'evaluation' or 'invigilation'" });
  try {
    const built = await buildLetter({ type, from, to, examType }, req);
    const letterText = String(editedText || '').trim() || built.letterText;
    const recipient = email || process.env.ACOE_EMAIL || '';
    const letter = await AcoeLetter.create({
      type,
      refNo: built.refNo,
      subject: built.subject,
      fromDate: from || undefined,
      toDate: to || undefined,
      examType: examType || 'All',
      rows: built.rows,
      letterText,
      generatedBy: built.signer,
      emailedTo: recipient,
      status: recipient ? 'sent' : 'generated',
    });
    if (recipient) {
      await sendEmail({ email: recipient, subject: `${built.subject} (${built.refNo})`, message: letterText });
    }
    res.status(201).json(letter);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// GET /api/acoe-letters?type=
exports.list = async (req, res) => {
  try {
    const query = TYPES.includes(req.query.type) ? { type: req.query.type } : {};
    res.json(await AcoeLetter.find(query).sort({ createdAt: -1 }).limit(100).lean());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// GET /api/acoe-letters/:id
exports.getOne = async (req, res) => {
  try {
    const letter = await AcoeLetter.findById(req.params.id).lean();
    if (!letter) return res.status(404).json({ error: 'Letter not found' });
    res.json(letter);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
