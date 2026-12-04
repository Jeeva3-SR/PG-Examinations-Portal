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
const { sessionRank } = require('../utils/acoeLetters');

const isValidDay = (value) => !value || /^\d{4}-\d{2}-\d{2}/.test(String(value)) && !Number.isNaN(new Date(String(value).slice(0, 10)).getTime());

const TYPES = ['evaluation', 'invigilation'];
const DEPARTMENT = process.env.DEPARTMENT_NAME || 'Computer Science and Engineering';

// QP orders store the exam month as e.g. "DECEMBER 2026"
const monthKey = (d) => {
  const date = new Date(d);
  return `${date.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }).toUpperCase()} ${date.getUTCFullYear()}`;
};
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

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
    const exams = (await Exam.find(examQuery).sort({ date: 1 }).lean())
      .sort((a, b) => new Date(a.date) - new Date(b.date) || sessionRank(a.session) - sessionRank(b.session) || String(a.courseCode).localeCompare(String(b.courseCode)));
    const codes = [...new Set(exams.map((e) => e.courseCode))];
    const [allOrders, subjectAssignments, allInputs] = await Promise.all([
      QPOrder.find({ courseCode: { $in: codes } }).lean(),
      SubjectAssignment.find({ courseCode: { $in: codes } }).lean(),
      StudentInput.find({ courseCode: { $in: codes } }).lean(),
    ]);
    // Only this exam period's QP setters and student counts (older sessions reuse course codes)
    const months = new Set(exams.map((e) => monthKey(e.date)));
    const qpOrders = allOrders.filter((o) => !o.examMonth || months.has(String(o.examMonth).trim().toUpperCase()));
    const examDays = new Set(exams.map((e) => dayKey(e.date)));
    const studentInputs = allInputs.filter((s) => !s.date || examDays.has(dayKey(s.date)));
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

  const now = new Date();
  const count = await AcoeLetter.countDocuments({ type, refNo: { $regex: `/${now.getUTCFullYear()}/` } });
  const refNo = makeRefNo(type, count, now);
  const signer = describeActor(req);
  const letterText = buildLetterText({ type, rows, fromDate: from, toDate: to, refNo, signer, department: DEPARTMENT });
  const subject = type === 'evaluation'
    ? 'PG examinations – Nomination of evaluators'
    : 'PG examinations – Invigilation duty allotment';
  return { type, refNo, subject, rows, letterText, signer };
}

// GET /api/acoe-letters/preview?type=evaluation|invigilation&from&to&examType
exports.preview = async (req, res) => {
  const { type, from, to } = req.query;
  if (!TYPES.includes(type)) return res.status(400).json({ error: "type must be 'evaluation' or 'invigilation'" });
  if (!isValidDay(from) || !isValidDay(to)) return res.status(400).json({ error: 'from / to must be dates (YYYY-MM-DD)' });
  try {
    res.json(await buildLetter(req.query, req));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// POST /api/acoe-letters  { type, from, to, examType, letterText?, email? } — save (and optionally email) the letter
exports.create = async (req, res) => {
  const { type, from, to, letterText: editedText, email } = req.body;
  const examType = type === 'evaluation' ? req.body.examType : undefined;
  if (!TYPES.includes(type)) return res.status(400).json({ error: "type must be 'evaluation' or 'invigilation'" });
  if (!isValidDay(from) || !isValidDay(to)) return res.status(400).json({ error: 'from / to must be dates (YYYY-MM-DD)' });
  try {
    const built = await buildLetter({ type, from, to, examType }, req);
    // Keep the saved text's reference number in step with the record
    const letterText = (String(editedText || '').trim() || built.letterText)
      .replace(/^Ref: .*$/m, `Ref: ${built.refNo}`);
    const recipient = email || process.env.ACOE_EMAIL || '';
    // Two letters saved at the same moment can compute the same next number:
    // retry with a fresh number on a duplicate-key error.
    let letter;
    let refNo = built.refNo;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        letter = await AcoeLetter.create({
          type,
          refNo,
          subject: built.subject,
          fromDate: from || undefined,
          toDate: to || undefined,
          examType: examType || 'All',
          rows: built.rows,
          letterText: letterText.replace(/^Ref: .*$/m, `Ref: ${refNo}`),
          generatedBy: built.signer,
          emailedTo: '',
          status: 'generated',
        });
        break;
      } catch (err) {
        if (err.code !== 11000 || attempt === 4) throw err;
        const year = new Date().getUTCFullYear();
        const count = await AcoeLetter.countDocuments({ type, refNo: { $regex: `/${year}/` } });
        refNo = makeRefNo(type, count + attempt + 1);
      }
    }
    let emailError = null;
    if (recipient) {
      // Mark as sent only after the email actually went out
      try {
        await sendEmail({ email: recipient, subject: `${built.subject} (${letter.refNo})`, message: letter.letterText });
        letter.emailedTo = recipient;
        letter.status = 'sent';
        await AcoeLetter.updateOne({ _id: letter._id }, { $set: { emailedTo: recipient, status: 'sent' } });
      } catch (err) {
        emailError = `Letter saved, but the email could not be sent: ${err.message}`;
      }
    }
    res.status(201).json({ ...(letter.toObject ? letter.toObject() : letter), emailError });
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
