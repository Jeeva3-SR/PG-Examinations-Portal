const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateTimetable, buildSlots } = require('../utils/timetableGenerator');
const { mapStudentsToSeats, allocateAcrossRooms, capacityFor } = require('../utils/seatMappingEngine');
const { decideRanks } = require('../utils/coordinatorRanks');
const { mapCourse } = require('../utils/combinedDb');
const { normalizeBookings } = require('../utils/roomBooking');
const { buildEvaluationRows, buildInvigilationRows, buildLetterText, makeRefNo } = require('../utils/acoeLetters');

// ---------- Items 6 & 8: timetable generator ----------
test('buildSlots skips Sundays and holidays', () => {
  // 2026-12-05 is a Saturday, 12-06 Sunday
  const slots = buildSlots({ startDate: '2026-12-05', endDate: '2026-12-08', sessions: ['FN'], holidays: ['2026-12-07'] });
  assert.deepEqual(slots.map((s) => s.dayKey), ['2026-12-05', '2026-12-08']);
});

test('generator never puts two exams of the same specialization on the same day', () => {
  const courses = ['A1', 'A2', 'A3'].map((code) => ({ courseCode: code, courseName: code, specialization: 'CSE', department: 'CSE', studentCount: 30 }));
  const { exams, unscheduled } = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-12' });
  assert.equal(unscheduled.length, 0);
  assert.equal(new Set(exams.map((e) => e.date)).size, 3);
});

test('generator honours minGapDays and different specializations can share a day', () => {
  const courses = [
    { courseCode: 'A1', courseName: 'a', specialization: 'CSE' },
    { courseCode: 'A2', courseName: 'b', specialization: 'CSE' },
    { courseCode: 'B1', courseName: 'c', specialization: 'SE' },
  ];
  const { exams } = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-20', minGapDays: 2, defaultDepartment: 'CSE' });
  const cse = exams.filter((e) => e.specialization === 'CSE').map((e) => e.date.slice(0, 10)).sort();
  const gap = (new Date(cse[1]) - new Date(cse[0])) / 86400000;
  assert.ok(gap >= 2, `gap was ${gap}`);
  assert.equal(exams.find((e) => e.courseCode === 'B1').date.slice(0, 10), '2026-12-07');
});

test('arrear paper is placed in the same slot as the regular paper of the same course', () => {
  const courses = [
    { courseCode: 'CP3351', courseName: 'DWM', specialization: 'CSE', examType: 'Regular' },
    { courseCode: 'CP3351', courseName: 'DWM', specialization: 'CSE (Arrear)', examType: 'Arrear' },
  ];
  const { exams } = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-10', defaultDepartment: 'CSE' });
  assert.equal(exams.length, 2);
  assert.equal(exams[0].date, exams[1].date);
  assert.equal(exams[0].session, exams[1].session);
});

test('generator respects existing exams (fill in unscheduled courses only)', () => {
  const existing = [{ date: '2026-12-07', session: 'FN', courseCode: 'OLD1', specialization: 'CSE', studentCount: 10 }];
  const { exams } = generateTimetable([{ courseCode: 'NEW1', courseName: 'n', specialization: 'CSE' }], {
    startDate: '2026-12-07', endDate: '2026-12-10', existingExams: existing, defaultDepartment: 'CSE',
  });
  assert.notEqual(exams[0].date.slice(0, 10), '2026-12-07');
});

test('generator reports courses that cannot fit', () => {
  const courses = ['A', 'B', 'C'].map((c) => ({ courseCode: c, courseName: c, specialization: 'CSE' }));
  const { exams, unscheduled } = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-08' });
  assert.equal(exams.length, 2);
  assert.equal(unscheduled.length, 1);
});

test('maxStudentsPerSlot caps a slot', () => {
  const courses = [
    { courseCode: 'A', courseName: 'a', specialization: 'X', studentCount: 60 },
    { courseCode: 'B', courseName: 'b', specialization: 'Y', studentCount: 60 },
  ];
  const { exams } = generateTimetable(courses, { startDate: '2026-12-07', endDate: '2026-12-07', sessions: ['FN', 'AN'], maxStudentsPerSlot: 100 });
  assert.equal(exams.length, 2);
  assert.notEqual(exams[0].session, exams[1].session);
});

