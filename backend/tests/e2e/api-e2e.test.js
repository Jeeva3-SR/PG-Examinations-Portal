/**
 * Full API end-to-end scenario for the PG Examinations Portal, over real HTTP,
 * against serve-memory.js (in-memory MongoDB replacement) spawned as a child process.
 *
 *   node --test tests/e2e/api-e2e.test.js
 *
 * Uses its own ports (API 5199, room booking 6199) so it can run while a UI tester
 * uses the default 5100 instance. Each numbered step is one node:test test; a failure
 * message contains the exact request/response that failed.
 */
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const BACKEND = require('path').join(__dirname, '..', '..');
const XLSX = require(path.join(BACKEND, 'node_modules/xlsx'));
const QA = __dirname;
const API_PORT = Number(process.env.E2E_API_PORT || 5199);
const BOOK_PORT = Number(process.env.E2E_BOOKING_PORT || 6199);
const BOOKINGS = path.join(QA, '.e2e-bookings.json');
const UPLOADS = path.join(QA, 'uploads', 'e2e');
const BASE = `http://127.0.0.1:${API_PORT}`;
const DEPT = 'Computer Science and Engineering';
const SPEC_CSE = 'M.E. Computer Science and Engineering';
const SPEC_SE = 'M.E. Software Engineering';

let child; let tinySrv; let tinyPort;
const S = {}; // shared state between steps
const T = {}; // tokens

// ------------------------------------------------------------------ http helpers
const history = [];
async function call(method, p, token, body, { form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(BASE + p, { method, headers, body: payload });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  const ex = { method, path: p, as: token ? whoIs(token) : 'anonymous', reqBody: form ? '[multipart]' : body, status: r.status, resBody: json };
  history.push(ex);
  return ex;
}
function whoIs(tok) { return Object.entries(T).find(([, v]) => v === tok)?.[0] || 'token'; }
const short = (v, n = 1500) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > n ? `${s.slice(0, n)}…(${s.length} chars)` : s; };
const fmtEx = (ex) => `\n  REQUEST  ${ex.method} ${ex.path} as ${ex.as}\n  body     ${short(ex.reqBody, 600)}\n  RESPONSE ${ex.status} ${short(ex.resBody)}`;
function expectStatus(ex, status, what = '') {
  const ok = Array.isArray(status) ? status.includes(ex.status) : ex.status === status;
  assert.ok(ok, `${what} expected HTTP ${status}, got ${ex.status}${fmtEx(ex)}`);
  return ex.resBody;
}
function check(cond, msg, ex) { assert.ok(cond, msg + (ex ? fmtEx(ex) : '')); }
/** Non-fatal defect: recorded and reported, does not fail the step. */
const findings = [];
function soft(cond, msg, ex) {
  if (cond) return;
  const text = msg + (ex ? fmtEx(ex) : '');
  findings.push(text);
  console.log(`# FINDING: ${text.replace(/\n/g, '\n# ')}`);
}

// ------------------------------------------------------------------ fixtures
function xlsxBuffer(rows) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Students');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
const students = (prefix, n, label) => Array.from({ length: n }, (_, i) => ({ 'Register Number': `${prefix}${String(i + 1).padStart(3, '0')}`, Name: `${label} Student ${i + 1}` }));
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

