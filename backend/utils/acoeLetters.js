/**
 * Pure builders for the ACoE letters (item 15). Kept free of database access
 * so the text and tables can be unit tested.
 */
const fmtDate = (d) => {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// Letter date: the server's local day (the portal runs in India), not UTC
const fmtToday = () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: process.env.TZ || 'Asia/Kolkata' });

const HEADER = (dept) => `From\nThe Coordinator, PG Examinations\nDepartment of ${dept}\nAnna University, Chennai 600025\n\nTo\nThe Additional Controller of Examinations (ACoE)\nAnna University, Chennai 600025\n`;

function buildEvaluationRows({ exams = [], qpOrders = [], subjectAssignments = [], studentInputs = [] }) {
  const evaluatorsByCourse = new Map();
  const add = (code, type, faculty) => {
    const key = `${String(code).toUpperCase()}|${type}`;
    if (!evaluatorsByCourse.has(key)) evaluatorsByCourse.set(key, new Map());
    evaluatorsByCourse.get(key).set(faculty.facultyId, faculty.facultyName);
  };
  // QP setters whose order was accepted are the primary evaluators
  qpOrders.filter((o) => o.status !== 'Rejected').forEach((o) => {
    const type = o.type === 'arrear' ? 'Arrear' : o.type === 'supplementary' ? 'Supplementary' : 'Regular';
    add(o.courseCode, type, o);
  });
  const scriptsBy = new Map();
  studentInputs.forEach((s) => {
    const key = String(s.courseCode).toUpperCase();
    const prev = scriptsBy.get(key) || { Regular: 0, Arrear: 0 };
    prev.Regular += Number(s.totalRegular) || 0;
    prev.Arrear += Number(s.totalArrear) || 0;
    scriptsBy.set(key, prev);
  });

  return exams.map((exam) => {
    const type = exam.examType || 'Regular';
    const code = String(exam.courseCode).toUpperCase();
    let evaluators = evaluatorsByCourse.get(`${code}|${type}`);
    if ((!evaluators || !evaluators.size) && type !== 'Regular') {
      // Arrear / supplementary papers use the same question paper: fall back to the regular setter
      evaluators = evaluatorsByCourse.get(`${code}|Regular`);
    }
    if (!evaluators || !evaluators.size) {
      // Fall back to the course teacher(s) from subject assignments
      evaluators = new Map(subjectAssignments.filter((a) => String(a.courseCode).toUpperCase() === code).map((a) => [a.facultyId, a.facultyName]));
    }
    const scripts = scriptsBy.get(code);
    return {
      date: exam.date,
      session: exam.session,
      courseCode: code,
      courseName: exam.courseName,
      examType: type,
      scripts: scripts ? (type === 'Regular' ? scripts.Regular : scripts.Arrear) : null,
      evaluators: [...evaluators].map(([facultyId, facultyName]) => ({ facultyId, facultyName })),
    };
  });
}

function buildInvigilationRows({ duties = [], seatings = [] }) {
  const studentsBySlotRoom = new Map();
  seatings.forEach((s) => {
    const key = `${new Date(s.date).toISOString().slice(0, 10)}|${s.session}|${s.roomNumber}`;
    const prev = studentsBySlotRoom.get(key) || { count: 0, courses: new Set() };
    prev.count += s.students?.length || 0;
    prev.courses.add(s.courseCode);
    studentsBySlotRoom.set(key, prev);
  });
  return duties
    .map((d) => {
      const key = `${String(d.date).slice(0, 10)}|${d.session}|${d.room}`;
      const info = studentsBySlotRoom.get(key);
      return {
        date: d.date,
        session: d.session,
        room: d.room,
        facultyId: d.facultyId,
        facultyName: d.facultyName,
        candidates: info ? info.count : null,
        courses: info ? [...info.courses].join(', ') : '',
      };
    })
    .sort((a, b) => String(a.date).slice(0, 10).localeCompare(String(b.date).slice(0, 10))
      || sessionRank(a.session) - sessionRank(b.session)
      || String(a.room ?? '').localeCompare(String(b.room ?? ''), undefined, { numeric: true }));
}

