process.env.JWT_SECRET = 'qa-secret';
delete process.env.EMAIL_USER; delete process.env.EMAIL_PASS; delete process.env.ACOE_EMAIL;
const B = require('path').join(__dirname, '..', '..');
const test = require('node:test');
const assert = require('node:assert');
const jwt = require(B + '/node_modules/jsonwebtoken');
const L = require(B + '/utils/acoeLetters');
const M = (n) => require(B + '/models/' + n);
const User = M('User'), Faculty = M('Faculty'), AcoeLetter = M('AcoeLetter'), Exam = M('Exam'), QPOrder = M('QPOrder'),
  SubjectAssignment = M('SubjectAssignment'), StudentInput = M('StudentInput'), Duty = M('Duty'), SeatingArrangement = M('SeatingArrangement');

const chain = (val) => { const c = { lean: () => c, sort: () => c, limit: () => c, select: () => c, then: (r, j) => Promise.resolve(val).then(r, j) }; return c; };
const calls = {};
const rec = (name, val) => (...args) => { (calls[name] ||= []).push(args); return chain(typeof val === 'function' ? val(...args) : val); };

const DB = { exams: [], qp: [], sa: [], si: [], duties: [], seat: [], letters: [] };
Exam.find = rec('Exam.find', () => DB.exams);
QPOrder.find = rec('QPOrder.find', () => DB.qp);
SubjectAssignment.find = rec('SA.find', () => DB.sa);
StudentInput.find = rec('SI.find', () => DB.si);
Duty.find = rec('Duty.find', () => DB.duties);
SeatingArrangement.find = rec('Seat.find', () => DB.seat);
AcoeLetter.countDocuments = async (q) => DB.letters.filter((l) => l.type === q.type).length;
AcoeLetter.create = async (doc) => { const d = { _id: 'id' + DB.letters.length, ...doc }; DB.letters.push(d); (calls.create ||= []).push(doc); return d; };
AcoeLetter.updateOne = async (q, u) => { const d = DB.letters.find((l) => l._id === q._id); if (d) Object.assign(d, u.$set); return { modifiedCount: d ? 1 : 0 }; };
AcoeLetter.find = rec('AL.find', (q) => DB.letters.filter((l) => !q.type || l.type === q.type));
AcoeLetter.findById = rec('AL.findById', (id) => DB.letters.find((l) => l._id === id) || null);

const users = {
  u_fac: { _id: 'u_fac', userId: 'F001', name: 'Plain Fac', email: 'f@x', role: 'faculty' },
  u_coord: { _id: 'u_coord', userId: 'C001', name: 'Dr. Coord', email: 'c@x', role: 'faculty' },
  u_asst: { _id: 'u_asst', userId: 'A001', name: 'Dr. Asst', email: 'a@x', role: 'faculty' },
  u_hod: { _id: 'u_hod', userId: 'H001', name: 'Dr. HoD', email: 'h@x', role: 'faculty' },
  u_admin: { _id: 'u_admin', userId: 'AD1', name: 'Admin', email: 'ad@x', role: 'admin' },
};
const facs = {
  F001: { facultyId: 'F001', name: 'Plain Fac', roles: ['faculty'] },
  C001: { facultyId: 'C001', name: 'Dr. Coord Faculty', roles: ['faculty', 'coordinator'], coordinatorRank: 'chief' },
  A001: { facultyId: 'A001', name: 'Dr. Asst Faculty', roles: ['faculty', 'coordinator'], coordinatorRank: 'assistant' },
  H001: { facultyId: 'H001', name: 'Dr. HoD', roles: ['faculty', 'hod'] },
};
User.findOne = async (q) => users[q._id] || null;
User.findById = async (id) => users[id] || null;
Faculty.findOne = async (q) => facs[(q.$or ? q.$or[0] : q).facultyId] || null;