// ------------------------------------------------------------------ lifecycle
before(async () => {
  fs.writeFileSync(BOOKINGS, '[]');
  fs.rmSync(UPLOADS, { recursive: true, force: true });
  // tiny "timetable module" course API with custom field names (one nested)
  tinySrv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ courses: [
      { subj_code: 'cp3151', subj_title: 'Advanced Data Structures and Algorithms', prog: SPEC_CSE, dept_name: DEPT, sem_no: 1, enrolled: 48, kind: 'REGULAR', meta: { campus: 'CEG' } },
      { subj_code: 'CP3153', subj_title: 'Network Technologies', prog: SPEC_CSE, dept_name: DEPT, sem_no: 1, enrolled: 46, kind: 'regular', meta: { campus: 'CEG' } },
      { subj_code: 'MU3151', subj_title: 'Multimedia Systems', prog: 'M.E. Multimedia', dept_name: DEPT, sem_no: 1, enrolled: 18, kind: 'regular', meta: { campus: 'MIT Campus' } },
      { subj_code: 'MU3151', subj_title: 'Multimedia Systems', prog: 'M.E. Multimedia', dept_name: DEPT, sem_no: 1, enrolled: 3, kind: 'arrear', meta: { campus: 'MIT Campus' } },
      { subj_code: 'CP3001', subj_title: 'Machine Learning (old regulation)', prog: SPEC_CSE, dept_name: DEPT, sem_no: 2, enrolled: 6, kind: 'Arrear', meta: { campus: 'CEG' } },
      { subj_title: 'row without a code is ignored' },
    ] }));
  });
  await new Promise((r) => tinySrv.listen(0, '127.0.0.1', r));
  tinyPort = tinySrv.address().port;

  child = spawn(process.execPath, [path.join(QA, 'serve-memory.js')], {
    env: { ...process.env, PORT: String(API_PORT), MOCK_ROOM_BOOKING_PORT: String(BOOK_PORT), MOCK_BOOKINGS_FILE: BOOKINGS, QA_UPLOADS_DIR: UPLOADS, COMBINED_MOCK: '0', COMBINED_COURSES_API_URL: '', MEMDB_LATENCY_MS: process.env.MEMDB_LATENCY_MS || '3', TZ: process.env.TZ || 'Asia/Kolkata' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logFile = fs.createWriteStream(path.join(QA, '.e2e-server.log'));
  child.stdout.pipe(logFile); child.stderr.pipe(logFile);
  await new Promise((resolve, reject) => {
    let buf = '';
    const to = setTimeout(() => reject(new Error('serve-memory did not start: ' + buf)), 30000);
    child.stdout.on('data', (d) => { buf += d; if (buf.includes(`READY ${API_PORT}`)) { clearTimeout(to); resolve(); } });
    child.on('exit', (c) => reject(new Error(`serve-memory exited ${c}: ${buf}`)));
  });
});
after(async () => {
  child?.kill(); tinySrv?.close();
  fs.writeFileSync(path.join(QA, '.e2e-findings.txt'), findings.join('\n\n') + '\n');
  if (findings.length) console.log(`# ${findings.length} non-fatal finding(s) written to .e2e-findings.txt`);
});

async function login(email, password) {
  const ex = await call('POST', '/api/login', null, { email, password });
  const body = expectStatus(ex, 200, `login ${email}`);
  check(typeof body.token === 'string', 'login returns token', ex);
  return body;
}

// =================================================================== 1
test('1. admin logs in, assigns coordinator/HoD roles, chief/assistant ranks, make-chief, history, HoD+Coordinator conflict', async () => {
  const a = await login('admin@annauniv.edu', 'Admin@123');
  T.admin = a.token;
  check(a.user.role === 'admin' && !('password' in a.user), 'admin login user payload has role admin and no password');
  const bad = await call('POST', '/api/login', null, { email: 'admin@annauniv.edu', password: 'wrong' });
  expectStatus(bad, 401, 'wrong password');
  for (const [k, email] of [['A', 'anitha'], ['B', 'bharath'], ['C', 'chitra'], ['D', 'dinesh'], ['E', 'elango']]) {
    T[k] = (await login(`${email}@annauniv.edu`, ' Faculty@123 ')).token; // login trims password
  }

  const assign = (fid, role, action = 'assign', tok = T.admin) => call('POST', `/api/faculty/${fid}/roles`, tok, { role, action });

  // non-admin cannot assign
  expectStatus(await assign('F005', 'coordinator', 'assign', T.A), 403, 'faculty A assigning roles');

  let ex = await assign('F001', 'coordinator');
  let body = expectStatus(ex, 200, 'assign coordinator A');
  check(body.faculty.coordinatorRank === 'chief' && body.faculty.roles.includes('coordinator'), 'A becomes chief coordinator', ex);
  ex = await assign('F002', 'coordinator'); body = expectStatus(ex, 200, 'assign coordinator B');
  check(body.faculty.coordinatorRank === 'assistant', 'B becomes assistant', ex);
  ex = await assign('F003', 'coordinator'); body = expectStatus(ex, 200, 'assign coordinator C');
  check(body.faculty.coordinatorRank === 'assistant', 'C becomes assistant', ex);
  const ranks = Object.fromEntries(body.coordinators.map((c) => [c.facultyId, c.rank]));
  assert.deepEqual(ranks, { F001: 'chief', F002: 'assistant', F003: 'assistant' }, 'ranks after 3 coordinators' + fmtEx(ex));
  ex = await assign('F004', 'hod'); body = expectStatus(ex, 200, 'assign HoD D');
  check(body.faculty.roles.includes('hod') && body.faculty.coordinatorRank == null, 'D is HoD without rank', ex);
  expectStatus(await assign('F001', 'coordinator'), 409, 're-assigning coordinator to A');

  ex = await call('POST', '/api/faculty/F002/make-chief', T.admin, {});
  body = expectStatus(ex, 200, 'make-chief B');
  assert.deepEqual(Object.fromEntries(body.coordinators.map((c) => [c.facultyId, c.rank])), { F001: 'assistant', F002: 'chief', F003: 'assistant' }, 'ranks after make-chief B' + fmtEx(ex));
  expectStatus(await call('POST', '/api/faculty/F005/make-chief', T.admin, {}), 400, 'make-chief on non-coordinator E');

  ex = await call('GET', '/api/faculty/coordinators/list', T.E);
  body = expectStatus(ex, 200, 'coordinators list');
  check(body[0].facultyId === 'F002' && body[0].title === 'Coordinator' && body.filter((c) => c.title === 'Assistant Coordinator').length === 2, 'list: B chief first, two assistants', ex);

  // role history
  ex = await call('GET', '/api/role-history', T.admin);
  const rows = expectStatus(ex, 200, 'role history').data;
  const of = (fid) => rows.filter((r) => r.facultyId === fid);
  const open = (fid) => of(fid).filter((r) => r.endDate == null);
  check(open('F001').length === 1 && open('F001')[0].role === 'Assistant Coordinator', 'A has exactly one open row: Assistant Coordinator', ex);
  check(of('F001').some((r) => r.role === 'Coordinator' && r.endDate && r.status === 'Ended'), 'A has a closed Coordinator row (status Ended)', ex);
  check(open('F002').length === 1 && open('F002')[0].role === 'Coordinator' && open('F002')[0].status === 'Current', 'B has one open Coordinator row', ex);
  check(of('F002').some((r) => r.role === 'Assistant Coordinator' && r.endDate), 'B has a closed Assistant Coordinator row', ex);
  check(open('F003').length === 1 && open('F003')[0].role === 'Assistant Coordinator', 'C one open Assistant row', ex);
  check(open('F004').length === 1 && open('F004')[0].role === 'HoD', 'D one open HoD row', ex);
  check(of('F005').length === 0, 'E has no history', ex);
  check(rows.every((r) => /^ADMIN:ADMIN001$/.test(r.assignedBy)), 'assignedBy = ADMIN:ADMIN001 on all rows', ex);

  // HoD + Coordinator conflict, both directions
  ex = await assign('F004', 'coordinator');
  expectStatus(ex, 409, 'HoD D assigned coordinator');
  check(/both HoD and Coordinator/.test(ex.resBody.error), 'conflict message', ex);
  expectStatus(await assign('F002', 'hod'), 409, 'coordinator B assigned HoD');
  // and nothing changed
  ex = await call('GET', '/api/faculty/F004', T.admin);
  check(!expectStatus(ex, 200).roles.includes('coordinator'), 'D still not coordinator', ex);
});

// =================================================================== 2
test('2. plain faculty E blocked (403) from coordinator endpoints; /me/roles correct for everyone', async () => {
  const blocked = [
    ['POST', '/api/exams/auto-generate', { startDate: '2026-12-14' }],
    ['POST', '/api/exams/upload/commit', { sessions: [] }],
    ['POST', '/api/exams', {}],
    ['POST', '/api/courses/sync-combined', {}],
    ['POST', '/api/student-inputs', {}],
    ['POST', '/api/seating-arrangement/generate-from-excel', {}],
    ['GET', '/api/seating-arrangement/room-availability?date=2026-12-14&session=FN'],
    ['PUT', '/api/seating-arrangement/move-seat', {}],
    ['POST', '/api/qporders/generate', {}],
    ['GET', '/api/qporders'],
    ['GET', '/api/acoe-letters'],
    ['POST', '/api/acoe-letters', { type: 'evaluation' }],
    ['GET', '/api/acoe-letters/preview?type=evaluation'],
    ['POST', '/api/rooms', {}],
  ];
  const failures = [];
  for (const [m, p, b] of blocked) {
    const ex = await call(m, p, T.E, b);
    if (ex.status !== 403) failures.push(fmtEx(ex));
  }
  assert.equal(failures.length, 0, `E was not blocked on:${failures.join('')}`);
  expectStatus(await call('POST', '/api/exams/auto-generate', null, {}), 401, 'anonymous auto-generate');

  const me = async (k) => expectStatus(await call('GET', '/api/faculty/me/roles', T[k]), 200, `me/roles ${k}`);
  const E = await me('E'); assert.deepEqual(E, { facultyId: 'F005', roles: ['faculty'], coordinatorRank: null, isAdmin: false });
  const A = await me('A'); check(A.roles.includes('coordinator') && A.coordinatorRank === 'assistant' && !A.isAdmin, `A roles ${JSON.stringify(A)}`);
  const B = await me('B'); check(B.roles.includes('coordinator') && B.coordinatorRank === 'chief', `B roles ${JSON.stringify(B)}`);
  const C = await me('C'); check(C.coordinatorRank === 'assistant', `C roles ${JSON.stringify(C)}`);
  const D = await me('D'); check(D.roles.includes('hod') && !D.roles.includes('coordinator') && D.coordinatorRank === null, `D roles ${JSON.stringify(D)}`);
  const ad = await me('admin'); check(ad.isAdmin && ad.roles.includes('admin'), `admin roles ${JSON.stringify(ad)}`);
  // HoD is not a coordinator either
  expectStatus(await call('POST', '/api/exams/auto-generate', T.D, {}), 403, 'HoD D on auto-generate');
});

// =================================================================== 3
test('3. coordinator B auto-generates + commits timetable (append), manual Supplementary, duplicate rules, re-run reports all scheduled', async () => {
  const genBody = { startDate: '2026-12-14', endDate: '2026-12-31', sessions: ['FN', 'AN'], minGapDays: 1, addArrearForRegular: true, onlyUnscheduled: true, defaultDepartment: DEPT };
  let ex = await call('POST', '/api/exams/auto-generate', T.B, genBody);
  let body = expectStatus(ex, 200, 'auto-generate');
  const gen = body.sessions;
  check(body.commitMode === 'append' && body.unscheduled.length === 0, 'commitMode append, nothing unscheduled', ex);
  check(gen.length === 14, `14 exams expected (6 regular + 6 arrear copies + 2 arrear courses), got ${gen.length}`, ex);
  // arrear copies in same slot as regular
  for (const r of gen.filter((e) => e.examType === 'Regular')) {
    const ar = gen.find((e) => e.examType === 'Arrear' && e.courseCode === r.courseCode);
    check(ar && ar.date === r.date && ar.session === r.session, `arrear ${r.courseCode} in same slot as regular`, ex);
  }
  // no specialization twice on the same day (among distinct courses)
  const perDay = new Map();
  gen.forEach((e) => { const k = `${e.specialization}|${dayKey(e.date)}`; perDay.set(k, new Set([...(perDay.get(k) || []), e.courseCode])); });
  for (const [k, codes] of perDay) check(codes.size === 1, `specialization twice on one day: ${k} -> ${[...codes]}`, ex);
  check(gen.every((e) => new Date(e.date).getUTCDay() !== 0), 'no Sunday exams', ex);
  check(gen.every((e) => e.department === DEPT), 'department filled', ex);

  ex = await call('POST', '/api/exams/upload/commit', T.B, { sessions: gen, mode: 'append' });
  body = expectStatus(ex, 200, 'commit append');
  check(body.mode === 'append' && body.count === 14 && body.skippedExisting === 0, 'commit inserted 14', ex);

  ex = await call('GET', '/api/exams', T.B);
  let exams = expectStatus(ex, 200, 'list exams');
  check(exams.length === 14, `14 exams stored, got ${exams.length}`, ex);
  check(exams.every((e) => e.source === 'auto-generated' && e.status === 'active' && e.displayStatus === 'active'), 'source/status/displayStatus', ex);
  const slotExam = exams.find((e) => e.courseCode === 'CP3151' && e.examType === 'Regular');
  check(slotExam, 'CP3151 Regular scheduled', ex);
  S.slotDate = dayKey(slotExam.date); S.slotSession = slotExam.session; S.examCP3151 = slotExam;
  S.examSE3151 = exams.find((e) => e.courseCode === 'SE3151' && e.examType === 'Regular');
  check(S.examSE3151 && dayKey(S.examSE3151.date) === S.slotDate && S.examSE3151.session === S.slotSession, `SE3151 shares the CP3151 slot ${S.slotDate} ${S.slotSession} (needed for room sharing)`, ex);

  // committing the same preview again in append mode skips everything
  ex = await call('POST', '/api/exams/upload/commit', T.B, { sessions: gen, mode: 'append' });
  body = expectStatus(ex, 200, 'second commit append');
  check(body.count === 0 && body.skippedExisting === 14, 'second append commit skipped all 14', ex);

  // manual Supplementary in the same slot
  const manual = (o) => call('POST', '/api/exams', T.B, { date: S.slotDate, session: S.slotSession, department: DEPT, specialization: SPEC_CSE, ...o });
  ex = await manual({ courseCode: 'cp3051', courseName: 'Compiler Design (R2019)', examType: 'Supplementary' });
  body = expectStatus(ex, 201, 'manual supplementary');
  check(body.examType === 'Supplementary' && body.courseCode === 'CP3051' && body.source === 'manual' && body.day === new Date(S.slotDate).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }), 'supplementary saved', ex);
  expectStatus(await manual({ courseCode: 'CP3051', courseName: 'Compiler Design (R2019)', examType: 'Supplementary' }), 409, 'duplicate supplementary');

  // duplicate Regular rejected (same slot/course/dept/type as generated)
  ex = await manual({ courseCode: 'CP3151', courseName: 'Advanced Data Structures and Algorithms', examType: 'Regular' });
  expectStatus(ex, 409, 'duplicate Regular CP3151');
  expectStatus(await manual({ courseCode: 'CP3151', courseName: 'x', examType: 'Arrear' }), 409, 'duplicate Arrear CP3151');
  // date sent with a time part is the same UTC day -> still duplicate
  expectStatus(await manual({ date: `${S.slotDate}T10:30:00.000Z`, courseCode: 'CP3151', courseName: 'x', examType: 'Regular' }), 409, 'duplicate Regular with time part');
  // Regular + Arrear of a new course in the same slot are both allowed; a 3rd Regular is not
  expectStatus(await manual({ session: 'AN', courseCode: 'AA1001', courseName: 'Research Methodology', examType: 'Regular' }), 201, 'new Regular AA1001 (AN)');
  expectStatus(await manual({ session: 'AN', courseCode: 'AA1001', courseName: 'Research Methodology', examType: 'Arrear' }), 201, 'Arrear AA1001 same slot');
  expectStatus(await manual({ session: 'AN', courseCode: 'aa1001 ', courseName: 'Research Methodology', examType: 'regular' }), 409, 'duplicate Regular AA1001 (case/space-insensitive)');
  // different department is a different exam
  expectStatus(await manual({ session: 'AN', courseCode: 'AA1001', courseName: 'Research Methodology', examType: 'Regular', department: 'Information Science and Technology' }), 201, 'AA1001 Regular other department');

  // batch duplicate inside one commit is rejected with 409
  const dupBatch = [gen[0], { ...gen[0] }];
  expectStatus(await call('POST', '/api/exams/upload/commit', T.B, { sessions: dupBatch, mode: 'append' }), 409, 'duplicate within commit batch');

  // re-run auto-generate with onlyUnscheduled
  ex = await call('POST', '/api/exams/auto-generate', T.B, genBody);
  body = expectStatus(ex, 400, 're-run auto-generate onlyUnscheduled');
  check(/already has an exam/.test(body.error) && body.alreadyScheduled.length === 14, 'reports all 14 already scheduled', ex);

  exams = expectStatus(await call('GET', '/api/exams', T.B), 200);
  check(exams.length === 18, `18 exams after manual additions, got ${exams.length}`);
  S.exams = exams;
});

