#!/usr/bin/env node
/**
 * serve-memory.js — runs the PG Examinations Portal backend against the in-memory DB (memoryDb.js).
 *
 *   node tests/e2e/serve-memory.js
 *
 * PORTS (override with env):
 *   API ............ http://localhost:5100/api            (PORT)
 *   Room booking ... http://localhost:6100/api/bookings   (MOCK_ROOM_BOOKING_PORT; repo's backend/dev/mockRoomBooking.js, in-process)
 *                    bookings file: tests/e2e/bookings.json (MOCK_BOOKINGS_FILE; re-read on every request)
 *   Timetable module ... in-memory PostgreSQL (pg-mem) with the module's real tables
 *                    (dev/timetable-postgres/schema.sql + sample.sql), read through the same
 *                    COMBINED_PG_URL code path as production. COMBINED_MOCK=api starts the old
 *                    HTTP mock on COMBINED_MOCK_PORT (6200) instead.
 *   Frontend: point CRA's proxy / REACT_APP_API_URL at http://localhost:5100
 *
 * SEEDED LOGINS (POST /api/login {email, password}):
 *   admin ..................... admin@annauniv.edu    / Admin@123    (User.role 'admin', userId ADMIN001)
 *   faculty A  F001 Dr. Anitha Arul      anitha@annauniv.edu   / Faculty@123
 *   faculty B  F002 Dr. Bharath Kumar    bharath@annauniv.edu  / Faculty@123
 *   faculty C  F003 Dr. Chitra Devi      chitra@annauniv.edu   / Faculty@123
 *   faculty D  F004 Dr. Dinesh Raj       dinesh@annauniv.edu   / Faculty@123
 *   faculty E  F005 Dr. Elango Mani      elango@annauniv.edu   / Faculty@123
 *   All five start with roles ['faculty'] only — the admin assigns Coordinator / HoD in the UI
 *   (set SEED_ROLES=1 to pre-assign: A chief coordinator, B + C assistants, D HoD).
 *
 * SEEDED DATA: 8 courses (6 Regular, 2 Arrear; 3 specializations; semesters I/II/III),
 *   rooms 101 (classroom, 5 rows x 3 benches x 2 seats via benchId, seat E6 Blocked -> 29 seats),
 *   102 (classroom 3x3x2 = 18 seats; booked in bookings.json on 2026-12-14 FN),
 *   201 (lab, seats S1..S30, no benches), 301 (capacity 20, NO layout),
 *   2 subject assignments. No exams: generate them through Exam Management.
 *
 * OTHER ENV: COMBINED_MOCK=0 (no timetable module), COMBINED_MOCK=api (HTTP mock), MEMDB_LATENCY_MS=n (random 0..n ms
 *   per DB op, to surface read-then-write races), MEMDB_DEBUG=1 (log every collection op), QA_UPLOADS_DIR.
 *
 * QA-only helpers (outside /api, not part of the product):
 *   GET  /__qa/dump/:collection        raw in-memory collection contents
 *   POST /__qa/env  {KEY: value|null}  change this process' env (e.g. COMBINED_COURSES_API_URL)
 *   POST /__qa/reset                   wipe all collections and re-seed
 *
 * Exports start() for programmatic use; prints "READY <port>" when listening.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const Module = require('module');

const QA_DIR = __dirname;
const BACKEND = process.env.PORTAL_BACKEND || require('path').join(__dirname, '..', '..');

// ------------------------------------------------------------------ env (set BEFORE requiring backend)
const PORT = Number(process.env.PORT || 5100);
const BOOKING_PORT = Number(process.env.MOCK_ROOM_BOOKING_PORT || 6100);
const COMBINED_PORT = Number(process.env.COMBINED_MOCK_PORT || 6200);
process.env.MOCK_ROOM_BOOKING_PORT = String(BOOKING_PORT);
process.env.JWT_SECRET = process.env.JWT_SECRET || 'qa-memory-secret';
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.STORAGE_DRIVER = 'local';
process.env.QA_UPLOADS_DIR = process.env.QA_UPLOADS_DIR || path.join(QA_DIR, 'uploads');
process.env.MOCK_BOOKINGS_FILE = process.env.MOCK_BOOKINGS_FILE || path.join(QA_DIR, 'bookings.json');
process.env.ROOM_BOOKING_API_URL = process.env.ROOM_BOOKING_API_URL || `http://127.0.0.1:${BOOKING_PORT}/api/bookings`;
delete process.env.COMBINED_DB_URI;
delete process.env.EMAIL_USER; delete process.env.EMAIL_PASS;
// COMBINED_MOCK=0 leaves the timetable-module integration unconfigured (api-e2e.test.js configures it at runtime via /__qa/env)
const COMBINED_MODE = process.env.COMBINED_MOCK || 'postgres';
const USE_PG_DEMO = COMBINED_MODE === 'postgres' && !process.env.COMBINED_COURSES_API_URL;
const START_COMBINED_MOCK = COMBINED_MODE === 'api' && !process.env.COMBINED_COURSES_API_URL;
if (USE_PG_DEMO) {
  process.env.COMBINED_PG_URL = 'pg-mem://timetable-demo';
  delete process.env.COMBINED_COURSES_API_URL;
} else {
  delete process.env.COMBINED_PG_URL;
}
if (START_COMBINED_MOCK) {
  process.env.COMBINED_COURSES_API_URL = `http://127.0.0.1:${COMBINED_PORT}/api/timetable/courses`;
  process.env.COMBINED_COURSE_FIELDS = process.env.COMBINED_COURSE_FIELDS || JSON.stringify({
    courseCode: 'code', courseName: 'title', specialization: 'programme', department: 'dept',
    semester: 'sem', studentCount: 'strength', type: 'category', college: 'campus',
  });
}

const DEFAULT_BOOKINGS = [
  { roomNumber: '102', date: '2026-12-14', session: 'FN', status: 'booked', bookedBy: 'Dept. of IST', purpose: 'Workshop' },
  { roomNumber: '201', date: '2026-12-16', session: 'FULL', status: 'booked', bookedBy: 'Placement Cell', purpose: 'Recruitment drive' },
  { roomNumber: '101', date: '2026-12-14', session: 'AN', status: 'cancelled', bookedBy: 'CSE', purpose: 'Guest lecture (cancelled)' },
];
if (!fs.existsSync(process.env.MOCK_BOOKINGS_FILE)) fs.writeFileSync(process.env.MOCK_BOOKINGS_FILE, JSON.stringify(DEFAULT_BOOKINGS, null, 2));
fs.mkdirSync(process.env.QA_UPLOADS_DIR, { recursive: true });

const mem = require('./memoryDb');
const { mongoose } = mem;
const breq = Module.createRequire(path.join(BACKEND, 'server.js'));
const express = breq('express');
const bcrypt = breq('bcryptjs');

// ------------------------------------------------------------------ storage redirect
// utils/s3.js hard-codes backend/uploads as its local root (no env override exists).
// Redirect it to QA_UPLOADS_DIR so the repo tree is not written to. Same key scheme.
function patchStorage() {
  const s3 = breq('./utils/s3');
  const root = process.env.QA_UPLOADS_DIR;
  const local = (key) => path.join(root, key);
  const origUpload = s3.uploadFile; const origGet = s3.getFileBuffer;
  s3.uploadFile = async (entryId, field, buf) => {
    if (!s3.useLocalStorage()) return origUpload(entryId, field, buf);
    const key = s3.objectKey(entryId, field);
    fs.mkdirSync(path.dirname(local(key)), { recursive: true });
    fs.writeFileSync(local(key), buf);
    return key;
  };
  s3.getFileBuffer = async (entryId, field) => (s3.useLocalStorage() ? fs.readFileSync(local(s3.objectKey(entryId, field))) : origGet(entryId, field));
}

// ------------------------------------------------------------------ migration from server.js
/** Extracts the `.then(async () => {...})` migration callback from server.js and runs it. */
async function runServerMigration() {
  const src = fs.readFileSync(path.join(BACKEND, 'server.js'), 'utf8');
  const start = src.indexOf('.then(async () => {');
  const end = src.indexOf('\n  .catch(err => console.error(\'MongoDB connection error:\'');
  if (start < 0 || end < 0) { console.warn('[serve-memory] migration block not found in server.js — skipped'); return false; }
  const fnText = src.slice(start + '.then('.length, src.lastIndexOf(')', end));
  // eslint-disable-next-line no-new-func
  const fn = new Function('mongoose', 'require', 'console', `return (${fnText});`)(mongoose, breq, console);
  await fn();
  return true;
}