// ---------- Items 11, 12, 13: seat mapping ----------
const benchRoom = () => {
  const els = [];
  for (let b = 0; b < 4; b += 1) {
    els.push({ id: `b${b}l`, type: 'Bench', status: 'Available', label: `${b * 2 + 1}`, x: 0, y: b, benchId: `bench${b}` });
    els.push({ id: `b${b}r`, type: 'Bench', status: 'Available', label: `${b * 2 + 2}`, x: 1, y: b, benchId: `bench${b}` });
  }
  return els;
};
const students = (n, cat = 'CEG Regular', prefix = 'R') => Array.from({ length: n }, (_, i) => ({ regNo: `${prefix}${String(n - i).padStart(3, '0')}`, name: `S${i}`, category: cat }));

test('one-student-per-bench never uses the second seat of a bench', () => {
  const assigned = mapStudentsToSeats(students(8), benchRoom(), 8, { strategy: 'one-student-per-bench' });
  assert.equal(assigned.length, 4);
  assert.equal(new Set(assigned.map((s) => s.seatId.slice(0, 2))).size, 4);
  assert.equal(capacityFor(benchRoom(), 'one-student-per-bench'), 4);
});

test('two-students-per-bench uses every seat', () => {
  assert.equal(mapStudentsToSeats(students(8), benchRoom(), 8, { strategy: 'two-students-per-bench' }).length, 8);
});

test('serial-lab follows system number order', () => {
  const lab = ['S10', 'S2', 'S1'].map((label, i) => ({ id: label, type: 'Seat', status: 'Available', label, x: i, y: 0 }));
  const assigned = mapStudentsToSeats(students(3), lab, 3, { strategy: 'serial-lab' });
  assert.deepEqual(assigned.map((s) => s.seatNo), ['S1', 'S2', 'S10']);
});

test('students are seated in register-number order', () => {
  const assigned = mapStudentsToSeats(students(3), [], 3, { strategy: 'round-robin' });
  assert.deepEqual(assigned.map((s) => s.regNo), ['R001', 'R002', 'R003']);
});

test('spread leaves gaps when there are fewer students than seats', () => {
  const assigned = mapStudentsToSeats(students(2), benchRoom(), 8, { strategy: 'spread' });
  assert.equal(assigned.length, 2);
  const rows = assigned.map((s) => Number(s.seatId[1]));
  assert.ok(Math.abs(rows[1] - rows[0]) >= 2, 'students should not sit in adjacent rows');
  assert.ok(assigned.every((s) => s.seatId.endsWith('l')), 'one per bench while space allows');
});

test('seats already used by another course are skipped', () => {
  const assigned = mapStudentsToSeats(students(3), [], 5, { occupiedSeats: ['1', '2'] });
  assert.deepEqual(assigned.map((s) => s.seatNo), ['3', '4', '5']);
});

test('allocateAcrossRooms seats every student exactly once across rooms (old slicing bug)', () => {
  const list = [...students(5, 'CEG Regular', 'C'), ...students(5, 'MIT Regular', 'M')];
  const { arrangements, unplaced } = allocateAcrossRooms(list, [
    { name: 'R1', capacity: 4, layoutElements: [] },
    { name: 'R2', capacity: 4, layoutElements: [] },
    { name: 'R3', capacity: 4, layoutElements: [] },
  ]);
  const seated = arrangements.flatMap((a) => a.students.map((s) => s.regNo));
  assert.equal(seated.length, 10);
  assert.equal(new Set(seated).size, 10);
  assert.equal(unplaced.length, 0);
});

test('allocateAcrossRooms reports students who do not fit', () => {
  const { unplaced } = allocateAcrossRooms(students(5), [{ name: 'R1', capacity: 3, layoutElements: [] }]);
  assert.equal(unplaced.length, 2);
});

// ---------- 3.1: chief / assistant coordinators ----------
test('decideRanks keeps one chief and makes the rest assistants', () => {
  const ranks = decideRanks([
    { facultyId: 'F2', assignedAt: '2026-02-01' },
    { facultyId: 'F1', assignedAt: '2026-01-01' },
    { facultyId: 'F3', assignedAt: '2026-03-01' },
  ]);
  assert.equal(ranks.get('F1'), 'chief');
  assert.equal(ranks.get('F2'), 'assistant');
  assert.equal(ranks.get('F3'), 'assistant');
});

test('decideRanks keeps the existing chief and honours a promotion', () => {
  const list = [{ facultyId: 'F1', coordinatorRank: 'assistant' }, { facultyId: 'F2', coordinatorRank: 'chief' }];
  assert.equal(decideRanks(list).get('F2'), 'chief');
  assert.equal(decideRanks(list, 'F1').get('F1'), 'chief');
  assert.equal(decideRanks(list, 'F1').get('F2'), 'assistant');
});