// =================================================================== 4
test('4. course sync from the timetable module (HTTP API, custom field names, env read per call)', async () => {
  let ex = await call('GET', '/api/courses/combined/status', T.B);
  let body = expectStatus(ex, 200, 'combined status (unconfigured)');
  check(body.configured === false, 'not configured before env is set', ex);
  expectStatus(await call('POST', '/api/courses/sync-combined', T.B, {}), 503, 'sync while unconfigured');

  const fields = { courseCode: 'subj_code', courseName: 'subj_title', specialization: 'prog', department: 'dept_name', semester: 'sem_no', studentCount: 'enrolled', type: 'kind', college: 'meta.campus' };
  ex = await call('POST', '/__qa/env', null, { COMBINED_COURSES_API_URL: `http://127.0.0.1:${tinyPort}/timetable/courses`, COMBINED_COURSE_FIELDS: JSON.stringify(fields) });
  expectStatus(ex, 200, 'set env in running server');

  ex = await call('GET', '/api/courses/combined/status', T.B);
  body = expectStatus(ex, 200, 'combined status');
  check(body.configured === true && body.source === 'api' && body.fields.college === 'meta.campus', 'configured from env without restart', ex);

  ex = await call('GET', '/api/courses/combined', T.B);
  const preview = expectStatus(ex, 200, 'combined preview');
  check(preview.length === 5 && preview.every((c) => c.courseCode === c.courseCode.toUpperCase()), '5 mapped rows (row without code dropped), codes upper-cased', ex);
  check(preview.find((c) => c.courseCode === 'MU3151' && c.college === 'MIT'), 'nested meta.campus mapped to MIT', ex);

  const before = expectStatus(await call('GET', '/api/courses', T.B), 200);
  ex = await call('POST', '/api/courses/sync-combined', T.B, {});
  body = expectStatus(ex, 200, 'sync-combined');
  check(body.fetched === 5 && body.uniqueCourses === 4 && body.inserted === 3 && body.updated === 1, 'fetched 5, 4 unique, 3 inserted, 1 updated', ex);
  ex = await call('GET', '/api/courses', T.B);
  const after = expectStatus(ex, 200);
  check(after.length === before.length + 3, `course count ${before.length} -> ${after.length}`, ex);
  const cp = after.find((c) => c.courseCode === 'CP3151');
  check(cp.studentCount === 48 && cp.source === 'combined-db' && cp.lastSyncedAt && cp.semester === '1', 'CP3151 updated from timetable module', ex);
  const mu = after.find((c) => c.courseCode === 'MU3151');
  check(mu && mu.type === 'Regular' && mu.studentCount === 18 && mu.college === 'MIT', 'MU3151 Regular row kept over Arrear duplicate', ex);
  const cp1 = after.find((c) => c.courseCode === 'CP3001');
  check(cp1 && cp1.type === 'Arrear' && cp1.createdAt, 'CP3001 inserted as Arrear with timestamps', ex);
  // idempotent
  body = expectStatus(await call('POST', '/api/courses/sync-combined', T.B, {}), 200);
  check(body.inserted === 0, 'second sync inserts nothing');
});