// ------------------------------------------------------------------ seed
const FACULTY = [
  { id: 'F001', key: 'A', name: 'Dr. Anitha Arul', email: 'anitha@annauniv.edu' },
  { id: 'F002', key: 'B', name: 'Dr. Bharath Kumar', email: 'bharath@annauniv.edu' },
  { id: 'F003', key: 'C', name: 'Dr. Chitra Devi', email: 'chitra@annauniv.edu' },
  { id: 'F004', key: 'D', name: 'Dr. Dinesh Raj', email: 'dinesh@annauniv.edu' },
  { id: 'F005', key: 'E', name: 'Dr. Elango Mani', email: 'elango@annauniv.edu' },
];
const SPEC = {
  CSE: 'M.E. Computer Science and Engineering',
  SE: 'M.E. Software Engineering',
  BDA: 'M.E. CSE (Specialization in Big Data Analytics)',
};
const DEPT = 'Computer Science and Engineering';
const COURSES = [
  { courseCode: 'CP3151', courseName: 'Advanced Data Structures and Algorithms', specialization: SPEC.CSE, semester: 'I', studentCount: 40, type: 'Regular', college: 'CEG' },
  { courseCode: 'CP3152', courseName: 'Database Practices', specialization: SPEC.CSE, semester: 'I', studentCount: 38, type: 'Regular', college: 'CEG' },
  { courseCode: 'CP3251', courseName: 'Machine Learning Techniques', specialization: SPEC.CSE, semester: 'II', studentCount: 36, type: 'Regular', college: 'CEG' },
  { courseCode: 'SE3151', courseName: 'Software Requirements Engineering', specialization: SPEC.SE, semester: 'I', studentCount: 30, type: 'Regular', college: 'CEG' },
  { courseCode: 'SE3152', courseName: 'Software Architecture', specialization: SPEC.SE, semester: 'I', studentCount: 28, type: 'Regular', college: 'CEG' },
  { courseCode: 'BD3151', courseName: 'Big Data Foundations', specialization: SPEC.BDA, semester: 'I', studentCount: 25, type: 'Regular', college: 'MIT' },
  { courseCode: 'CP3051', courseName: 'Compiler Design (R2019)', specialization: SPEC.CSE, semester: 'III', studentCount: 8, type: 'Arrear', college: 'CEG' },
  { courseCode: 'SE3051', courseName: 'Software Testing (R2019)', specialization: SPEC.SE, semester: 'III', studentCount: 5, type: 'Arrear', college: 'CEG' },
].map((c) => ({ ...c, department: DEPT }));

