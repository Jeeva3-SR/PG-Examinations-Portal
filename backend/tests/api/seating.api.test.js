// HTTP tests for items 9, 10, 13 + old /generate bug. Mongoose model statics stubbed in-memory.
process.env.JWT_SECRET = 'qa-secret';
delete process.env.ROOM_BOOKING_API_URL;
const B = require('path').join(__dirname, '..', '..');
const http = require('http');
const jwt = require(`${B}/node_modules/jsonwebtoken`);
const XLSX = require(`${B}/node_modules/xlsx`);
const mongoose = require(`${B}/node_modules/mongoose`);

const results = [];
const check = (name, ok, evidence) => { results.push({ name, ok: !!ok, evidence }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${evidence !== undefined ? ' :: ' + evidence : ''}`); };

// ---------- stub helpers
const q = (valOrFn) => {
  const run = () => Promise.resolve(typeof valOrFn === 'function' ? valOrFn() : valOrFn);
  const o = { sort: () => o, lean: () => o, select: () => o, populate: () => o, limit: () => o, exec: run, then: (a, b) => run().then(a, b), catch: (b) => run().catch(b) };
  return o;
};
const clone = (x) => JSON.parse(JSON.stringify(x));
const calls = { find: [], insertMany: [], deleteMany: [], saves: [] };

// users / faculty
const USER = { _id: new mongoose.Types.ObjectId(), name: 'Dr. Priya Raman', email: 'priya@annauniv.edu', role: 'faculty', userId: 'F1001', isActive: true };
const User = require(`${B}/models/User`);
const Faculty = require(`${B}/models/Faculty`);
User.findOne = () => q(USER);
User.findById = () => q(USER);
let facultyRoles = ['faculty', 'coordinator'];
Faculty.findOne = (filter) => {
  if (filter && filter.roles === 'hod') return q({ name: 'Dr. HoD Kumar', department: 'CSE' });
  return q({ facultyId: 'F1001', name: 'Dr. Priya Raman', roles: facultyRoles, coordinatorRank: 'chief' });
};

// rooms + layouts
const Room = require(`${B}/models/Room`);
const RoomLayout = require(`${B}/models/RoomLayout`);
const StudentInput = require(`${B}/models/StudentInput`);
const SeatingArrangement = require(`${B}/models/SeatingArrangement`);

function classroom(prefix, rows = 4, benches = 3, blocked = []) {
  const els = [];
  for (let r = 0; r < rows; r++) for (let b = 0; b < benches; b++) for (let s = 0; s < 2; s++) {
    const label = `${String.fromCharCode(65 + r)}${b * 2 + s + 1}`;
    els.push({ id: `${prefix}-${label}`, type: 'Seat', x: b * 3 + s, y: r, label, benchId: `${prefix}-b${r}${b}`, status: blocked.includes(label) ? 'Blocked' : 'Available', width: 1, height: 1 });
  }
  return els;
}
const ROOMS = [
  { _id: new mongoose.Types.ObjectId(), roomNumber: '101', floor: 'Ground', capacity: 24, calculatedCapacity: 24 },
  { _id: new mongoose.Types.ObjectId(), roomNumber: '102', floor: 'Ground', capacity: 24, calculatedCapacity: 24 },
  { _id: new mongoose.Types.ObjectId(), roomNumber: '201', floor: 'First', capacity: 24, calculatedCapacity: 24 },
  { _id: new mongoose.Types.ObjectId(), roomNumber: '202', floor: 'First', capacity: 24, calculatedCapacity: 24 },
  { _id: new mongoose.Types.ObjectId(), roomNumber: '301', floor: 'Second', capacity: 10, calculatedCapacity: 0 }, // no layout
];
const LAYOUTS = new Map(ROOMS.slice(0, 4).map((r) => [String(r._id), { room: r._id, isCurrent: true, elements: classroom(`r${r.roomNumber}`, 4, 3, r.roomNumber === '101' ? ['D6'] : []) }]));
Room.find = () => q(() => clone(ROOMS));
Room.findOne = (f) => q(() => clone(ROOMS.find((r) => r.roomNumber === f.roomNumber) || null));
RoomLayout.findOne = (f) => q(() => clone(LAYOUTS.get(String(f.room)) || null));

// student inputs
const ENTRY_A = { _id: new mongoose.Types.ObjectId(), courseCode: 'CS5101', specialization: 'CSE', date: new Date('2026-12-07T00:00:00Z'), session: 'FN',
  cegRegularStatus: 'uploaded', cegRegularKey: 'k1', cegArrearStatus: 'uploaded', cegArrearKey: 'k2', mitRegularStatus: 'uploaded', mitRegularKey: 'k3', mitArrearStatus: 'skipped' };
const ENTRY_B = { _id: new mongoose.Types.ObjectId(), courseCode: 'CS5202', specialization: 'SE', date: new Date('2026-12-07T00:00:00Z'), session: 'FN',
  cegRegularStatus: 'uploaded', cegRegularKey: 'k1', cegArrearStatus: 'pending', mitRegularStatus: 'pending', mitArrearStatus: 'pending' };
const ENTRIES = [ENTRY_A, ENTRY_B];
StudentInput.findById = (id) => q(() => ENTRIES.find((e) => String(e._id) === String(id)) || null);

// xlsx via stubbed s3
const sheet = (rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'S'); return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }); };
const mkRows = (prefix, n) => Array.from({ length: n }, (_, i) => ({ 'Register Number': `${prefix}${String(n - i).padStart(3, '0')}`, Name: `Student ${prefix.slice(-2)}-${n - i}` }));
const FILES = {
  [`${ENTRY_A._id}|cegRegularStatus`]: sheet(mkRows('2025178', 14)),
  [`${ENTRY_A._id}|cegArrearStatus`]: sheet(mkRows('2024178', 8)),
  [`${ENTRY_A._id}|mitRegularStatus`]: sheet(mkRows('2025179', 6)),
  [`${ENTRY_B._id}|cegRegularStatus`]: sheet(mkRows('2025150', 5)),
};
const s3 = require(`${B}/utils/s3`);
s3.getFileBuffer = async (entryId, field) => { const b = FILES[`${entryId}|${field}`]; if (!b) throw new Error('nofile'); return b; };

// SeatingArrangement in-memory store
let STORE = [];
const matches = (doc, f = {}) => Object.entries(f).every(([k, v]) => {
  if (k === 'date') { const d = new Date(doc.date).getTime(); return d >= new Date(v.$gte).getTime() && d <= new Date(v.$lte).getTime(); }
  return String(doc[k]) === String(v);
});
const hydrate = (d) => { const doc = clone(d); doc._id = d._id; doc.markModified = () => {}; doc.save = async () => { calls.saves.push(String(d._id)); const i = STORE.findIndex((x) => String(x._id) === String(d._id)); const c = clone(doc); c._id = d._id; delete c.markModified; delete c.save; STORE[i] = c; return doc; }; return doc; };
SeatingArrangement.find = (f) => { calls.find.push(f); return { _lean: false, sort() { return this; }, lean() { this._lean = true; return this; }, then(a, b) { const r = STORE.filter((d) => matches(d, f)); return Promise.resolve(this._lean ? clone(r) : r.map(hydrate)).then(a, b); } }; };
SeatingArrangement.findOne = (f) => q(() => clone(STORE.filter((d) => matches(d, f)).slice(-1)[0] || null));
SeatingArrangement.deleteMany = async (f) => { calls.deleteMany.push(f); const before = STORE.length; STORE = STORE.filter((d) => !matches(d, f)); return { deletedCount: before - STORE.length }; };
SeatingArrangement.insertMany = async (docs) => { calls.insertMany.push(clone(docs)); docs.forEach((d) => STORE.push({ ...clone(d), _id: new mongoose.Types.ObjectId() })); return docs; };

// ---------- fake room booking module
let bookingResponder = (u) => [{ roomNumber: '102', status: 'booked', bookedBy: 'Physics Dept', purpose: 'Workshop' }, { room: '202', status: 'cancelled' }];
const lastBookingQuery = [];
const booking = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); lastBookingQuery.push(u.search);
  const body = bookingResponder(u);
  if (body === 'ERR') { res.writeHead(503); return res.end('down'); }
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
});

const app = require(`${B}/server.js`);
const token = jwt.sign({ userId: String(USER._id) }, 'qa-secret');

async function main() {
  await new Promise((r) => booking.listen(0, r));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let j; const t = await r.text(); try { j = JSON.parse(t); } catch { j = t; }
    return { status: r.status, body: j };
  };
  const bookingUrl = `http://127.0.0.1:${booking.address().port}/api/bookings`;

  // ===== Item 10
  let r = await call('GET', '/api/rooms/availability?date=2026-12-07&session=FN');
  check('10 GET /api/rooms/availability without booking module configured', r.status === 200 && r.body.bookingModule?.configured === false && r.body.rooms.every((x) => x.status === 'available'), `status=${r.status} bookingModule=${JSON.stringify(r.body.bookingModule)}`);

  process.env.ROOM_BOOKING_API_URL = bookingUrl;
  r = await call('GET', '/api/rooms/availability?date=2026-12-07&session=FN');
  const st = Object.fromEntries((r.body.rooms || []).map((x) => [x.roomNumber, x.status]));
  check('10 booked room reported booked-external, cancelled booking ignored', r.status === 200 && st['102'] === 'booked-external' && st['202'] === 'available', `statuses=${JSON.stringify(st)} query=${lastBookingQuery.slice(-1)}`);
  check('10 booking module queried with date=YYYY-MM-DD&session', /date=2026-12-07/.test(lastBookingQuery.slice(-1)[0]) && /session=FN/.test(lastBookingQuery.slice(-1)[0]), lastBookingQuery.slice(-1)[0]);
  r = await call('GET', '/api/rooms/availability');
  check('10 /api/rooms/availability 400 without date', r.status === 400, `status=${r.status}`);

  r = await call('GET', `/api/seating-arrangement/room-availability?entryId=${ENTRY_A._id}`);
  check('10 GET /api/seating-arrangement/room-availability with entryId only', r.status === 200 && r.body.session === 'FN' && (r.body.rooms || []).find((x) => x.roomNumber === '102')?.status === 'booked-external', `status=${r.status} date=${r.body.date} session=${r.body.session}`);
  r = await call('GET', `/api/seating-arrangement/room-availability?entryId=${ENTRY_A._id}&strategy=one-student-per-bench`);
  const sc = Object.fromEntries((r.body.rooms || []).map((x) => [x.roomNumber, x.strategyCapacity]));
  check('10 room-availability with strategy reports strategyCapacity', r.status === 200 && sc['101'] === 12 && sc['102'] === 0 && sc['301'] === 10, JSON.stringify(sc));

  // unreachable
  process.env.ROOM_BOOKING_API_URL = 'http://127.0.0.1:1/api/bookings';
  r = await call('GET', '/api/rooms/availability?date=2026-12-07&session=FN');
  check('10 unreachable booking module -> 200 with error message, not crash', r.status === 200 && typeof r.body.bookingModule?.error === 'string' && r.body.bookingModule.error.length > 0, `status=${r.status} error=${r.body.bookingModule?.error}`);
  bookingResponder = () => 'ERR';
  process.env.ROOM_BOOKING_API_URL = bookingUrl;
  r = await call('GET', '/api/rooms/availability?date=2026-12-07&session=FN');
  check('10 booking module HTTP 503 -> error surfaced', r.status === 200 && /503/.test(r.body.bookingModule?.error || ''), `error=${r.body.bookingModule?.error}`);
  bookingResponder = () => ({ bookings: [{ roomNo: '102', status: 'Booked', purpose: 'Workshop' }] });
  r = await call('GET', '/api/rooms/availability?date=2026-12-07&session=FN');
  check('10 {bookings:[...]} envelope + roomNo alias + case-insensitive status', (r.body.rooms || []).find((x) => x.roomNumber === '102')?.status === 'booked-external', '');

  // ===== generate-from-excel with booked room skipped (separate mode)
  r = await call('POST', '/api/seating-arrangement/generate-from-excel', { entryId: String(ENTRY_A._id), rooms: [{ name: '101' }, { name: '102' }, { name: '201' }, { name: '202' }], strategy: 'one-student-per-bench', candidateMode: 'separate' });
  const ins = calls.insertMany.slice(-1)[0] || [];
  check('10 generate-from-excel skips booked room with warning', r.status === 200 && !ins.some((d) => d.roomNumber === '102') && (r.body.warnings || []).some((w) => /102/.test(w) && /booked/i.test(w)), `status=${r.status} rooms=${ins.map((d) => d.roomNumber)} warnings=${JSON.stringify(r.body.warnings)}`);
  // Item 9 separate
  const typesByRoom = ins.map((d) => ({ room: d.roomNumber, t: d.candidateType, kinds: [...new Set(d.students.map((s) => s.category))] }));
  const regRooms = new Set(); const arrRooms = new Set();
  ins.forEach((d) => d.students.forEach((s) => (/Arrear/.test(s.category) ? arrRooms : regRooms).add(d.roomNumber)));
  const overlap = [...regRooms].filter((x) => arrRooms.has(x));
  check('9 candidateMode=separate: Regular and Arrear in different rooms', r.status === 200 && overlap.length === 0 && arrRooms.size > 0 && regRooms.size > 0, `${JSON.stringify(typesByRoom)} seated=${r.body.seated}/${r.body.totalStudents} unplaced=${r.body.unplaced?.length}`);
  const d0 = ins[0] || {};
  check('9/16 saved docs contain strategy, candidateType, generatedBy{name,designation}, seatId', ins.length > 0 && ins.every((d) => d.strategy === 'one-student-per-bench' && ['Regular', 'Arrear'].includes(d.candidateType) && d.generatedBy?.name === 'Dr. Priya Raman' && d.generatedBy?.designation === 'Coordinator' && d.students.every((s) => s.seatId)), `strategy=${d0.strategy} candidateType=${d0.candidateType} generatedBy=${JSON.stringify(d0.generatedBy)} seatId=${d0.students?.[0]?.seatId}`);
  const allRegs = ins.flatMap((d) => d.students.map((s) => s.regNo));
  check('11 generate-from-excel seats each student once (28 students)', allRegs.length === 28 && new Set(allRegs).size === 28 && r.body.seated === 28, `seated=${allRegs.length} unique=${new Set(allRegs).size}`);
  const firstRoom = ins.find((d) => d.roomNumber === '101');
  const cegSeq = firstRoom?.students.filter((s) => s.category === 'CEG Regular').map((s) => s.regNo);
  check('11 reg-no ascending within category in saved doc (xlsx rows given descending)', cegSeq && cegSeq.every((v, i) => i === 0 || cegSeq[i - 1] < v), `101 CEG Regular=${cegSeq?.join(',')}`);
  const benchMap = new Map([...LAYOUTS.values()].flatMap((l) => l.elements.map((e) => [e.id, e.benchId])));
  const benchesUsed = ins.flatMap((d) => d.students.map((s) => benchMap.get(s.seatId)));
  check('12 one-per-bench via endpoint: no bench used twice', benchesUsed.length === new Set(benchesUsed).size, `benches=${benchesUsed.length} unique=${new Set(benchesUsed).size}`);

  // Item 9 mixed
  bookingResponder = () => [];
  r = await call('POST', '/api/seating-arrangement/generate-from-excel', { entryId: String(ENTRY_A._id), rooms: [{ name: '101' }, { name: '102' }], strategy: 'two-students-per-bench', candidateMode: 'mixed' });
  const ins2 = calls.insertMany.slice(-1)[0] || [];
  check('9 candidateMode=mixed may combine Regular+Arrear in one room', r.status === 200 && ins2.some((d) => d.candidateType === 'Mixed'), `status=${r.status} rooms=${ins2.map((d) => `${d.roomNumber}:${d.candidateType}:${d.students.length}`)}`);
  check('9 regenerate deletes previous docs for entry (no duplicates)', STORE.filter((d) => String(d.entryRef) === String(ENTRY_A._id)).length === ins2.length, `store=${STORE.length}`);

  process.env.ROOM_BOOKING_API_URL = 'http://127.0.0.1:1/x';
  r = await call('POST', '/api/seating-arrangement/generate-from-excel', { entryId: String(ENTRY_A._id), rooms: [{ name: '101' }, { name: '102' }], strategy: 'two-students-per-bench', candidateMode: 'mixed' });
  check('10 generate-from-excel with unreachable booking module still generates + warns', r.status === 200 && r.body.seated === 28 && (r.body.warnings || []).some((w) => /unreachable/.test(w)), `status=${r.status} warnings=${JSON.stringify(r.body.warnings)}`);
  process.env.ROOM_BOOKING_API_URL = bookingUrl;
  // separate mode when only one room provided for both types
  r = await call('POST', '/api/seating-arrangement/generate-from-excel', { entryId: String(ENTRY_A._id), rooms: [{ name: '101' }], strategy: 'two-students-per-bench', candidateMode: 'separate' });
  check('9 separate mode with too few rooms reports arrears as unplaced (not mixed in)', r.status === 200 && r.body.unplaced?.length === 8 && (r.body.warnings || []).some((w) => /could not be seated/.test(w)), `seated=${r.body.seated} unplaced=${r.body.unplaced?.length} warnings=${JSON.stringify(r.body.warnings)}`);

  // ===== Shared room: course B goes into room 101 alongside course A
  r = await call('POST', '/api/seating-arrangement/generate-from-excel', { entryId: String(ENTRY_A._id), rooms: [{ name: '101' }], strategy: 'one-student-per-bench', candidateMode: 'mixed' });
  // A: 28 students, one-per-bench in 101 = 12 seats
  check('11 overflow with one-per-bench: 12 seated in 101, 16 unplaced', r.body.seated === 12 && r.body.unplaced.length === 16, `seated=${r.body.seated} unplaced=${r.body.unplaced?.length}`);
  r = await call('POST', '/api/seating-arrangement/generate-from-excel', { entryId: String(ENTRY_B._id), rooms: [{ name: '101' }], strategy: 'two-students-per-bench', candidateMode: 'mixed' });
  const insB = calls.insertMany.slice(-1)[0] || [];
  const aSeats = new Set(STORE.filter((d) => String(d.entryRef) === String(ENTRY_A._id)).flatMap((d) => d.students.map((s) => s.seatId)));
  const clash = (insB[0]?.students || []).filter((s) => aSeats.has(s.seatId));
  check('11 second course sharing room 101 skips seats occupied by first course', r.status === 200 && insB[0]?.students.length === 5 && clash.length === 0, `B seats=${insB[0]?.students.map((s) => s.seatNo)} clashes=${clash.length}`);

  r = await call('GET', '/api/seating-arrangement/room-availability?date=2026-12-07&session=FN');
  const r101 = r.body.rooms?.find((x) => x.roomNumber === '101');
  check('10 room-availability counts portal usage (partially-used)', r101?.status === 'partially-used' && r101.seatsUsed === 17, `101=${JSON.stringify({ status: r101?.status, used: r101?.seatsUsed, courses: r101?.usedByCourses })}`);

  // ===== Item 13 room-map
  r = await call('GET', '/api/seating-arrangement/room-map?date=2026-12-07&session=FN&room=101');
  const seats = r.body.seats || [];
  const blockedSeat = seats.find((s) => s.label === 'D6');
  check('13 GET room-map: totals, blocked seat, two courses', r.status === 200 && blockedSeat?.status === 'blocked' && r.body.totals.occupied === 17 && r.body.totals.seats === 23 && r.body.courses.length === 2, `totals=${JSON.stringify(r.body.totals)} courses=${JSON.stringify(r.body.courses?.map((c) => c.courseCode + ':' + c.count))}`);
  r = await call('GET', '/api/seating-arrangement/room-map?date=2026-12-07&session=FN');
  check('13 room-map 400 without room', r.status === 400, `status=${r.status}`);

  const occA = seats.find((s) => s.occupant?.courseCode === 'CS5101');
  const occA2 = seats.filter((s) => s.occupant?.courseCode === 'CS5101')[1];
  const occB = seats.find((s) => s.occupant?.courseCode === 'CS5202');
  const free = seats.find((s) => s.status === 'free');
  const body = (regNo, seat) => ({ date: '2026-12-07', session: 'FN', room: '101', regNo, targetSeatId: seat.seatId, targetLabel: seat.label });
  const seatOf = (regNo) => { for (const d of STORE) for (const s of d.students) if (s.regNo === regNo && d.roomNumber === '101') return s.seatId; return null; };

  // move to free
  calls.saves.length = 0;
  r = await call('PUT', '/api/seating-arrangement/move-seat', body(occA.occupant.regNo, free));
  check('13 move-seat to free seat', r.status === 200 && seatOf(occA.occupant.regNo) === free.seatId && !r.body.swappedWith, `status=${r.status} msg=${r.body.message} newSeat=${seatOf(occA.occupant.regNo)} saves=${calls.saves.length}`);
  // swap within same course
  const aReg = occA.occupant.regNo; const a2Reg = occA2.occupant.regNo;
  r = await call('PUT', '/api/seating-arrangement/move-seat', body(aReg, occA2));
  check('13 move-seat swap within same arrangement', r.status === 200 && seatOf(aReg) === occA2.seatId && seatOf(a2Reg) === free.seatId && r.body.swappedWith === a2Reg, `msg=${r.body.message} ${aReg}->${seatOf(aReg)} ${a2Reg}->${seatOf(a2Reg)}`);
  // swap across courses
  calls.saves.length = 0;
  const bReg = occB.occupant.regNo;
  r = await call('PUT', '/api/seating-arrangement/move-seat', body(aReg, occB));
  check('13 move-seat swap across two courses sharing room (both docs saved)', r.status === 200 && seatOf(aReg) === occB.seatId && seatOf(bReg) === occA2.seatId && calls.saves.length === 2, `msg=${r.body.message} saves=${calls.saves.length} ${aReg}->${seatOf(aReg)} ${bReg}->${seatOf(bReg)}`);
  // blocked
  r = await call('PUT', '/api/seating-arrangement/move-seat', body(aReg, blockedSeat));
  check('13 move-seat rejects blocked seat', r.status === 400 && seatOf(aReg) === occB.seatId, `status=${r.status} err=${r.body.error}`);
  r = await call('PUT', '/api/seating-arrangement/move-seat', { date: '2026-12-07', session: 'FN', room: '101', regNo: aReg, targetSeatId: 'nope', targetLabel: 'Z99' });
  check('13 move-seat rejects non-existent seat', r.status === 400, `status=${r.status} err=${r.body.error}`);
  r = await call('PUT', '/api/seating-arrangement/move-seat', body('9999999999', free));
  check('13 move-seat rejects student not in that room', r.status === 404, `status=${r.status} err=${r.body.error}`);
  // student seated in another room (A's 102? none in store now) -> use regNo of A placed elsewhere: create via store
  STORE.push({ _id: new mongoose.Types.ObjectId(), entryRef: ENTRY_B._id, roomNumber: '201', date: '2026-12-07T00:00:00.000Z', session: 'FN', courseCode: 'X', students: [{ regNo: 'OTHERROOM1', seatNo: 'A1', seatId: 'r201-A1' }] });
  r = await call('PUT', '/api/seating-arrangement/move-seat', body('OTHERROOM1', free));
  check('13 move-seat rejects student seated in a different room', r.status === 404, `status=${r.status} err=${r.body.error}`);
  // no-layout room by number
  STORE.push({ _id: new mongoose.Types.ObjectId(), roomNumber: '301', date: '2026-12-07T00:00:00.000Z', session: 'FN', courseCode: 'Y', students: [{ regNo: 'NL1', seatNo: '1', seatId: '1' }] });
  r = await call('PUT', '/api/seating-arrangement/move-seat', { date: '2026-12-07', session: 'FN', room: '301', regNo: 'NL1', targetSeatId: '11', targetLabel: '11' });
  check('13 move-seat (no-layout room) rejects seat beyond capacity', r.status === 400, `status=${r.status} err=${r.body.error}`);
  // role check
  facultyRoles = ['faculty'];
  r = await call('PUT', '/api/seating-arrangement/move-seat', body(aReg, free));
  check('13 move-seat requires coordinator role', r.status === 403, `status=${r.status}`);
  facultyRoles = ['faculty', 'coordinator'];

  // ===== old /generate bug
  calls.insertMany.length = 0;
  r = await call('POST', '/api/seating-arrangement/generate', { date: '2026-12-07', session: 'FN' });
  check('OLD-BUG POST /generate {date,session} loads saved plan (generateSeating), not Excel generator', r.status === 200 && r.body.message === 'Seating arrangement loaded successfully' && calls.insertMany.length === 0 && r.body.arrangements.length >= 2, `status=${r.status} msg=${r.body.message || r.body.error} rooms=${r.body.roomsUsed}`);
  r = await call('POST', '/api/seating-arrangement/generate', { date: '2027-01-01', session: 'AN' });
  check('OLD-BUG /generate empty slot -> 404 helpful message', r.status === 404 && /No seating arrangements/.test(r.body.error), `status=${r.status}`);

  // print-info (drop synthetic docs without generatedBy that were added for move-seat edge cases)
  STORE = STORE.filter((d) => d.generatedBy);
  r = await call('GET', '/api/seating-arrangement/print-info?date=2026-12-07&session=FN');
  check('16 print-info returns hod + generatedBy', r.status === 200 && r.body.hod?.name && r.body.generatedBy?.name === 'Dr. Priya Raman', JSON.stringify(r.body));

  // dump arrangements for PDF test
  r = await call('GET', '/api/seating-arrangement/by-date-session?date=2026-12-07&session=FN');
  require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'arrangements.json'), JSON.stringify(r.body.arrangements || [], null, 1));

  server.close(); booking.close();
  const fails = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'http-results.json'), JSON.stringify(results, null, 2));
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