const SESSION_ORDER = { FN: 0, AN: 1 };
const sessionRank = (session) => (session in SESSION_ORDER ? SESSION_ORDER[session] : 2);

/** Formats a text table whose columns are as wide as their longest value (nothing is cut off). */
function textTable(headers, rows) {
  const widths = headers.map((h, i) => Math.max(String(h).length, ...rows.map((r) => String(r[i] ?? '').length)));
  const fmt = (cells) => cells.map((c, i) => (i === cells.length - 1 ? String(c ?? '') : String(c ?? '').padEnd(widths[i]))).join('  ');
  const rule = '-'.repeat(widths.reduce((a, b) => a + b, 0) + 2 * (widths.length - 1));
  return [fmt(headers), rule, ...rows.map(fmt)].join('\n');
}

function describePeriod(fromDate, toDate) {
  if (fromDate && toDate) return ` (${fmtDate(fromDate)} to ${fmtDate(toDate)})`;
  if (fromDate) return ` (from ${fmtDate(fromDate)})`;
  if (toDate) return ` (up to ${fmtDate(toDate)})`;
  return '';
}

function buildLetterText({ type, rows, fromDate, toDate, refNo, department = 'Computer Science and Engineering', signer }) {
  const period = describePeriod(fromDate, toDate);
  const sign = `\n\nYours faithfully,\n\n\n${signer?.name || ''}\n${signer?.designation || 'Coordinator'}, PG Examinations\nDepartment of ${department}`;

  if (type === 'evaluation') {
    const tableRows = rows.flatMap((r) => {
      const evaluators = r.evaluators.length ? r.evaluators : [{ facultyName: 'TO BE ASSIGNED', facultyId: '-' }];
      return evaluators.map((e, i) => (i === 0
        ? [fmtDate(r.date), r.session, r.courseCode, r.courseName, r.examType, r.scripts ?? '-', `${e.facultyName} (${e.facultyId})`]
        : ['', '', '', '', '', '', `${e.facultyName} (${e.facultyId})`]));
    });
    const table = tableRows.length
      ? textTable(['Date', 'Session', 'Code', 'Course', 'Type', 'Scripts', 'Evaluator(s)'], tableRows)
      : '(no exams in the selected period)';
    return `${HEADER(department)}\nRef: ${refNo}\nDate: ${fmtToday()}\n\nRespected Sir/Madam,\n\nSub: PG examinations${period} – Nomination of evaluators – reg.\n\nThe following faculty members are nominated to evaluate the answer scripts of the PG examinations listed below. Kindly arrange to issue the evaluation orders.\n\n${table}${sign}`;
  }

  const tableRows = rows.map((r) => [fmtDate(r.date), r.session || '-', r.room, r.candidates ?? '-', r.facultyName, r.facultyId]);
  const table = tableRows.length
    ? textTable(['Date', 'Session', 'Room', 'Candidates', 'Invigilator', 'Faculty ID'], tableRows)
    : '(no invigilation duties in the selected period)';
  return `${HEADER(department)}\nRef: ${refNo}\nDate: ${fmtToday()}\n\nRespected Sir/Madam,\n\nSub: PG examinations${period} – Invigilation duty allotment – reg.\n\nThe invigilators allotted for the PG examinations are listed below for your kind information and necessary action.\n\n${table}${sign}`;
}

// count = letters of this type already issued in the same calendar year
const makeRefNo = (type, count, now = new Date()) =>
  `DCSE/PGEXAM/${type === 'evaluation' ? 'EVAL' : 'INV'}/${now.getUTCFullYear()}/${String(count + 1).padStart(3, '0')}`;

module.exports = { buildEvaluationRows, buildInvigilationRows, buildLetterText, makeRefNo, fmtDate, sessionRank, textTable };
