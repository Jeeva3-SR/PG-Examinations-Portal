process.env.JWT_SECRET = 'qa-secret';
delete process.env.COMBINED_DB_URI;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const B = require('path').join(__dirname, '..', '..');
const jwt = require(`${B}/node_modules/jsonwebtoken`);
const mongoose = require(`${B}/node_modules/mongoose`);
const app = require(`${B}/server.js`);
const Exam = require(`${B}/models/Exam`);
const Course = require(`${B}/models/Course`);
const User = require(`${B}/models/User`);
const Faculty = require(`${B}/models/Faculty`);
const H = require(`${B}/utils/examHelpers`);
const { generateTimetable, buildSlots } = require(`${B}/utils/timetableGenerator`);
const combinedDb = require(`${B}/utils/combinedDb`);

const uid = new mongoose.Types.ObjectId();
const token = jwt.sign({ userId: uid }, 'qa-secret');
User.findOne = async () => ({ _id: uid, role: 'faculty', email: 'c@x.edu', userId: 'F1', name: 'Coord' });
User.findById = User.findOne;
Faculty.findOne = async () => ({ facultyId: 'F1', roles: ['faculty', 'coordinator'], coordinatorRank: 'chief' });

const chain = (val) => { const q = Promise.resolve(val); q.lean = () => chain(val); q.sort = () => chain(val); q.populate = () => chain(val); return q; };

let server, base;
test.before(async () => { server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());
const call = async (method, path, body, auth = true) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json; try { json = await r.json(); } catch { json = null; }
  return { status: r.status, body: json };
};