const tok = (id) => 'Bearer ' + jwt.sign({ userId: id }, 'qa-secret');
let base, server;
const consoleLogs = [];
const origLog = console.log;
test.before(async () => {
  console.log = (...a) => { consoleLogs.push(a.join(' ')); };
  const app = require(B + '/server.js');
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/acoe-letters`;
});
test.after(() => { server.close(); console.log = origLog; });
const req = async (method, path, who, body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(who ? { authorization: tok(who) } : {}) }, body: body && JSON.stringify(body) });
  let j; const t = await r.text(); try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
};
const reset = () => { for (const k of Object.keys(calls)) delete calls[k]; DB.exams = []; DB.qp = []; DB.sa = []; DB.si = []; DB.duties = []; DB.seat = []; };

// ---------- pure functions
test('eval rows: QP evaluators, rejected excluded, fallback, TO BE ASSIGNED, arrear vs regular scripts', () => {
  const exams = [
    { date: new Date('2026-12-01T00:00:00Z'), session: 'FN', courseCode: 'cs5001', courseName: 'Algo', examType: 'Regular' },
    { date: new Date('2026-12-01T00:00:00Z'), session: 'AN', courseCode: 'CS5001', courseName: 'Algo', examType: 'Arrear' },
    { date: new Date('2026-12-02T00:00:00Z'), session: 'FN', courseCode: 'CS5002', courseName: 'DB' },
    { date: new Date('2026-12-03T00:00:00Z'), session: 'FN', courseCode: 'CS5003', courseName: 'Nothing' },
  ];
  const qpOrders = [
    { courseCode: 'CS5001', type: 'regular', facultyId: 'Q1', facultyName: 'Setter One', status: 'Approved' },
    { courseCode: 'CS5001', type: 'regular', facultyId: 'Q2', facultyName: 'Rejecter', status: 'Rejected' },
    { courseCode: 'CS5001', type: 'arrear', facultyId: 'Q3', facultyName: 'Arrear Setter', status: 'Waiting for Response' },
    { courseCode: 'CS5002', type: 'regular', facultyId: 'Q4', facultyName: 'Rejected DB', status: 'Rejected' },
  ];
  const subjectAssignments = [{ courseCode: 'cs5002', facultyId: 'T1', facultyName: 'Teacher DB' }];
  const studentInputs = [{ courseCode: 'CS5001', totalRegular: 40, totalArrear: 5 }, { courseCode: 'CS5001', totalRegular: 2, totalArrear: 1 }];
  const rows = L.buildEvaluationRows({ exams, qpOrders, subjectAssignments, studentInputs });
  assert.deepStrictEqual(rows[0].evaluators.map((e) => e.facultyId), ['Q1']);
  assert.strictEqual(rows[0].scripts, 42);
  assert.deepStrictEqual(rows[1].evaluators.map((e) => e.facultyId), ['Q3']);
  assert.strictEqual(rows[1].scripts, 6);
  assert.deepStrictEqual(rows[2].evaluators.map((e) => e.facultyId), ['T1']);
  assert.strictEqual(rows[2].examType, 'Regular');
  assert.strictEqual(rows[2].scripts, null);
  assert.deepStrictEqual(rows[3].evaluators, []);
  const text = L.buildLetterText({ type: 'evaluation', rows, fromDate: '2026-12-01', toDate: '2026-12-03', refNo: 'R1', signer: { name: 'Dr. X', designation: 'Coordinator' } });
  assert.match(text, /TO BE ASSIGNED \(-\)/);
  assert.match(text, /Additional Controller of Examinations \(ACoE\)/);
  assert.match(text, /Dr\. X\nCoordinator, PG Examinations/);
  assert.match(text, /\(01 Dec 2026 to 03 Dec 2026\)/);
  origLog('--- sample evaluation letter ---\n' + text);
});

test('eval rows: multiple evaluators listed on continuation lines', () => {
  const rows = L.buildEvaluationRows({ exams: [{ date: '2026-12-01', session: 'FN', courseCode: 'X1', courseName: 'C' }], subjectAssignments: [{ courseCode: 'X1', facultyId: 'A', facultyName: 'Aa' }, { courseCode: 'X1', facultyId: 'B', facultyName: 'Bb' }] });
  assert.strictEqual(rows[0].evaluators.length, 2);
  const t = L.buildLetterText({ type: 'evaluation', rows, refNo: 'R', signer: {} });
  assert.match(t, /Aa \(A\)\n\s+Bb \(B\)/);
});

test('OBS: evaluator from QP order of a different exam type is NOT used (Arrear exam with only regular QP order)', () => {
  const rows = L.buildEvaluationRows({ exams: [{ courseCode: 'X1', examType: 'Arrear' }], qpOrders: [{ courseCode: 'X1', type: 'regular', facultyId: 'Q', facultyName: 'Q', status: 'Approved' }], subjectAssignments: [] });
  origLog('OBS arrear exam with only regular QP order ->', JSON.stringify(rows[0].evaluators));
});

test('OBS: Supplementary/Re-Exam script counts', () => {
  const rows = L.buildEvaluationRows({ exams: [{ courseCode: 'X1', examType: 'Supplementary' }, { courseCode: 'X1', examType: 'Re-Exam' }], studentInputs: [{ courseCode: 'X1', totalRegular: 30, totalArrear: 4 }] });
  origLog('OBS Supplementary scripts =', rows[0].scripts, ' Re-Exam scripts =', rows[1].scripts);
});

test('invigilation rows: candidate counts by date/session/room, sorting', () => {
  const duties = [
    { date: '2026-12-01', session: 'FN', room: '10', facultyId: 'F2', facultyName: 'B' },
    { date: '2026-12-01', session: 'AN', room: '2', facultyId: 'F1', facultyName: 'A' },
    { date: '2026-12-01', session: 'FN', room: '2', facultyId: 'F3', facultyName: 'C' },
    { date: '2026-12-02', session: 'FN', room: '99', facultyId: 'F4', facultyName: 'D' },
  ];
  const seatings = [
    { date: new Date('2026-12-01T00:00:00Z'), session: 'FN', roomNumber: '2', courseCode: 'CS1', students: [{}, {}, {}] },
    { date: new Date('2026-12-01T00:00:00Z'), session: 'FN', roomNumber: '2', courseCode: 'CS2', students: [{}] },
    { date: new Date('2026-12-01T00:00:00Z'), session: 'AN', roomNumber: '2', courseCode: 'CS3', students: [{}, {}] },
  ];
  const rows = L.buildInvigilationRows({ duties, seatings });
  origLog('invig order:', rows.map((r) => `${r.date} ${r.session} ${r.room} c=${r.candidates}`).join(' | '));
  const fn2 = rows.find((r) => r.session === 'FN' && r.room === '2');
  assert.strictEqual(fn2.candidates, 4);
  assert.strictEqual(fn2.courses, 'CS1, CS2');
  assert.strictEqual(rows.find((r) => r.room === '99').candidates, null);
  // FN should precede AN on the same day
  const day1 = rows.filter((r) => r.date === '2026-12-01').map((r) => r.session);
  assert.deepStrictEqual(day1, ['FN', 'FN', 'AN'], 'FN (forenoon) must come before AN on same date; got ' + day1);
});

test('invigilation letter: empty range text and missing session does not crash', () => {
  const t = L.buildLetterText({ type: 'invigilation', rows: [], refNo: 'R', signer: { name: 'N', designation: 'Coordinator' } });
  assert.match(t, /\(no invigilation duties in the selected period\)/);
  const t2 = L.buildLetterText({ type: 'evaluation', rows: [], refNo: 'R', signer: {} });
  assert.match(t2, /\(no exams in the selected period\)/);
  assert.doesNotThrow(() => L.buildInvigilationRows({ duties: [{ date: '2026-12-01', room: '1' }, { date: '2026-12-01', room: '2' }], seatings: [] }));
});

test('period text: from only / to only', () => {
  const a = L.buildLetterText({ type: 'evaluation', rows: [], fromDate: '2026-12-01', refNo: 'R', signer: {} });
  const b = L.buildLetterText({ type: 'evaluation', rows: [], toDate: '2026-12-10', refNo: 'R', signer: {} });
  const sa = a.match(/Sub: .*/)[0], sb = b.match(/Sub: .*/)[0];
  origLog('from-only subject:', sa); origLog('to-only subject:', sb);
  assert.ok(/from|onwards/i.test(sa), 'from-only subject reads as a single day: ' + sa);
  assert.ok(!/\( to /.test(sb), 'to-only subject has empty start: ' + sb);
});

test('layout: long course name / code / faculty name', () => {
  const longName = 'Advanced Topics in Distributed Machine Learning Systems and Federated Optimisation';
  const rows = L.buildEvaluationRows({ exams: [{ date: '2026-12-01', session: 'FN', courseCode: 'CS5001-ELECTIVE', courseName: longName }], subjectAssignments: [{ courseCode: 'CS5001-ELECTIVE', facultyId: 'F1', facultyName: 'Prof. Very Long Faculty Name' }] });
  const t = L.buildLetterText({ type: 'evaluation', rows, refNo: 'R', signer: {} });
  const line = t.split('\n').find((l) => l.includes('Prof.'));
  origLog('long-name line:', JSON.stringify(line), 'len', line.length);
  const ir = L.buildInvigilationRows({ duties: [{ date: '2026-12-01', session: 'FN', room: 'Seminar Hall Block-II', facultyId: 'F1', facultyName: 'Dr. Ramasubramanian Venkatanarayanan Iyer' }], seatings: [] });
  const it = L.buildLetterText({ type: 'invigilation', rows: ir, refNo: 'R', signer: {} });
  origLog('long invig line:', JSON.stringify(it.split('\n').find((l) => l.includes('F1'))));
  assert.ok(line.includes(longName), 'course name truncated to 32 chars with no ellipsis/wrap');
});

test('fmtDate is UTC and tolerant', () => {
  assert.strictEqual(L.fmtDate('2026-12-01'), '01 Dec 2026');
  assert.strictEqual(L.fmtDate(new Date('2026-12-01T00:00:00Z')), '01 Dec 2026');
  assert.strictEqual(L.fmtDate('garbage'), 'garbage');
  assert.strictEqual(L.fmtDate(null), '');
});

test('ref numbers: separate series', () => {
  assert.strictEqual(L.makeRefNo('evaluation', 0, new Date('2026-12-01')), 'DCSE/PGEXAM/EVAL/2026/001');
  assert.strictEqual(L.makeRefNo('invigilation', 4, new Date('2026-12-01')), 'DCSE/PGEXAM/INV/2026/005');
});

// ---------- HTTP
test('HTTP: auth/role gates', async () => {
  reset();
  assert.strictEqual((await req('GET', '/preview?type=evaluation')).status, 401);
  assert.strictEqual((await req('GET', '/preview?type=evaluation', 'u_fac')).status, 403);
  assert.strictEqual((await req('POST', '/', 'u_fac', { type: 'evaluation' })).status, 403);
  assert.strictEqual((await req('GET', '/', 'u_fac')).status, 403);
  assert.strictEqual((await req('GET', '/x', 'u_fac')).status, 403);
  assert.strictEqual((await req('GET', '/preview?type=evaluation', 'u_hod')).status, 403);
  assert.strictEqual((await req('POST', '/', 'u_hod', { type: 'evaluation' })).status, 403);
  assert.strictEqual((await req('GET', '/', 'u_hod')).status, 200);
  assert.strictEqual((await req('GET', '/preview?type=bogus', 'u_coord')).status, 400);
  assert.strictEqual((await req('GET', '/preview', 'u_coord')).status, 400);
  assert.strictEqual((await req('POST', '/', 'u_coord', { type: 'EVALUATION' })).status, 400);
  assert.strictEqual((await req('GET', '/preview?type=invigilation', 'u_admin')).status, 200);
});

test('HTTP: preview evaluation query building (range, cancelled, examType)', async () => {
  reset();
  DB.exams = [{ date: new Date('2026-12-01T00:00:00Z'), session: 'FN', courseCode: 'CS1', courseName: 'A', examType: 'Arrear' }];
  DB.qp = [{ courseCode: 'CS1', type: 'arrear', facultyId: 'Q', facultyName: 'Qn', status: 'Approved' }];
  DB.si = [{ courseCode: 'CS1', totalRegular: 10, totalArrear: 3 }];
  let r = await req('GET', '/preview?type=evaluation&from=2026-12-01&to=2026-12-05&examType=arrear', 'u_coord');
  assert.strictEqual(r.status, 200);
  const q = calls['Exam.find'][0][0];
  origLog('Exam query:', JSON.stringify(q));
  assert.deepStrictEqual(q.status, { $ne: 'cancelled' });
  assert.strictEqual(q.date.$gte.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.strictEqual(q.date.$lte.toISOString(), '2026-12-05T23:59:59.999Z');
  assert.deepStrictEqual(q.$or, [{ examType: 'Arrear' }]);
  assert.strictEqual(r.body.rows[0].scripts, 3);
  assert.strictEqual(r.body.refNo, 'DCSE/PGEXAM/EVAL/2026/001');
  assert.match(r.body.letterText, /Dr\. Coord Faculty\nCoordinator, PG Examinations/);
  assert.deepStrictEqual(r.body.signer, { facultyId: 'C001', name: 'Dr. Coord Faculty', designation: 'Coordinator' });
  reset();
  await req('GET', '/preview?type=evaluation&examType=Regular', 'u_coord');
  assert.deepStrictEqual(calls['Exam.find'][0][0].$or, [{ examType: 'Regular' }, { examType: { $exists: false } }]);
  assert.strictEqual(calls['Exam.find'][0][0].date, undefined);
  reset();
  await req('GET', '/preview?type=evaluation&examType=All&from=2026-12-01', 'u_coord');
  const q3 = calls['Exam.find'][0][0];
  assert.strictEqual(q3.$or, undefined); assert.strictEqual(q3.date.$lte, undefined);
  reset();
  await req('GET', '/preview?type=evaluation&to=2026-12-10', 'u_coord');
  assert.strictEqual(calls['Exam.find'][0][0].date.$gte, undefined);
  reset();
  await req('GET', '/preview?type=evaluation&from=2026-12-01T22:00:00%2B05:30', 'u_coord');
  origLog('from with tz offset ->', calls['Exam.find'][0][0].date.$gte.toISOString());
  reset();
  r = await req('GET', '/preview?type=evaluation&from=notadate', 'u_coord');
  origLog('from=notadate ->', r.status, 'query $gte', String(calls['Exam.find']?.[0]?.[0]?.date?.$gte));
});

test('HTTP: assistant coordinator signs as Assistant Coordinator', async () => {
  reset();
  const r = await req('GET', '/preview?type=invigilation', 'u_asst');
  assert.strictEqual(r.status, 200);
  assert.match(r.body.letterText, /Dr\. Asst Faculty\nAssistant Coordinator, PG Examinations/);
});

test('HTTP: preview invigilation query + counts', async () => {
  reset();
  DB.duties = [{ date: '2026-12-02', session: 'FN', room: '101', facultyId: 'F9', facultyName: 'Inv' }];
  DB.seat = [{ date: new Date('2026-12-02T00:00:00Z'), session: 'FN', roomNumber: '101', courseCode: 'CS1', students: [{}, {}] }];
  const r = await req('GET', '/preview?type=invigilation&from=2026-12-01&to=2026-12-03', 'u_coord');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(calls['Duty.find'][0][0], { date: { $gte: '2026-12-01', $lte: '2026-12-03' } });
  assert.strictEqual(r.body.rows[0].candidates, 2);
  assert.strictEqual(r.body.refNo, 'DCSE/PGEXAM/INV/2026/001');
  assert.match(r.body.letterText, /101\s+2\s+Inv/);
  reset();
  await req('GET', '/preview?type=invigilation&from=2026-12-01', 'u_coord');
  assert.deepStrictEqual(calls['Duty.find'][0][0], { date: { $gte: '2026-12-01' } });
});

test('HTTP: create saves edited letterText, separate ref series, no email when no address', async () => {
  reset(); DB.letters = []; consoleLogs.length = 0;
  let r = await req('POST', '/', 'u_coord', { type: 'evaluation', from: '2026-12-01', to: '2026-12-05', letterText: '  EDITED BODY  ' });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.letterText, 'EDITED BODY');
  assert.strictEqual(r.body.status, 'generated'); assert.strictEqual(r.body.emailedTo, '');
  assert.strictEqual(r.body.sentTo, undefined === r.body.sentTo ? undefined : 'ACoE');
  assert.ok(!consoleLogs.some((l) => l.includes('DEV EMAIL')), 'no email attempted');
  r = await req('POST', '/', 'u_coord', { type: 'evaluation' });
  assert.strictEqual(r.body.refNo, 'DCSE/PGEXAM/EVAL/2026/002');
  assert.ok(r.body.letterText.includes('Nomination of evaluators'));
  r = await req('POST', '/', 'u_coord', { type: 'invigilation', letterText: '   ' });
  assert.strictEqual(r.body.refNo, 'DCSE/PGEXAM/INV/2026/001');
  assert.ok(r.body.letterText.includes('Invigilation duty allotment'));
  assert.deepStrictEqual(r.body.generatedBy, { facultyId: 'C001', name: 'Dr. Coord Faculty', designation: 'Coordinator' });
});

test('HTTP: email when address given / ACOE_EMAIL set, SMTP unset logs and no crash', async () => {
  reset(); consoleLogs.length = 0;
  let r = await req('POST', '/', 'u_coord', { type: 'invigilation', email: 'acoe@annauniv.edu' });
  assert.strictEqual(r.status, 201); assert.strictEqual(r.body.status, 'sent'); assert.strictEqual(r.body.emailedTo, 'acoe@annauniv.edu');
  assert.ok(consoleLogs.some((l) => l.includes('To:      acoe@annauniv.edu')));
  assert.ok(consoleLogs.some((l) => l.includes('(DCSE/PGEXAM/INV/2026/')));
  consoleLogs.length = 0; process.env.ACOE_EMAIL = 'env-acoe@x.edu';
  r = await req('POST', '/', 'u_coord', { type: 'evaluation' });
  assert.strictEqual(r.body.emailedTo, 'env-acoe@x.edu');
  assert.ok(consoleLogs.some((l) => l.includes('env-acoe@x.edu')));
  delete process.env.ACOE_EMAIL;
});

test('OBS: SMTP failure after save -> response 500 but record already saved as "sent"', async () => {
  reset(); process.env.EMAIL_USER = 'u'; process.env.EMAIL_PASS = 'p'; process.env.EMAIL_HOST = '127.0.0.1'; process.env.EMAIL_PORT = '1';
  const before = DB.letters.length;
  const r = await req('POST', '/', 'u_coord', { type: 'evaluation', email: 'x@y.z' });
  origLog('SMTP failure -> HTTP', r.status, JSON.stringify(r.body), '; saved record status =', DB.letters.length > before ? DB.letters[DB.letters.length - 1].status : 'none');
  delete process.env.EMAIL_USER; delete process.env.EMAIL_PASS; delete process.env.EMAIL_HOST; delete process.env.EMAIL_PORT;
});

test('HTTP: list and get one (HoD + coord), 404', async () => {
  const r = await req('GET', '/?type=invigilation', 'u_hod');
  assert.strictEqual(r.status, 200);
  assert.ok(r.body.length >= 1 && r.body.every((l) => l.type === 'invigilation'));
  assert.deepStrictEqual(calls['AL.find'].at(-1)[0], { type: 'invigilation' });
  const g = await req('GET', '/' + r.body[0]._id, 'u_hod');
  assert.strictEqual(g.status, 200); assert.strictEqual(g.body._id, r.body[0]._id);
  assert.strictEqual((await req('GET', '/nope', 'u_coord')).status, 404);
  assert.deepStrictEqual(calls['AL.find'].length && (await req('GET', '/?type=zzz', 'u_coord')).status, 200);
  assert.deepStrictEqual(calls['AL.find'].at(-1)[0], {});
});

test('Model validation: create doc shape is valid against schema', async () => {
  const doc = calls.create.at(-1);
  const err = new AcoeLetter(doc).validateSync();
  assert.strictEqual(err, undefined, String(err));
  const bad = new AcoeLetter({ ...doc, fromDate: 'notadate' }).validateSync();
  origLog('fromDate=notadate validation ->', bad && bad.message);
});