function classroom(prefix, rows, benchesPerRow, blocked = []) {
  const els = [];
  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < benchesPerRow; b++) {
      for (let s = 0; s < 2; s++) {
        const label = `${String.fromCharCode(65 + r)}${b * 2 + s + 1}`;
        els.push({ id: `${prefix}-${label}`, type: 'Seat', x: b * 3 + s, y: r * 2, width: 1, height: 1, label, benchId: `${prefix}-R${r + 1}B${b + 1}`, status: blocked.includes(label) ? 'Blocked' : 'Available' });
      }
    }
  }
  els.push({ id: `${prefix}-desk`, type: 'Invigilator Desk', x: 0, y: rows * 2, width: 2, height: 1, label: 'Desk' });
  els.push({ id: `${prefix}-door`, type: 'Door', x: benchesPerRow * 3, y: rows * 2, width: 1, height: 1 });
  return els;
}
function lab(prefix, n, perRow) {
  const els = [];
  for (let i = 0; i < n; i++) els.push({ id: `${prefix}-S${i + 1}`, type: 'Seat', x: i % perRow, y: Math.floor(i / perRow), width: 1, height: 1, label: `S${i + 1}`, status: 'Available' });
  return els;
}

async function seed() {
  const M = mongoose.models;
  const adminHash = await bcrypt.hash('Admin@123', 10);
  const facHash = await bcrypt.hash('Faculty@123', 10);
  // Insert pre-hashed via the collection-level insert through the model (Model.insertMany skips save hooks,
  // so the bcrypt pre('save') hook does not double-hash) — still schema-validated by insertMany.
  await M.User.insertMany([
    { userId: 'ADMIN001', employeeId: 'ADMIN001', name: 'Portal Administrator', email: 'admin@annauniv.edu', password: adminHash, role: 'admin', department: DEPT },
    ...FACULTY.map((f) => ({ userId: f.id, employeeId: f.id, name: f.name, email: f.email, password: facHash, role: 'faculty', department: DEPT })),
  ]);
  await M.Faculty.insertMany(FACULTY.map((f) => ({
    facultyId: f.id, employeeId: f.id, name: f.name, email: f.email, department: DEPT, position: 'Associate Professor',
    roles: ['faculty'], areasOfExpertise: ['Algorithms'], contactInfo: { email: f.email, phone: '9000000000' },
  })));
  await M.Course.insertMany(COURSES);
  const rooms = await M.Room.insertMany([
    { roomNumber: '101', capacity: 30, floor: 'Ground', building: 'Main Block' },
    { roomNumber: '102', capacity: 18, floor: 'Ground', building: 'Main Block' },
    { roomNumber: '201', capacity: 30, floor: 'First', building: 'Main Block' },
    { roomNumber: '301', capacity: 20, floor: 'Second', building: 'Main Block' },
  ]);
  const byNo = Object.fromEntries(rooms.map((r) => [r.roomNumber, r]));
  const layouts = [
    { room: byNo['101']._id, elements: classroom('r101', 5, 3, ['E6']), gridRows: 12, gridCols: 10 },
    { room: byNo['102']._id, elements: classroom('r102', 3, 3), gridRows: 8, gridCols: 10 },
    { room: byNo['201']._id, elements: lab('r201', 30, 6), gridRows: 6, gridCols: 6 },
  ];
  for (const l of layouts) {
    const cap = l.elements.filter((e) => (e.type === 'Seat' || e.type === 'Bench') && (e.status || 'Available') === 'Available').length;
    await M.RoomLayout.create({ ...l, version: 1, isCurrent: true, calculatedCapacity: cap, modifiedBy: 'seed' });
    await M.Room.updateOne({ _id: l.room }, { $set: { calculatedCapacity: cap } });
  }
  await M.SubjectAssignment.insertMany([
    { courseCode: 'CP3151', courseName: 'Advanced Data Structures and Algorithms', specialization: SPEC.CSE, facultyId: 'F001', facultyName: 'Dr. Anitha Arul', year: 1, semester: 1, batch: '2026-2028', academicYear: '2026-27' },
    { courseCode: 'SE3151', courseName: 'Software Requirements Engineering', specialization: SPEC.SE, facultyId: 'F003', facultyName: 'Dr. Chitra Devi', year: 1, semester: 1, batch: '2026-2028', academicYear: '2026-27' },
  ]);
  if (process.env.SEED_ROLES === '1') {
    await M.Faculty.updateOne({ facultyId: 'F001' }, { $set: { roles: ['faculty', 'coordinator'], coordinatorRank: 'chief' } });
    await M.Faculty.updateOne({ facultyId: 'F002' }, { $set: { roles: ['faculty', 'coordinator'], coordinatorRank: 'assistant' } });
    await M.Faculty.updateOne({ facultyId: 'F003' }, { $set: { roles: ['faculty', 'coordinator'], coordinatorRank: 'assistant' } });
    await M.Faculty.updateOne({ facultyId: 'F004' }, { $set: { roles: ['faculty', 'hod'] } });
    const now = new Date();
    await M.RoleHistory.insertMany([
      { facultyId: 'F001', facultyName: 'Dr. Anitha Arul', role: 'Coordinator', startDate: now, assignedBy: 'ADMIN:ADMIN001' },
      { facultyId: 'F002', facultyName: 'Dr. Bharath Kumar', role: 'Assistant Coordinator', startDate: now, assignedBy: 'ADMIN:ADMIN001' },
      { facultyId: 'F003', facultyName: 'Dr. Chitra Devi', role: 'Assistant Coordinator', startDate: now, assignedBy: 'ADMIN:ADMIN001' },
      { facultyId: 'F004', facultyName: 'Dr. Dinesh Raj', role: 'HoD', startDate: now, assignedBy: 'ADMIN:ADMIN001' },
    ]);
  }
}