// ---------- Item 2 ----------
test('I2 Exam.examType enum', () => {
  const p = Exam.schema.path('examType');
  assert.deepStrictEqual(p.enumValues, ['Regular', 'Arrear', 'Supplementary', 'Re-Exam']);
  assert.strictEqual(p.defaultValue, 'Regular');
  const idx = Exam.schema.indexes().find(([, o]) => o.name === 'exam_unique_active_slot_type');
  assert.ok(idx && idx[0].examType === 1, 'unique index includes examType');
});
test('I2 batch duplicates: Regular+Arrear not dup, 2 Regular dup', () => {
  const b = { date: '2026-12-07', session: 'FN', courseCode: 'cs1', department: 'CSE' };
  assert.deepStrictEqual(H.findDuplicatesInBatch([{ ...b, examType: 'Regular' }, { ...b, examType: 'Arrear' }]), []);
  assert.strictEqual(H.findDuplicatesInBatch([{ ...b, examType: 'Regular' }, { ...b, examType: 'Regular' }]).length, 1);
  assert.strictEqual(H.findDuplicatesInBatch([{ ...b }, { ...b, examType: 'regular' }]).length, 1, 'missing type == Regular');
  assert.notStrictEqual(H.buildExamKey(b.date, 'FN', 'cs1', 'CSE', 'Regular'), H.buildExamKey(b.date, 'FN', 'CS1', 'CSE', 'Arrear'));
  assert.strictEqual(H.normalizeExamType('re exam'), 'Re-Exam');
  assert.strictEqual(H.normalizeExamType('garbage'), 'Regular');
});
test('I2 findDuplicateExam query shape', async () => {
  const qs = []; const orig = Exam.findOne; Exam.findOne = async (q) => { qs.push(q); return null; };
  await H.findDuplicateExam({ date: '2026-12-07', session: 'FN', courseCode: ' cs1 ', department: ' CSE ', examType: 'Regular' });
  await H.findDuplicateExam({ date: '2026-12-07', session: 'FN', courseCode: 'cs1', department: 'CSE', examType: 'Arrear', excludeId: 'X' });
  Exam.findOne = orig;
  assert.deepStrictEqual(qs[0].$or, [{ examType: 'Regular' }, { examType: { $exists: false } }]);
  assert.strictEqual(qs[0].courseCode, 'CS1'); assert.strictEqual(qs[0].department, 'CSE');
  assert.deepStrictEqual(qs[1].$or, [{ examType: 'Arrear' }]); assert.deepStrictEqual(qs[1]._id, { $ne: 'X' });
  assert.deepStrictEqual(qs[1].status, { $ne: 'cancelled' });
});
test('I2 POST /api/exams accepts examType', async () => {
  const origF = Exam.findOne, origS = Exam.prototype.save; let saved, q;
  Exam.findOne = async (qq) => { q = qq; return null; };
  Exam.prototype.save = async function () { saved = this; return this; };
  const r = await call('POST', '/api/exams', { date: '2026-12-07', session: 'FN', courseCode: 'cs1', courseName: 'X', specialization: 'S', department: 'CSE', examType: 'Arrear' });
  Exam.findOne = origF; Exam.prototype.save = origS;
  assert.strictEqual(r.status, 201, JSON.stringify(r.body)); assert.strictEqual(saved.examType, 'Arrear'); assert.strictEqual(r.body.examType, 'Arrear');
  assert.deepStrictEqual(q.$or, [{ examType: 'Arrear' }]);
  // duplicate -> 409
  Exam.findOne = async () => ({ _id: 1 });
  const r2 = await call('POST', '/api/exams', { date: '2026-12-07', session: 'FN', courseCode: 'cs1', courseName: 'X', specialization: 'S', department: 'CSE', examType: 'Regular' });
  Exam.findOne = origF; assert.strictEqual(r2.status, 409);
  const r3 = await call('POST', '/api/exams', { date: '2026-12-07' }, false); assert.strictEqual(r3.status, 401);
});
test('I2 PATCH /api/exams/:id changes examType', async () => {
  const doc = new Exam({ date: new Date('2026-12-07T00:00:00Z'), day: 'Monday', session: 'FN', courseCode: 'CS1', courseName: 'X', specialization: 'S', department: 'CSE', examType: 'Regular' });
  doc.save = async function () { return this; };
  const oFB = Exam.findById, oFO = Exam.findOne; let q;
  Exam.findById = async () => doc; Exam.findOne = async (qq) => { q = qq; return null; };
  const r = await call('PATCH', `/api/exams/${doc._id}`, { examType: 'Supplementary' });
  Exam.findById = oFB; Exam.findOne = oFO;
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.examType, 'Supplementary');
  assert.deepStrictEqual(q.$or, [{ examType: 'Supplementary' }]);
});
test('I2 server.js migration drops exam_unique_active_slot', () => {
  const s = fs.readFileSync(`${B}/server.js`, 'utf8');
  assert.match(s, /dropIndex\('exam_unique_active_slot'\)/);
});

// ---------- Items 6/8 generator ----------
const C = (code, spec, n = 10, extra = {}) => ({ courseCode: code, courseName: `N${code}`, specialization: spec, department: 'CSE', studentCount: n, examType: 'Regular', ...extra });
const sameSpecSameDay = (exams) => { const s = new Set(); for (const e of exams) { if (e.examType !== 'Regular') continue; const k = `${e.specialization}|${e.semester}|${e.date}`; if (s.has(k)) return k; s.add(k); } return null; };

