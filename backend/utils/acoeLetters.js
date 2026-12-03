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

const pad = (value, width) => String(value ?? '').slice(0, width).padEnd(width);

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
      scripts: scripts ? (type === 'Arrear' ? scripts.Arrear : scripts.Regular) : null,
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
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.session.localeCompare(b.session) || String(a.room).localeCompare(String(b.room), undefined, { numeric: true }));
}

function buildLetterText({ type, rows, fromDate, toDate, refNo, department = 'Computer Science and Engineering', signer }) {
  const period = fromDate || toDate ? ` (${fmtDate(fromDate)}${toDate ? ` to ${fmtDate(toDate)}` : ''})` : '';
  const sign = `\n\nYours faithfully,\n\n\n${signer?.name || ''}\n${signer?.designation || 'Coordinator'}, PG Examinations\nDepartment of ${department}`;

  if (type === 'evaluation') {
    const lines = rows.flatMap((r) => {
      const evaluators = r.evaluators.length ? r.evaluators : [{ facultyName: 'TO BE ASSIGNED', facultyId: '-' }];
      return evaluators.map((e, i) => (i === 0
        ? `${pad(fmtDate(r.date), 12)} ${pad(r.session, 3)} ${pad(r.courseCode, 9)} ${pad(r.courseName, 32)} ${pad(r.examType, 8)} ${pad(r.scripts ?? '-', 6)} ${e.facultyName} (${e.facultyId})`
        : `${pad('', 12)} ${pad('', 3)} ${pad('', 9)} ${pad('', 32)} ${pad('', 8)} ${pad('', 6)} ${e.facultyName} (${e.facultyId})`));
    });
    return `${HEADER(department)}\nRef: ${refNo}\nDate: ${fmtDate(new Date())}\n\nRespected Sir/Madam,\n\nSub: PG examinations${period} – Nomination of evaluators – reg.\n\nThe following faculty members are nominated to evaluate the answer scripts of the PG examinations listed below. Kindly arrange to issue the evaluation orders.\n\n${pad('Date', 12)} ${pad('S', 3)} ${pad('Code', 9)} ${pad('Course', 32)} ${pad('Type', 8)} ${pad('Scripts', 6)} Evaluator(s)\n${'-'.repeat(110)}\n${lines.join('\n') || '(no exams in the selected period)'}${sign}`;
  }

  const lines = rows.map((r) => `${pad(fmtDate(r.date), 12)} ${pad(r.session, 3)} ${pad(r.room, 8)} ${pad(r.candidates ?? '-', 6)} ${pad(r.facultyName, 30)} ${r.facultyId}`);
  return `${HEADER(department)}\nRef: ${refNo}\nDate: ${fmtDate(new Date())}\n\nRespected Sir/Madam,\n\nSub: PG examinations${period} – Invigilation duty allotment – reg.\n\nThe invigilators allotted for the PG examinations are listed below for your kind information and necessary action.\n\n${pad('Date', 12)} ${pad('S', 3)} ${pad('Room', 8)} ${pad('Cands', 6)} ${pad('Invigilator', 30)} Faculty ID\n${'-'.repeat(90)}\n${lines.join('\n') || '(no invigilation duties in the selected period)'}${sign}`;
}

const makeRefNo = (type, count, now = new Date()) =>
  `DCSE/PGEXAM/${type === 'evaluation' ? 'EVAL' : 'INV'}/${now.getUTCFullYear()}/${String(count + 1).padStart(3, '0')}`;

module.exports = { buildEvaluationRows, buildInvigilationRows, buildLetterText, makeRefNo, fmtDate };