// ---------- Item 5 & 10 adapters ----------
test('mapCourse maps combined-DB fields', () => {
  const course = mapCourse({ code: 'cp3351', title: 'DWM', strength: '45', category: 'arrear', campus: 'mit' },
    { courseCode: 'code', courseName: 'title', studentCount: 'strength', type: 'category', college: 'campus' });
  assert.deepEqual([course.courseCode, course.studentCount, course.type, course.college], ['CP3351', 45, 'Arrear', 'MIT']);
  assert.equal(mapCourse({}, {}), null);
});

test('normalizeBookings accepts different response shapes and drops cancelled', () => {
  const list = normalizeBookings({ bookings: [{ room: '101', status: 'booked' }, { roomNo: '102', status: 'cancelled' }] });
  assert.deepEqual(list.map((b) => b.roomNumber), ['101']);
});

// ---------- Item 15: ACoE letters ----------
test('evaluation letter rows use QP setters and fall back to course teachers', () => {
  const rows = buildEvaluationRows({
    exams: [
      { date: '2026-12-07', session: 'FN', courseCode: 'CP1', courseName: 'One', examType: 'Regular' },
      { date: '2026-12-08', session: 'AN', courseCode: 'CP2', courseName: 'Two', examType: 'Arrear' },
    ],
    qpOrders: [{ courseCode: 'CP1', type: 'regular', facultyId: 'F1', facultyName: 'Dr A', status: 'Approved' }],
    subjectAssignments: [{ courseCode: 'CP2', facultyId: 'F2', facultyName: 'Dr B' }],
    studentInputs: [{ courseCode: 'CP2', totalRegular: 30, totalArrear: 4 }],
  });
  assert.equal(rows[0].evaluators[0].facultyName, 'Dr A');
  assert.equal(rows[1].evaluators[0].facultyName, 'Dr B');
  assert.equal(rows[1].scripts, 4);
  const text = buildLetterText({ type: 'evaluation', rows, refNo: 'X/1', signer: { name: 'Dr C', designation: 'Coordinator' } });
  assert.match(text, /Additional Controller of Examinations/);
  assert.match(text, /Nomination of evaluators/);
  assert.match(text, /Dr C/);
});

test('invigilation letter lists duties with candidate counts', () => {
  const rows = buildInvigilationRows({
    duties: [{ date: '2026-12-07', session: 'FN', room: '101', facultyId: 'F1', facultyName: 'Dr A' }],
    seatings: [{ date: '2026-12-07T00:00:00.000Z', session: 'FN', roomNumber: '101', courseCode: 'CP1', students: [{}, {}] }],
  });
  assert.equal(rows[0].candidates, 2);
  const text = buildLetterText({ type: 'invigilation', rows, refNo: 'X/2' });
  assert.match(text, /Invigilation duty allotment/);
  assert.match(makeRefNo('invigilation', 4, new Date('2026-12-04')), /INV\/2026\/005$/);
});

test('one-student-per-bench also skips benches used by another course in the slot', () => {
  const layout = [
    { id: 'a1', type: 'Bench', status: 'Available', label: '1', x: 0, y: 0, benchId: 'b1' },
    { id: 'a2', type: 'Bench', status: 'Available', label: '2', x: 1, y: 0, benchId: 'b1' },
    { id: 'c1', type: 'Bench', status: 'Available', label: '3', x: 0, y: 1, benchId: 'b2' },
    { id: 'c2', type: 'Bench', status: 'Available', label: '4', x: 1, y: 1, benchId: 'b2' },
  ];
  const assigned = mapStudentsToSeats(students(2), layout, 4, { strategy: 'one-student-per-bench', occupiedSeats: ['1'] });
  assert.deepEqual(assigned.map((s) => s.seatId), ['c1']);
  assert.equal(capacityFor(layout, 'one-student-per-bench', 4, ['1']), 1);
});

test('spread uses empty benches before benches shared with another course', () => {
  const layout = [];
  for (let b = 0; b < 3; b += 1) {
    layout.push({ id: `b${b}l`, type: 'Bench', status: 'Available', label: `${b * 2 + 1}`, x: 0, y: b, benchId: `bench${b}` });
    layout.push({ id: `b${b}r`, type: 'Bench', status: 'Available', label: `${b * 2 + 2}`, x: 1, y: b, benchId: `bench${b}` });
  }
  // seat 1 (bench0) is taken by another course
  const assigned = mapStudentsToSeats(students(2), layout, 6, { strategy: 'spread', occupiedSeats: ['1'] });
  assert.ok(assigned.every((s) => !s.seatId.startsWith('b0')), 'should not sit next to the other course while empty benches exist');
});