test('G no endDate -> 120-day window', () => {
  const r = generateTimetable([C('A', 'S')], { startDate: '2026-12-07' });
  assert.strictEqual(r.exams.length, 1); assert.ok(r.slotsConsidered > 100);
});
test('G endDate before startDate throws', () => {
  assert.throws(() => generateTimetable([C('A', 'S')], { startDate: '2026-12-07', endDate: '2026-12-01' }), /on or after/);
  assert.throws(() => generateTimetable([C('A', 'S')], { startDate: 'garbage' }), /valid startDate/);
  assert.throws(() => generateTimetable([C('A', 'S')], {}), /valid startDate/);
});
test('G all sessions unchecked', () => {
  // sessions: [] -> what happens?
  let r; let err;
  try { r = generateTimetable([C('A', 'S')], { startDate: '2026-12-07', endDate: '2026-12-10', sessions: [] }); } catch (e) { err = e; }
  console.log('  sessions=[] ->', err ? `throws: ${err.message}` : `schedules ${r.exams.length} in ${r.exams.map((e) => e.session)}`);
  assert.throws(() => generateTimetable([C('A', 'S')], { startDate: '2026-12-07', sessions: ['XX'] }), /FN \/ AN/);
});
test('G holidays, Sundays and Saturdays excluded', () => {
  // 2026-12-05 Sat, 12-06 Sun, 12-07 Mon
  const slots = buildSlots({ startDate: '2026-12-05', endDate: '2026-12-09', sessions: ['FN'], holidays: ['2026-12-08'], excludeSaturdays: true });
  assert.deepStrictEqual(slots.map((s) => s.dayKey), ['2026-12-07', '2026-12-09']);
  const slots2 = buildSlots({ startDate: '2026-12-05', endDate: '2026-12-06', sessions: ['FN'], holidays: [] });
  assert.deepStrictEqual(slots2.map((s) => s.dayKey), ['2026-12-05']);
  const r = generateTimetable([C('A', 'S'), C('B', 'S')], { startDate: '2026-12-05', endDate: '2026-12-09', excludeSaturdays: true, holidays: ['2026-12-08'] });
  assert.deepStrictEqual(r.exams.map((e) => e.date.slice(0, 10)).sort(), ['2026-12-07', '2026-12-09']);
  assert.ok(r.exams.every((e) => e.day === (e.date.startsWith('2026-12-07') ? 'Monday' : 'Wednesday')));
});
test('G tight range many courses one specialization -> unscheduled with reason, never same day', () => {
  const courses = Array.from({ length: 8 }, (_, i) => C(`X${i}`, 'Spec'));
  const r = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-09' });
  assert.strictEqual(r.exams.length, 3); assert.strictEqual(r.unscheduled.length, 5);
  assert.ok(r.unscheduled.every((u) => /No free slot/.test(u.reason)));
  assert.strictEqual(sameSpecSameDay(r.exams), null);
  // case/space variants of specialization treated same group
  const r2 = generateTimetable([C('A', 'Spec'), C('B', ' spec ')], { startDate: '2026-12-07', endDate: '2026-12-07' });
  assert.strictEqual(r2.exams.length, 1);
});
test('G different specializations share slots', () => {
  const r = generateTimetable([C('A', 'S1'), C('B', 'S2')], { startDate: '2026-12-07', endDate: '2026-12-07', sessions: ['FN'] });
  assert.strictEqual(r.exams.length, 2);
});
test('G minGapDays', () => {
  const r = generateTimetable([C('A', 'S'), C('B', 'S'), C('C', 'S')], { startDate: '2026-12-07', endDate: '2026-12-31', minGapDays: 3 });
  const days = r.exams.map((e) => new Date(e.date).getTime() / 864e5).sort((a, b) => a - b);
  for (let i = 1; i < days.length; i += 1) assert.ok(days[i] - days[i - 1] >= 3, `gap ${days[i] - days[i - 1]}`);
  const r0 = generateTimetable([C('A', 'S'), C('B', 'S')], { startDate: '2026-12-07', endDate: '2026-12-07', minGapDays: 0 });
  assert.strictEqual(r0.exams.length, 1, 'minGapDays 0 is clamped to 1 (never same day)');
});
test('G maxStudentsPerSlot', () => {
  const r = generateTimetable([C('A', 'S1', 60), C('B', 'S2', 60), C('C', 'S3', 200)], { startDate: '2026-12-07', endDate: '2026-12-07', maxStudentsPerSlot: 100 });
  const load = {}; r.exams.forEach((e) => { const k = e.date + e.session; load[k] = (load[k] || 0) + e.studentCount; });
  assert.ok(Object.values(load).every((v) => v <= 100), JSON.stringify(load));
  assert.strictEqual(r.exams.length, 2);
  assert.match(r.unscheduled.find((u) => u.courseCode === 'C').reason, /Needs 200 seats/);
});
test('G arrear placed with its regular paper', () => {
  const courses = [C('A', 'S', 10, { examType: 'Arrear' }), C('A', 'S'), C('B', 'S')];
  const r = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-31' });
  const reg = r.exams.find((e) => e.courseCode === 'A' && e.examType === 'Regular');
  const arr = r.exams.find((e) => e.courseCode === 'A' && e.examType === 'Arrear');
  assert.ok(reg && arr); assert.strictEqual(reg.date, arr.date); assert.strictEqual(reg.session, arr.session);
  assert.deepStrictEqual(H.findDuplicatesInBatch(r.exams.map((e) => ({ ...e, department: e.department }))), []);
  // arrearWithRegular=false -> separate placement
  const r2 = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-31', arrearWithRegular: false });
  const a2 = r2.exams.find((e) => e.examType === 'Arrear'); const g2 = r2.exams.find((e) => e.courseCode === 'A' && e.examType === 'Regular');
  assert.notStrictEqual(a2.date, g2.date);
  // arrear anchored to existing regular exam (item 8)
  const r3 = generateTimetable([C('A', 'S', 5, { examType: 'Arrear' })], { startDate: '2026-12-07', existingExams: [{ date: new Date('2026-12-20T00:00:00Z'), session: 'AN', courseCode: 'a', specialization: 'S', examType: 'Regular' }] });
  assert.strictEqual(r3.exams[0].date.slice(0, 10), '2026-12-20'); assert.strictEqual(r3.exams[0].session, 'AN');
});
test('G existing exams block same specialization day (item 8)', () => {
  const existing = [{ date: new Date('2026-12-07T00:00:00Z'), session: 'FN', courseCode: 'OLD', specialization: 'S', examType: 'Regular', status: 'active' }];
  const r = generateTimetable([C('NEW', 'S')], { startDate: '2026-12-07', endDate: '2026-12-31', existingExams: existing });
  assert.notStrictEqual(r.exams[0].date.slice(0, 10), '2026-12-07');
  // cancelled existing exams are ignored
  const r2 = generateTimetable([C('NEW', 'S')], { startDate: '2026-12-07', existingExams: [{ ...existing[0], status: 'cancelled' }] });
  assert.strictEqual(r2.exams[0].date.slice(0, 10), '2026-12-07');
});
test('G existing exams block when course has a semester (Exam has no semester field)', () => {
  const existing = [{ date: new Date('2026-12-07T00:00:00Z'), session: 'FN', courseCode: 'OLD', specialization: 'S', examType: 'Regular', status: 'active' }];
  const r = generateTimetable([C('NEW', 'S', 10, { semester: '3' })], { startDate: '2026-12-07', endDate: '2026-12-31', existingExams: existing });
  assert.notStrictEqual(r.exams[0].date.slice(0, 10), '2026-12-07', `placed on ${r.exams[0].date} same day as existing exam of same specialization`);
});
test('G month/year boundary + UTC midnight', () => {
  const courses = Array.from({ length: 6 }, (_, i) => C(`Y${i}`, 'S'));
  const r = generateTimetable(courses, { startDate: '2026-12-29', endDate: '2027-01-08', holidays: ['2027-01-01'] });
  const keys = r.exams.map((e) => e.date);
  assert.deepStrictEqual(keys.map((k) => k.slice(0, 10)), ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-02', '2027-01-04', '2027-01-05']);
  assert.ok(keys.every((k) => k.endsWith('T00:00:00.000Z')));
  const feb = generateTimetable([C('A', 'S'), C('B', 'S')], { startDate: '2028-02-28', endDate: '2028-03-01' });
  assert.deepStrictEqual(feb.exams.map((e) => e.date.slice(0, 10)), ['2028-02-28', '2028-02-29']);
});
test('G timezone: run in non-UTC TZ via child process', () => {
  const { execFileSync } = require('child_process');
  const code = `const {generateTimetable}=require('${B}/utils/timetableGenerator');const r=generateTimetable([{courseCode:'A',specialization:'S'},{courseCode:'B',specialization:'S'}],{startDate:'2026-12-05',endDate:'2026-12-08',holidays:['2026-12-07']});console.log(JSON.stringify(r.exams.map(e=>[e.date,e.day])))`;
  for (const tz of ['Asia/Kolkata', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    const out = JSON.parse(execFileSync('node', ['-e', code], { env: { ...process.env, TZ: tz } }).toString());
    assert.deepStrictEqual(out, [['2026-12-05T00:00:00.000Z', 'Saturday'], ['2026-12-08T00:00:00.000Z', 'Tuesday']], tz);
  }
});
test('G empty course list', () => {
  const r = generateTimetable([], { startDate: '2026-12-07' });
  assert.deepStrictEqual(r.exams, []);
});
test('G needsReview flag when no department', () => {
  const r = generateTimetable([{ courseCode: 'A', courseName: 'x', specialization: 'S' }], { startDate: '2026-12-07' });
  assert.strictEqual(r.exams[0].needsReview, true); assert.strictEqual(r.exams[0].department, '');
  assert.strictEqual(r.exams[0].specialization, 'S');
  const r2 = generateTimetable([{ courseCode: 'A', courseName: 'x' }], { startDate: '2026-12-07' });
  assert.strictEqual(r2.exams[0].specialization, 'General');
});

// ---------- POST /api/exams/auto-generate ----------
const courseDocs = [
  { courseCode: 'CS1', courseName: 'One', specialization: 'CSE', department: 'CSE', studentCount: 40, type: 'Regular' },
  { courseCode: 'CS1', courseName: 'One', specialization: 'CSE', department: 'CSE', studentCount: 5, type: 'Arrear' },
  { courseCode: 'CS2', courseName: 'Two', specialization: 'CSE', department: 'CSE', studentCount: 30, type: 'Regular' },
  { courseCode: 'CS3', courseName: 'Three', specialization: 'CSE', department: 'CSE', studentCount: 30, type: 'Regular' },
];
test('API auto-generate onlyUnscheduled skips courses with exams', async () => {
  const oC = Course.find, oE = Exam.find; let examQ;
  Course.find = () => chain(courseDocs);
  Exam.find = (q) => { examQ = q; return chain([{ date: new Date('2026-12-07T00:00:00Z'), session: 'FN', courseCode: 'CS2', specialization: 'CSE', examType: 'Regular', department: 'CSE' }]); };
  const r = await call('POST', '/api/exams/auto-generate', { startDate: '2026-12-07', endDate: '2026-12-20' });
  Course.find = oC; Exam.find = oE;
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.deepStrictEqual(r.body.alreadyScheduled, ['CS2']); assert.strictEqual(r.body.commitMode, 'append');
  assert.ok(!r.body.sessions.some((e) => e.courseCode === 'CS2'));
  assert.ok(!r.body.sessions.some((e) => e.date.startsWith('2026-12-07')), 'existing CSE day 12-07 blocked');
  const reg = r.body.sessions.find((e) => e.courseCode === 'CS1' && e.examType === 'Regular'); const arr = r.body.sessions.find((e) => e.courseCode === 'CS1' && e.examType === 'Arrear');
  assert.ok(reg && arr && reg.date === arr.date && reg.session === arr.session);
  assert.deepStrictEqual(examQ, { status: { $ne: 'cancelled' } });
});
test('API auto-generate onlyUnscheduled=false -> replace, examTypes filter, courseCodes filter', async () => {
  const oC = Course.find, oE = Exam.find;
  Course.find = () => chain(courseDocs); Exam.find = () => chain([{ date: new Date('2026-12-07T00:00:00Z'), session: 'FN', courseCode: 'CS2', specialization: 'CSE' }]);
  const r = await call('POST', '/api/exams/auto-generate', { startDate: '2026-12-07', endDate: '2026-12-20', onlyUnscheduled: false, examTypes: ['Regular'], courseCodes: ['cs1', 'cs2'] });
  const all = await call('POST', '/api/exams/auto-generate', { startDate: '2026-12-07', onlyUnscheduled: true, courseCodes: ['CS2'] });
  const bad = await call('POST', '/api/exams/auto-generate', { startDate: '2026-12-07', endDate: '2026-12-01' });
  const comb = await call('POST', '/api/exams/auto-generate', { startDate: '2026-12-07', courseSource: 'combined' });
  Course.find = oC; Exam.find = oE;
  assert.strictEqual(r.body.commitMode, 'replace'); assert.deepStrictEqual(r.body.sessions.map((e) => e.courseCode).sort(), ['CS1', 'CS2']);
  assert.ok(r.body.sessions.every((e) => e.examType === 'Regular'));
  assert.strictEqual(all.status, 400); assert.match(all.body.error, /already has an exam/);
  assert.strictEqual(bad.status, 400); assert.match(bad.body.error, /on or after/);
  assert.strictEqual(comb.status, 503, JSON.stringify(comb.body));
});

// ---------- commit modes ----------
const toCommit = [
  { date: '2026-12-08T00:00:00.000Z', session: 'FN', courseCode: 'CS1', courseName: 'One', specialization: 'CSE', department: 'CSE', examType: 'Regular', source: 'auto-generated' },
  { date: '2026-12-08T00:00:00.000Z', session: 'FN', courseCode: 'CS1', courseName: 'One', specialization: 'CSE', department: 'CSE', examType: 'Arrear', source: 'auto-generated' },
  { date: '2026-12-09T00:00:00.000Z', session: 'FN', courseCode: 'CS3', courseName: 'Three', specialization: 'CSE', department: 'CSE', examType: 'Regular', source: 'auto-generated' },
];
test('API commit append: no deleteMany, skips existing duplicates', async () => {
  const oD = Exam.deleteMany, oI = Exam.insertMany, oF = Exam.find; let deleted = false, inserted;
  Exam.deleteMany = async () => { deleted = true; }; Exam.insertMany = async (d) => { inserted = d; return d; };
  Exam.find = () => chain([{ date: new Date('2026-12-08T00:00:00Z'), session: 'FN', courseCode: 'CS1', department: 'CSE' /* no examType => Regular */ }]);
  const r = await call('POST', '/api/exams/upload/commit', { sessions: toCommit, mode: 'append' });
  Exam.deleteMany = oD; Exam.insertMany = oI; Exam.find = oF;
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(deleted, false);
  assert.strictEqual(r.body.skippedExisting, 1); assert.strictEqual(r.body.count, 2);
  assert.deepStrictEqual(inserted.map((e) => `${e.courseCode}/${e.examType}/${e.source}`), ['CS1/Arrear/auto-generated', 'CS3/Regular/auto-generated']);
});
test('API commit replace: deleteMany then insert all; batch dup 409', async () => {
  const oD = Exam.deleteMany, oI = Exam.insertMany, oF = Exam.find; let deleted, inserted, findCalled = false;
  Exam.deleteMany = async (q) => { deleted = q; }; Exam.insertMany = async (d) => { inserted = d; return d; }; Exam.find = () => { findCalled = true; return chain([]); };
  const r = await call('POST', '/api/exams/upload/commit', { sessions: toCommit, mode: 'replace' });
  const r0 = await call('POST', '/api/exams/upload/commit', { sessions: toCommit });
  const dup = await call('POST', '/api/exams/upload/commit', { sessions: [toCommit[0], toCommit[0]], mode: 'append' });
  const nodept = await call('POST', '/api/exams/upload/commit', { sessions: [{ ...toCommit[0], department: '' }], mode: 'append' });
  Exam.deleteMany = oD; Exam.insertMany = oI; Exam.find = oF;
  assert.strictEqual(r.status, 200); assert.deepStrictEqual(deleted, {}); assert.strictEqual(inserted.length, 3); assert.strictEqual(r.body.mode, 'replace');
  assert.strictEqual(r0.body.mode, 'replace', 'default mode is replace'); assert.strictEqual(findCalled, false);
  assert.strictEqual(dup.status, 409); assert.strictEqual(nodept.status, 400);
});

// ---------- Item 5 combinedDb ----------
test('I5 mapCourse with custom field map', () => {
  process.env.COMBINED_COURSE_FIELDS = JSON.stringify({ courseCode: 'course_code', courseName: 'title', specialization: 'programme', department: 'dept', semester: 'sem', studentCount: 'strength', type: 'category', college: 'meta.campus' });
  const cfg = combinedDb.getConfig(); delete process.env.COMBINED_COURSE_FIELDS;
  const m = combinedDb.mapCourse({ course_code: ' cs101 ', title: ' Algo ', programme: 'ME CSE', dept: 'CSE', sem: 3, strength: '45', category: 'ARREAR', meta: { campus: 'mit chromepet' } }, cfg.fields);
  assert.deepStrictEqual(m, { courseCode: 'CS101', courseName: 'Algo', specialization: 'ME CSE', department: 'CSE', semester: '3', studentCount: 45, type: 'Arrear', college: 'MIT' });
  assert.strictEqual(combinedDb.mapCourse({ title: 'x' }, cfg.fields), null);
  const d = combinedDb.mapCourse({ courseCode: 'a', studentCount: -5 });
  assert.strictEqual(d.studentCount, 0); assert.strictEqual(d.type, 'Regular'); assert.strictEqual(d.college, 'CEG');
  process.env.COMBINED_COURSE_FIELDS = '{bad'; const c2 = combinedDb.getConfig(); delete process.env.COMBINED_COURSE_FIELDS;
  assert.strictEqual(c2.fields.courseCode, 'courseCode');
});
test('I5 isConfigured false / fetch 503 when unset', async () => {
  assert.strictEqual(combinedDb.isConfigured(), false);
  await assert.rejects(combinedDb.fetchCombinedCourses(), (e) => e.statusCode === 503);
});
test('I5 GET /api/courses/combined/status', async () => {
  const r = await call('GET', '/api/courses/combined/status');
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.configured, false); assert.strictEqual(r.body.collection, 'courses');
  const g = await call('GET', '/api/courses/combined'); assert.strictEqual(g.status, 503);
  const s = await call('POST', '/api/courses/sync-combined'); assert.strictEqual(s.status, 503);
  const u = await call('GET', '/api/courses/combined/status', null, false); assert.strictEqual(u.status, 401);
});
test('I5 POST /api/courses/sync-combined with stubs', async () => {
  const oF = combinedDb.fetchCombinedCourses, oB = Course.bulkWrite; let ops;
  combinedDb.fetchCombinedCourses = async () => [{ courseCode: 'CS1', courseName: 'A', type: 'Regular', college: 'CEG', studentCount: 3 }, { courseCode: 'CS2', courseName: 'B', type: 'Arrear', college: 'MIT', studentCount: 1 }];
  Course.bulkWrite = async (o) => { ops = o; return { upsertedCount: 1, modifiedCount: 1 }; };
  const r = await call('POST', '/api/courses/sync-combined');
  combinedDb.fetchCombinedCourses = async () => [];
  const r0 = await call('POST', '/api/courses/sync-combined');
  combinedDb.fetchCombinedCourses = oF; Course.bulkWrite = oB;
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.deepStrictEqual([r.body.fetched, r.body.inserted, r.body.updated], [2, 1, 1]);
  assert.strictEqual(ops[0].updateOne.upsert, true); assert.deepStrictEqual(ops[0].updateOne.filter, { courseCode: 'CS1' });
  assert.strictEqual(ops[0].updateOne.update.$set.source, 'combined-db');
  assert.strictEqual(r0.status, 200); assert.strictEqual(r0.body.fetched, 0);
});
test('I5 Course schema: synced Course.type only Regular/Arrear; course "CS1" Regular+Arrear unique conflict', () => {
  // Course.courseCode unique: sync upserts by courseCode -> a Regular and an Arrear row with same code collapse
  assert.strictEqual(Course.schema.path('courseCode').options.unique, true);
});