// =================================================================== 5
test('5. student input entry + xlsx uploads (CEG Regular / CEG Arrear / MIT Regular) through the multipart endpoint', async () => {
  const mk = (exam, counts) => call('POST', '/api/student-inputs', T.B, {
    specialization: exam.specialization, courseCode: exam.courseCode, courseName: exam.courseName,
    date: S.slotDate, session: S.slotSession, ...counts,
  });
  let ex = await mk(S.examCP3151, { cegRegular: 12, cegArrear: 6, mitRegular: 8, mitArrear: '' });
  let body = expectStatus(ex, 201, 'create student input CP3151');
  check(body.totalRegular === 20 && body.totalArrear === 6 && body.total === 26 && body.totalCEG === 18 && body.totalMIT === 8, 'totals computed', ex);
  S.entry1 = body._id;
  expectStatus(await mk(S.examCP3151, { cegRegular: -1 }), 400, 'negative count rejected');

  // link to exam via by-exam lookup (examRef is set lazily)
  ex = await call('GET', `/api/student-inputs/by-exam/${S.examCP3151._id}`, T.B);
  body = expectStatus(ex, 200, 'input by exam');
  check(body && body._id === S.entry1 && body.examRef === S.examCP3151._id, 'entry found by exam and examRef linked', ex);

  S.lists = {
    cegRegular: shuffle(students('2023101', 12, 'CEG Reg')),
    cegArrear: students('2021101', 6, 'CEG Arr'),
    mitRegular: students('2023201', 8, 'MIT Reg'),
  };
  // include an empty row and a duplicate across lists (same student in two lists is seated once)
  S.lists.cegRegular.push({ 'Register Number': '', Name: '' });
  const upload = (id, field, rows, tok = T.B) => {
    const fd = new FormData();
    fd.append('field', field);
    fd.append('file', new Blob([xlsxBuffer(rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${field}.xlsx`);
    return call('PATCH', `/api/student-inputs/${id}/upload`, tok, undefined, { form: fd });
  };
  expectStatus(await upload(S.entry1, 'cegRegularStatus', S.lists.cegRegular, T.E), 403, 'faculty E upload');
  expectStatus(await upload(S.entry1, 'bogusStatus', S.lists.cegRegular), 400, 'invalid field');
  for (const [field, rows] of [['cegRegularStatus', S.lists.cegRegular], ['cegArrearStatus', S.lists.cegArrear], ['mitRegularStatus', S.lists.mitRegular]]) {
    ex = await upload(S.entry1, field, rows);
    body = expectStatus(ex, 200, `upload ${field}`);
    check(body[field] === 'uploaded' && body[field.replace('Status', 'Key')] === `student-inputs/${S.entry1}/${{ cegRegularStatus: 'ceg-regular', cegArrearStatus: 'ceg-arrear', mitRegularStatus: 'mit-regular' }[field]}.xlsx`, `${field} uploaded + key`, ex);
  }
  check(fs.existsSync(path.join(UPLOADS, `student-inputs/${S.entry1}/ceg-regular.xlsx`)), 'file stored on local disk');
  ex = await call('PATCH', `/api/student-inputs/${S.entry1}/status`, T.B, { field: 'mitArrearStatus', status: 'skipped' });
  check(expectStatus(ex, 200, 'mark MIT arrear skipped').mitArrearStatus === 'skipped', 'skipped', ex);

  // second course in the same slot (shares a room in step 6)
  ex = await mk(S.examSE3151, { cegRegular: 5 });
  S.entry2 = expectStatus(ex, 201, 'create student input SE3151')._id;
  S.lists.se = students('2023301', 5, 'SE Reg');
  expectStatus(await upload(S.entry2, 'cegRegularStatus', S.lists.se), 200, 'upload SE3151 list');
});

// =================================================================== 6
test('6. seating: availability (booked-external), generate-from-excel separate/one-per-bench, shared room, room-map, move/swap, load plan, print-info', async () => {
  // booking module: 102 booked in this slot (date chosen by the generator)
  fs.writeFileSync(BOOKINGS, JSON.stringify([
    { roomNumber: '102', date: S.slotDate, session: S.slotSession, status: 'booked', bookedBy: 'Dept. of IST', purpose: 'Workshop' },
    { roomNumber: '301', date: S.slotDate, session: S.slotSession, status: 'cancelled', bookedBy: 'CSE', purpose: 'cancelled booking' },
  ]));
  let ex = await call('GET', `/api/seating-arrangement/room-availability?date=${S.slotDate}&session=${S.slotSession}&strategy=one-student-per-bench`, T.B);
  let body = expectStatus(ex, 200, 'room availability');
  const av = Object.fromEntries(body.rooms.map((r) => [r.roomNumber, r]));
  check(body.bookingModule.configured && !body.bookingModule.error, 'booking module reached', ex);
  check(av['102'].status === 'booked-external' && av['102'].strategyCapacity === 0 && av['102'].booking.purpose === 'Workshop', '102 booked-external', ex);
  check(av['301'].status === 'available', 'cancelled booking ignored (301 available)', ex);
  check(av['101'].strategyCapacity === 15 && av['101'].capacity === 29, '101: 29 seats, 15 benches', ex);
  check(av['201'].strategyCapacity === 30 && av['301'].strategyCapacity === 20, '201 lab 30, 301 no-layout 20', ex);

  const rooms = ['101', '102', '201', '301'].map((name) => ({ name }));
  const gen = (entryId, extra, tok = T.B) => call('POST', '/api/seating-arrangement/generate-from-excel', tok, { entryId, rooms, strategy: 'one-student-per-bench', candidateMode: 'separate', ...extra });
  ex = await gen(S.entry1);
  body = expectStatus(ex, 200, 'generate-from-excel CP3151');
  check(body.totalStudents === 26 && body.seated === 26 && body.unplaced.length === 0, `26 seated, got ${body.seated}/${body.totalStudents}`, ex);
  check(body.warnings.some((w) => /Room 102 is booked/.test(w)), 'warning about 102', ex);
  check(body.generatedBy.facultyId === 'F002' && body.generatedBy.name === 'Dr. Bharath Kumar' && body.generatedBy.designation === 'Coordinator', 'generatedBy = coordinator B', ex);
  check(!body.arrangements.some((a) => a.roomName === '102'), 'no one in 102', ex);

  ex = await call('GET', `/api/seating-arrangement/by-entry/${S.entry1}`, T.B);
  const plan1 = expectStatus(ex, 200, 'by-entry');
  const seatedRegs = plan1.flatMap((a) => a.students.map((s) => s.regNo));
  const expectedRegs = [...S.lists.cegRegular, ...S.lists.cegArrear, ...S.lists.mitRegular].map((r) => r['Register Number']).filter(Boolean);
  assert.deepEqual([...seatedRegs].sort(), [...expectedRegs].sort(), 'every student seated exactly once' + fmtEx(ex));
  const regRooms = new Set(plan1.filter((a) => a.candidateType === 'Regular').map((a) => a.roomNumber));
  const arrRooms = new Set(plan1.filter((a) => a.candidateType === 'Arrear').map((a) => a.roomNumber));
  check(regRooms.size > 0 && arrRooms.size > 0 && [...regRooms].every((r) => !arrRooms.has(r)), `regular ${[...regRooms]} / arrear ${[...arrRooms]} in different rooms`, ex);
  check(plan1.every((a) => a.students.every((s) => (a.candidateType === 'Regular' ? /Regular/ : /Arrear/).test(s.category))), 'candidateType matches categories', ex);
  check(plan1.every((a) => a.generatedBy?.facultyId === 'F002' && a.strategy === 'one-student-per-bench' && dayKey(a.date) === S.slotDate), 'stored generatedBy/strategy/date', ex);

  // one per bench in room 101
  const roomList = expectStatus(await call('GET', '/api/rooms', T.B), 200);
  S.roomIds = Object.fromEntries(roomList.map((r) => [r.roomNumber, r._id]));
  const layout101 = expectStatus(await call('GET', `/api/rooms/${S.roomIds['101']}/layout`, T.B), 200);
  const benchOf = new Map(layout101.elements.map((e) => [e.id, e.benchId]));
  const in101 = plan1.filter((a) => a.roomNumber === '101').flatMap((a) => a.students);
  check(in101.length === 15, `101 holds 15 (one per bench), got ${in101.length}`, ex);
  const benches = in101.map((s) => benchOf.get(s.seatId));
  check(new Set(benches).size === benches.length && benches.every(Boolean), 'never two students on one bench in 101', ex);
  check(!in101.some((s) => s.seatNo === 'E6'), 'blocked seat E6 unused', ex);
  // register-number order within category in 101 (front to back)
  const cegRegIn101 = in101.filter((s) => s.category === 'CEG Regular').map((s) => s.regNo);
  check(JSON.stringify(cegRegIn101) === JSON.stringify([...cegRegIn101].sort()), 'CEG Regular seated in reg-no order', ex);

  // second course, same slot, shares lab 201
  ex = await call('GET', `/api/seating-arrangement/room-availability?date=${S.slotDate}&session=${S.slotSession}&strategy=one-student-per-bench&entryId=${S.entry2}`, T.B);
  body = expectStatus(ex, 200);
  const used201 = plan1.filter((a) => a.roomNumber === '201').flatMap((a) => a.students).length;
  const r201 = body.rooms.find((r) => r.roomNumber === '201');
  check(r201.status === 'partially-used' && r201.seatsUsed === used201 && r201.strategyCapacity === 30 - used201 && r201.usedByCourses.includes('CP3151'), `201 partially used by CP3151 (${used201})`, ex);
  ex = await call('POST', '/api/seating-arrangement/generate-from-excel', T.B, { entryId: S.entry2, rooms: [{ name: '201' }], strategy: 'one-student-per-bench', candidateMode: 'mixed' });
  body = expectStatus(ex, 200, 'generate SE3151 into 201');
  check(body.seated === 5 && body.arrangements.length === 1 && body.arrangements[0].roomName === '201', 'SE3151 5 seated in 201', ex);
  ex = await call('GET', `/api/seating-arrangement/by-date-session?date=${S.slotDate}&session=${S.slotSession}`, T.B);
  const all = expectStatus(ex, 200, 'by-date-session').arrangements;
  const clash = (arrs) => {
    const seen = new Map(); const bad = [];
    arrs.forEach((a) => a.students.forEach((s) => { const k = `${a.roomNumber}|${s.seatId}`; if (seen.has(k)) bad.push(`${k}: ${seen.get(k)} vs ${s.regNo}`); seen.set(k, s.regNo); }));
    return bad;
  };
  check(clash(all).length === 0, `no seat clashes: ${clash(all)}`, ex);
  check(new Set(all.filter((a) => a.roomNumber === '201').map((a) => a.courseCode)).size === 2, 'room 201 shared by 2 courses', ex);
  // regenerate CP3151 (idempotent: replaces its own rows, still no clash, SE seats respected)
  ex = await gen(S.entry1);
  body = expectStatus(ex, 200, 'regenerate CP3151');
  check(body.seated === 26, 'regenerate seats 26', ex);
  const all2 = expectStatus(await call('GET', `/api/seating-arrangement/by-date-session?date=${S.slotDate}&session=${S.slotSession}`, T.B), 200).arrangements;
  check(clash(all2).length === 0 && all2.reduce((n, a) => n + a.students.length, 0) === 31, `after regenerate: 31 students, no clash ${clash(all2)}`);

  // room map 201
  const mapQ = `/api/seating-arrangement/room-map?date=${S.slotDate}&session=${S.slotSession}&room=201`;
  ex = await call('GET', mapQ, T.B);
  let map = expectStatus(ex, 200, 'room-map 201');
  const occ201 = all2.filter((a) => a.roomNumber === '201').reduce((n, a) => n + a.students.length, 0);
  check(map.room.hasLayout && map.totals.seats === 30 && map.totals.occupied === occ201 && map.totals.free === 30 - occ201 && map.courses.length === 2, `room map totals ${JSON.stringify(map.totals)}`, ex);
  // faculty (non coordinator) may view the room map but not move
  expectStatus(await call('GET', mapQ, T.E), 200, 'E views room map');

  // move to a free seat
  const occupied = map.seats.filter((s) => s.status === 'occupied');
  const free = map.seats.filter((s) => s.status === 'free');
  const mover = occupied.find((s) => s.occupant.courseCode === 'CP3151');
  const target = free[free.length - 1];
  const mv = (o, tok = T.B) => call('PUT', '/api/seating-arrangement/move-seat', tok, { date: S.slotDate, session: S.slotSession, room: '201', ...o });
  expectStatus(await mv({ regNo: mover.occupant.regNo, targetSeatId: target.seatId }, T.E), 403, 'E move-seat');
  ex = await mv({ regNo: mover.occupant.regNo, targetSeatId: target.seatId });
  body = expectStatus(ex, 200, 'move to free seat');
  check(body.swappedWith === null && /Moved/.test(body.message), 'moved', ex);
  map = expectStatus(await call('GET', mapQ, T.B), 200);
  check(map.seats.find((s) => s.seatId === target.seatId).occupant?.regNo === mover.occupant.regNo && map.seats.find((s) => s.seatId === mover.seatId).status === 'free', 'move reflected in room map');
  // swap across two courses' arrangements (CP3151 student <-> SE3151 student)
  const a1 = map.seats.find((s) => s.occupant?.courseCode === 'CP3151');
  const a2 = map.seats.find((s) => s.occupant?.courseCode === 'SE3151');
  ex = await mv({ regNo: a1.occupant.regNo, targetLabel: a2.label });
  body = expectStatus(ex, 200, 'swap');
  check(body.swappedWith === a2.occupant.regNo, 'swapped with occupant', ex);
  map = expectStatus(await call('GET', mapQ, T.B), 200);
  check(map.seats.find((s) => s.seatId === a2.seatId).occupant?.regNo === a1.occupant.regNo && map.seats.find((s) => s.seatId === a1.seatId).occupant?.regNo === a2.occupant.regNo, 'swap reflected in room map (both arrangements saved)');
  // swap within the same arrangement
  const b = map.seats.filter((s) => s.occupant?.courseCode === 'SE3151');
  ex = await mv({ regNo: b[0].occupant.regNo, targetSeatId: b[1].seatId });
  expectStatus(ex, 200, 'swap within one arrangement');
  map = expectStatus(await call('GET', mapQ, T.B), 200);
  check(map.seats.find((s) => s.seatId === b[1].seatId).occupant?.regNo === b[0].occupant.regNo && map.seats.find((s) => s.seatId === b[0].seatId).occupant?.regNo === b[1].occupant.regNo, 'same-arrangement swap persisted');
  expectStatus(await mv({ regNo: a1.occupant.regNo, targetSeatId: 'does-not-exist' }), 400, 'move to non-existent seat');
  expectStatus(await mv({ regNo: '0000', targetSeatId: target.seatId }), 404, 'move unknown student');
  // room map for the room without layout
  ex = await call('GET', `/api/seating-arrangement/room-map?date=${S.slotDate}&session=${S.slotSession}&room=301`, T.B);
  map = expectStatus(ex, 200, 'room-map 301 (no layout)');
  check(!map.room.hasLayout && map.seats.length === 20 && map.totals.occupied === 6, 'grid 20 seats, 6 arrear occupied', ex);

  const all3 = expectStatus(await call('GET', `/api/seating-arrangement/by-date-session?date=${S.slotDate}&session=${S.slotSession}`, T.B), 200).arrangements;
  check(clash(all3).length === 0, `no seat clashes after moves: ${clash(all3)}`);
  S.arrangements = all3;

  // POST /generate {date, session} loads the plan
  ex = await call('POST', '/api/seating-arrangement/generate', T.E, { date: S.slotDate, session: S.slotSession });
  body = expectStatus(ex, 200, 'load plan via /generate');
  check(body.totalStudents === 31 && body.roomsUsed === 3 && body.arrangements.length === 4, `loaded plan totals ${body.totalStudents}/${body.roomsUsed}/${body.arrangements.length}`, ex);
  expectStatus(await call('POST', '/api/seating-arrangement/generate', T.E, { date: '2027-01-01', session: 'FN' }), 404, 'load plan empty slot');

  ex = await call('GET', `/api/seating-arrangement/print-info?date=${S.slotDate}&session=${S.slotSession}`, T.A);
  body = expectStatus(ex, 200, 'print-info');
  check(body.hod?.name === 'Dr. Dinesh Raj', 'print-info HoD = D', ex);
  check(body.generatedBy?.facultyId === 'F002' && body.generatedBy.name === 'Dr. Bharath Kumar' && body.generatedBy.designation === 'Coordinator', 'print-info generatedBy = coordinator B', ex);
  check(body.printedBy?.facultyId === 'F001', 'printedBy = A', ex);
  check(body.printedBy?.designation === 'Assistant Coordinator', 'print-info printedBy = assistant coordinator A', ex);
  ex = await call('GET', `/api/seating-arrangement/print-info?date=${S.slotDate}&session=${S.slotSession}`, T.E);
  expectStatus(ex, 403, 'print-info is for coordinators / HoD only');
});

// =================================================================== 7
test('7. duties: invigilators assigned for the slot via duty endpoints', async () => {
  let ex = await call('GET', `/api/duties/rooms?date=${S.slotDate}&session=${S.slotSession}`, T.B);
  const rooms = expectStatus(ex, 200, 'duty rooms for slot');
  assert.deepEqual([...rooms].sort(), ['101', '201', '301'], 'rooms in use for the slot' + fmtEx(ex));
  ex = await call('GET', '/api/duties/dates', T.B);
  const dates = expectStatus(ex, 200, 'duty dates');
  check(dates.some((d) => dayKey(d.date) === S.slotDate && d.session === S.slotSession), 'slot listed in /duties/dates', ex);
  const keys = dates.map((d) => `${dayKey(d.date)}|${d.session}`);
  check(JSON.stringify(keys) === JSON.stringify([...keys].sort()), '/duties/dates sorted', ex);

  ex = await call('POST', `/api/duties/generate/${S.examCP3151._id}`, T.B, {});
  expectStatus(ex, 201, 'generate duties');
  ex = await call('GET', '/api/duties', T.B);
  const duties = expectStatus(ex, 200, 'list duties').filter((d) => d.date === S.slotDate && d.session === S.slotSession);
  const perRoom = duties.reduce((m, d) => ({ ...m, [d.room]: (m[d.room] || 0) + 1 }), {});
  S.duties = duties;
  check(duties.length >= 3 && ['101', '201', '301'].every((r) => perRoom[r] >= 1), `at least one invigilator per used room: ${JSON.stringify(perRoom)}`, ex);
  check(new Set(duties.map((d) => d.facultyId)).size === duties.length, 'no faculty double-booked in the slot', ex);
  // Expected: invigilators per ROOM = ceil(students in room / 30) -> 101:1, 201:1, 301:1
  soft(perRoom['201'] === 1, `[duties/generate] room 201 (10 candidates, 2 courses) should need 1 invigilator, got ${perRoom['201']} (duties generated per course arrangement, not per room)`, ex);

  ex = await call('GET', '/api/duties/faculty/' + duties[0].facultyId, T.B);
  check(expectStatus(ex, 200).some((d) => d._id === duties[0]._id), 'duty visible by faculty', ex);

  // manual assignment through POST /api/duties (array)
  ex = await call('POST', '/api/duties', T.B, [{ facultyId: 'F005', facultyName: 'Dr. Elango Mani', room: '301', date: S.slotDate, session: 'AN' }]);
  expectStatus(ex, 201, 'manual duty');
  S.manualDutyId = ex.resBody[0]._id;
  ex = await call('DELETE', `/api/duties/${S.manualDutyId}`, T.B);
  expectStatus(ex, 200, 'delete manual duty');

  // access control on duty endpoints (security observation)
  ex = await call('POST', '/api/duties', null, [{ facultyId: 'X', facultyName: 'X', room: '1', date: '2026-12-31', session: 'FN' }]);
  if (ex.status === 201) await call('DELETE', `/api/duties/${ex.resBody[0]._id}`, T.B);
  check(ex.status === 401 || ex.status === 403, 'anonymous user must not be able to create duties', ex);
});

// =================================================================== 8
test('8. QP orders: coordinator generates; faculty sees own orders without letterText; coordinator sees letterText', async () => {
  const gen = (o) => call('POST', '/api/qporders/generate', T.B, o);
  let ex = await gen({ facultyId: 'F001', courseCode: 'CP3151', courseName: 'Advanced Data Structures and Algorithms', type: 'regular' });
  let body = expectStatus(ex, 200, 'QP order A CP3151');
  check(body.success && /DECEMBER 2026/.test(body.letterText) && /Dr\. Dr\. Anitha|Dr\. Anitha/.test(body.letterText), 'letter mentions month and faculty', ex);
  soft(!/Dr\. Dr\./.test(body.letterText), '[qporders/generate] letter does not double the "Dr." title (faculty names already include Dr.)', ex);
  expectStatus(await gen({ facultyId: 'F005', courseCode: 'SE3151', courseName: 'Software Requirements Engineering', type: 'regular' }), 200, 'QP order E SE3151');
  expectStatus(await gen({ facultyId: 'F003', courseCode: 'CP3051', courseName: 'Compiler Design (R2019)', type: 'arrear' }), 200, 'QP order C CP3051 arrear');
  expectStatus(await gen({ facultyId: 'F999', courseCode: 'CP3151', type: 'regular' }), 404, 'unknown faculty');
  expectStatus(await gen({ facultyId: 'F001', courseCode: 'ZZ0000', courseName: 'nope', type: 'regular' }), 404, 'unknown course');
  expectStatus(await call('POST', '/api/qporders/generate', T.E, { facultyId: 'F005' }), 403, 'E generating QP orders');

  ex = await call('GET', '/api/qporders/F005', T.E);
  body = expectStatus(ex, 200, 'E own orders');
  check(body.length === 1 && body[0].courseCode === 'SE3151' && !('letterText' in body[0]) && body[0].examMonth === 'DECEMBER 2026', 'E sees own order, no letterText', ex);
  S.orderE = body[0]._id;
  expectStatus(await call('GET', '/api/qporders/F001', T.E), 403, 'E viewing A orders');
  ex = await call('GET', '/api/qporders/F005', T.B);
  body = expectStatus(ex, 200, 'coordinator views E orders');
  check(body[0].letterText && body[0].letterText.includes('SE3151'), 'coordinator sees letterText', ex);
  ex = await call('GET', '/api/qporders/F001', T.A);
  check(expectStatus(ex, 200)[0].letterText, 'A (coordinator) sees own letterText', ex);
  ex = await call('GET', '/api/qporders/F004', T.D);
  check(Array.isArray(expectStatus(ex, 200, 'HoD own orders')) && ex.resBody.length === 0, 'HoD D has no orders', ex);

  // respond to own order, not someone else's
  ex = await call('PATCH', `/api/qporders/${S.orderE}/status`, T.E, { status: 'Approved' });
  check(expectStatus(ex, 200, 'E approves own order').status === 'Approved', 'status Approved', ex);
  const aOrders = expectStatus(await call('GET', '/api/qporders/F001', T.B), 200);
  expectStatus(await call('PATCH', `/api/qporders/${aOrders[0]._id}/status`, T.E, { status: 'Rejected' }), 403, 'E responding to A order');
  ex = await call('GET', '/api/qporders/exam-month', T.E);
  check(expectStatus(ex, 200, 'exam-month').examMonth === 'DECEMBER 2026', 'exam-month route not swallowed', ex);
  ex = await call('GET', '/api/qporders', T.B);
  check(expectStatus(ex, 200, 'coordinator lists all orders').length === 3, '3 orders', ex);
});

// =================================================================== 9
test('9. ACoE letters: preview + save evaluation & invigilation, contents, ref numbers, HoD can list but not create', async () => {
  const q = `from=${S.slotDate}&to=2026-12-31`;
  let ex = await call('GET', `/api/acoe-letters/preview?type=evaluation&${q}`, T.B);
  let body = expectStatus(ex, 200, 'evaluation preview');
  const rows = body.rows;
  check(rows.length === 18, `18 exam rows, got ${rows.length}`, ex);
  // order: date asc, FN before AN
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1]; const c = rows[i];
    const ok = dayKey(p.date) < dayKey(c.date) || (dayKey(p.date) === dayKey(c.date) && (p.session === c.session || (p.session === 'FN' && c.session === 'AN')));
    check(ok, `row order: ${dayKey(p.date)} ${p.session} ${p.courseCode} before ${dayKey(c.date)} ${c.session} ${c.courseCode}`, ex);
  }
  const row = (code, type) => rows.find((r) => r.courseCode === code && r.examType === type);
  check(row('CP3151', 'Regular').evaluators.some((e) => e.facultyId === 'F001'), 'CP3151 evaluator = QP setter A', ex);
  check(row('CP3151', 'Regular').scripts === 20 && row('CP3151', 'Arrear').scripts === 6, 'CP3151 scripts 20 regular / 6 arrear', ex);
  check(row('CP3151', 'Arrear').evaluators.some((e) => e.facultyId === 'F001'), 'CP3151 Arrear falls back to regular setter', ex);
  check(row('SE3151', 'Regular').evaluators.some((e) => e.facultyId === 'F005'), 'SE3151 evaluator = E', ex);
  check(row('CP3051', 'Arrear').evaluators.some((e) => e.facultyId === 'F003'), 'CP3051 arrear evaluator = C', ex);
  check(row('SE3152', 'Regular').evaluators.length === 0, 'SE3152 has no evaluator (TO BE ASSIGNED)', ex);
  check(body.signer.facultyId === 'F002' && body.signer.designation === 'Coordinator', 'signer = coordinator B', ex);
  check(/Ref: DCSE\/PGEXAM\/EVAL\/2026\/001/.test(body.letterText) && /Dr\. Bharath Kumar\nCoordinator, PG Examinations/.test(body.letterText) && /TO BE ASSIGNED/.test(body.letterText), 'letter text ref/signature/TO BE ASSIGNED', ex);
  const idxFN = body.letterText.indexOf('AA1001'); const idxCP = body.letterText.indexOf('CP3151');
  check(idxCP > 0 && idxFN > idxCP, 'FN exam CP3151 printed before AN exam AA1001 on the same day', ex);
  // examType filter
  ex = await call('GET', `/api/acoe-letters/preview?type=evaluation&${q}&examType=Arrear`, T.B);
  check(expectStatus(ex, 200).rows.every((r) => r.examType === 'Arrear') && ex.resBody.rows.length === 9, `Arrear filter: ${ex.resBody.rows?.length} rows`, ex);
  expectStatus(await call('GET', '/api/acoe-letters/preview?type=evaluation&from=14-12-2026', T.B), 400, 'bad date');
  expectStatus(await call('GET', '/api/acoe-letters/preview?type=other', T.B), 400, 'bad type');

  ex = await call('GET', `/api/acoe-letters/preview?type=invigilation&${q}`, T.B);
  body = expectStatus(ex, 200, 'invigilation preview');
  const inv = body.rows;
  check(inv.length === S.duties.length, `one row per duty (${S.duties.length}), got ${inv.length}`, ex);
  const cand = Object.fromEntries(inv.map((r) => [r.room, r.candidates]));
  check(cand['101'] === 15 && cand['201'] === 10 && cand['301'] === 6, `candidate counts from seating 101:15 201:10 301:6 -> ${JSON.stringify(cand)}`, ex);
  check(/Ref: DCSE\/PGEXAM\/INV\/2026\/001/.test(body.letterText) && body.signer.name === 'Dr. Bharath Kumar', 'invigilation ref + signer', ex);

  // save
  ex = await call('POST', '/api/acoe-letters', T.B, { type: 'evaluation', from: S.slotDate, to: '2026-12-31' });
  body = expectStatus(ex, 201, 'save evaluation letter');
  check(body.refNo === 'DCSE/PGEXAM/EVAL/2026/001' && body.generatedBy.facultyId === 'F002' && body.status === 'generated' && body.rows.length === 18 && body.emailError === null, 'saved eval letter 001', ex);
  S.letter1 = body._id;
  ex = await call('POST', '/api/acoe-letters', T.B, { type: 'evaluation', from: S.slotDate, to: '2026-12-31', letterText: 'Ref: SOMETHING\nEdited body text' });
  body = expectStatus(ex, 201, 'save edited evaluation letter');
  check(body.refNo === 'DCSE/PGEXAM/EVAL/2026/002' && body.letterText === 'Ref: DCSE/PGEXAM/EVAL/2026/002\nEdited body text', 'edited text kept, ref rewritten, series 002', ex);
  ex = await call('POST', '/api/acoe-letters', T.A, { type: 'invigilation', from: S.slotDate, to: '2026-12-31' });
  body = expectStatus(ex, 201, 'save invigilation letter (assistant A)');
  check(body.refNo === 'DCSE/PGEXAM/INV/2026/001' && body.generatedBy.designation === 'Assistant Coordinator' && body.examType === 'All', 'INV series independent; A signs as Assistant Coordinator', ex);

  // HoD
  ex = await call('GET', '/api/acoe-letters', T.D);
  body = expectStatus(ex, 200, 'HoD lists letters');
  check(body.length === 3, '3 letters listed', ex);
  ex = await call('GET', `/api/acoe-letters/${S.letter1}`, T.D);
  check(expectStatus(ex, 200, 'HoD views letter').refNo === 'DCSE/PGEXAM/EVAL/2026/001', 'HoD reads letter', ex);
  expectStatus(await call('POST', '/api/acoe-letters', T.D, { type: 'evaluation' }), 403, 'HoD create');
  expectStatus(await call('GET', '/api/acoe-letters/preview?type=evaluation', T.D), 403, 'HoD preview');
  ex = await call('GET', '/api/acoe-letters?type=invigilation', T.B);
  check(expectStatus(ex, 200).length === 1, 'type filter', ex);
});

// =================================================================== 10
test('10. faculty E updates own profile but cannot change roles or edit someone else', async () => {
  let ex = await call('POST', '/api/faculty/update-profile', T.E, {
    facultyId: 'F005', name: 'Dr. Elango Mani', email: 'elango@annauniv.edu', position: 'Professor', department: DEPT,
    areasOfExpertise: ['Networks', ' ', 'Security'], presentPay: '125000', roles: ['faculty', 'coordinator', 'hod'], coordinatorRank: 'chief',
  });
  let body = expectStatus(ex, 200, 'E update own profile');
  check(body.faculty.position === 'Professor' && body.faculty.presentPay === 125000 && JSON.stringify(body.faculty.areasOfExpertise) === '["Networks","Security"]', 'profile fields saved', ex);
  check(JSON.stringify(body.faculty.roles) === '["faculty"]' && body.faculty.coordinatorRank == null, 'roles / rank unchanged by update-profile', ex);

  ex = await call('PUT', '/api/faculty/F005', T.E, { position: 'Senior Professor', roles: ['hod'], coordinatorRank: 'chief', facultyId: 'F001' });
  body = expectStatus(ex, 200, 'E PUT own profile');
  check(body.position === 'Senior Professor' && JSON.stringify(body.roles) === '["faculty"]' && body.facultyId === 'F005', 'PUT keeps roles + facultyId', ex);

  ex = await call('GET', '/api/faculty/me/roles', T.E);
  check(JSON.stringify(expectStatus(ex, 200).roles) === '["faculty"]', 'me/roles still faculty only', ex);
  expectStatus(await call('POST', '/api/exams/auto-generate', T.E, {}), 403, 'E still blocked after profile edits');

  expectStatus(await call('POST', '/api/faculty/update-profile', T.E, { facultyId: 'F001', position: 'hacked' }), 403, 'E update-profile for A');
  expectStatus(await call('PUT', '/api/faculty/F001', T.E, { position: 'hacked' }), 403, 'E PUT A profile');
  const aProfile = expectStatus(await call('GET', '/api/faculty/F001', T.E), 200);
  expectStatus(await call('PUT', `/api/faculty/${aProfile._id}`, T.E, { position: 'hacked' }), 403, 'E PUT A profile by _id');
  ex = await call('GET', '/api/faculty/F001', T.admin);
  check(expectStatus(ex, 200).position !== 'hacked', 'A profile untouched', ex);
  expectStatus(await call('POST', '/api/faculty/F005/roles', T.E, { role: 'hod', action: 'assign' }), 403, 'E assigns self HoD');
  expectStatus(await call('POST', '/api/role-history/assign', T.E, { facultyId: 'F005', facultyName: 'x', role: 'HoD' }), 403, 'E writes role history');

  // user-level profile
  ex = await call('PATCH', '/api/profile', T.E, { name: 'Dr. Elango M' });
  check(expectStatus(ex, 200, 'PATCH /profile name').user.name === 'Dr. Elango M', 'name updated', ex);
  expectStatus(await call('PATCH', '/api/profile', T.E, { role: 'admin' }), 400, 'PATCH /profile role');
  ex = await call('GET', '/api/users/F005', T.E);
  body = expectStatus(ex, 200, 'own user record');
  check(!('password' in body) && !('resetPasswordToken' in body), 'no password hash in user record', ex);
  expectStatus(await call('GET', '/api/users/F001', T.E), 403, 'E reading A user record');
  // password can't be changed through the profile (needs the current password)
  expectStatus(await call('PATCH', '/api/profile', T.E, { password: 'NewPass@1' }), 400, 'PATCH /profile password refused');
  // change-password: hashed once, so the new password works (it used to be double-hashed)
  expectStatus(await call('POST', '/api/users/me/change-password', T.E, { currentPassword: 'Faculty@123', newPassword: 'NewPass@1' }), 200, 'change password');
  await login('elango@annauniv.edu', 'NewPass@1');
});

// =================================================================== 11 (extra, outside the requested scenario)
test('11. extra checks found while testing (outside the 10-step scenario)', async () => {
  const fails = [];
  const hard = (cond, msg, ex) => { if (!cond) fails.push(msg + (ex ? fmtEx(ex) : '')); };
  // a) GET /api/duties/range (used by frontend InvigilationDuty.js) must return the slot's duties
  let ex = await call('GET', `/api/duties/range?startDate=${S.slotDate}&endDate=${S.slotDate}`, T.B);
  hard(ex.status === 200 && Array.isArray(ex.resBody) && ex.resBody.length >= 3, '[duties/range] should list the generated duties for the slot', ex);
  // b) concurrent ACoE letter saves must not collide on refNo
  const res = await Promise.all([1, 2, 3].map(() => call('POST', '/api/acoe-letters', T.B, { type: 'invigilation', from: S.slotDate, to: S.slotDate })));
  res.forEach((r) => hard(r.status === 201, '[acoe-letters] concurrent save failed (refNo = count+1 race)', r));
  // c) regenerating duties for the same exam should not double-book invigilators
  const before = expectStatus(await call('GET', '/api/duties', T.B), 200).filter((d) => d.date === S.slotDate && d.session === S.slotSession).length;
  await call('POST', `/api/duties/generate/${S.examCP3151._id}`, T.B, {});
  ex = await call('GET', '/api/duties', T.B);
  const afterN = expectStatus(ex, 200).filter((d) => d.date === S.slotDate && d.session === S.slotSession).length;
  soft(afterN === before, `[duties/generate] second run adds duties for the same slot (${before} -> ${afterN}); no de-duplication`, ex);
  // d) state-changing endpoints reachable without any token
  for (const [m, p, b] of [
    ['POST', '/api/claims/generate', {}],
    ['POST', '/api/subject-assignments', { courseCode: 'ZZ1', courseName: 'z', specialization: 's', facultyId: 'F005', facultyName: 'E', year: 1, semester: 1, batch: 'b', academicYear: '2026-27' }],
    ['POST', '/api/assigned-qpsetters', { subject: 'ZZ1', facultyId: 'F005', facultyName: 'E' }],
    ['POST', `/api/duties/generate/${S.examCP3151._id}`, {}],
  ]) {
    ex = await call(m, p, null, b);
    hard(ex.status === 401 || ex.status === 403, `[auth] anonymous ${m} ${p} should be rejected`, ex);
  }
  assert.equal(fails.length, 0, fails.join('\n'));
});