// mock timetable-module course API (custom field names; matches COMBINED_COURSE_FIELDS above)
const COMBINED_SAMPLE = [
  { code: 'CP3151', title: 'Advanced Data Structures and Algorithms', programme: SPEC.CSE, dept: DEPT, sem: '1', strength: 48, category: 'regular', campus: 'CEG' },
  { code: 'CP3153', title: 'Network Technologies', programme: SPEC.CSE, dept: DEPT, sem: '1', strength: 46, category: 'regular', campus: 'CEG' },
  { code: 'MU3151', title: 'Multimedia Systems', programme: 'M.E. Multimedia', dept: DEPT, sem: '1', strength: 18, category: 'regular', campus: 'MIT' },
  { code: 'CP3001', title: 'Machine Learning (old regulation)', programme: SPEC.CSE, dept: DEPT, sem: '2', strength: 6, category: 'arrear', campus: 'CEG' },
];
function startCombinedMock(port) {
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: COMBINED_SAMPLE })); });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r(srv)));
}

// ------------------------------------------------------------------ start
async function start() {
  const app = breq('./server.js');
  mem.attach();
  await mem.ready();
  patchStorage();
  await seed();
  const migrated = await runServerMigration().catch((e) => { console.error('[serve-memory] migration failed:', e); return false; });

  const outer = express();
  outer.use('/__qa', express.json());
  outer.get('/__qa/dump/:collection', (req, res) => res.json(mem.db.dump(req.params.collection)));
  outer.post('/__qa/env', (req, res) => {
    for (const [k, v] of Object.entries(req.body || {})) { if (v === null) delete process.env[k]; else process.env[k] = String(v); }
    res.json({ ok: true });
  });
  outer.post('/__qa/reset', async (req, res) => { mem.reset(); await seed(); res.json({ ok: true }); });
  outer.use(app);

  const { createServer } = breq('./dev/mockRoomBooking.js');
  const bookingSrv = createServer();
  await new Promise((r) => bookingSrv.listen(BOOKING_PORT, '127.0.0.1', r));
  const combinedSrv = START_COMBINED_MOCK ? await startCombinedMock(COMBINED_PORT) : null;
  if (USE_PG_DEMO) {
    const { createDemoPool } = breq('./dev/timetable-postgres/demoPool.js');
    breq('./utils/combinedDb').setPgPool(createDemoPool());
  }
  const apiSrv = await new Promise((r) => { const s = outer.listen(PORT, () => r(s)); });

  console.log('\n=== PG Examinations Portal — in-memory backend ===');
  console.log(`API            http://localhost:${PORT}/api`);
  console.log(`Room booking   ${process.env.ROOM_BOOKING_API_URL}  (file ${process.env.MOCK_BOOKINGS_FILE})`);
  console.log(USE_PG_DEMO
    ? 'Timetable DB   in-memory PostgreSQL with the timetable module\'s tables (dev/timetable-postgres)'
    : `Timetable API  ${process.env.COMBINED_COURSES_API_URL || 'not configured'}${combinedSrv ? ' (mock)' : ''}`);
  console.log(`Uploads        ${process.env.QA_UPLOADS_DIR}`);
  console.log(`server.js migration ran: ${migrated}`);
  console.log('Logins:');
  console.log('  admin      admin@annauniv.edu   / Admin@123');
  FACULTY.forEach((f) => console.log(`  faculty ${f.key}  ${f.id}  ${f.name.padEnd(18)} ${f.email.padEnd(22)} / Faculty@123`));
  console.log(`READY ${PORT}`);
  return { apiSrv, bookingSrv, combinedSrv, mem };
}

if (require.main === module) {
  start().catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { start, seed, FACULTY, COURSES, SPEC };
