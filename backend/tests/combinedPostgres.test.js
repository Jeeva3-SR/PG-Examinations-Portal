// Item 5 against the timetable module's PostgreSQL tables (dev/timetable-postgres/schema.sql +
// sample.sql), run on pg-mem — the same database `npm run serve:memory` uses.
const test = require('node:test');
const assert = require('node:assert');
const combinedDb = require('../utils/combinedDb');
const { createDemoPool } = require('../dev/timetable-postgres/demoPool');

const ENV_KEYS = ['COMBINED_ACADEMIC_YEAR', 'COMBINED_PROGRAM_LEVEL', 'COMBINED_COURSES_SQL', 'DEPARTMENT_NAME'];
const clearEnv = () => ENV_KEYS.forEach((k) => delete process.env[k]);
const fetchAll = () => combinedDb.fetchFromPostgres({}, { client: createDemoPool() });
const SPEC = {
  CSE: 'M.E. Computer Science and Engineering',
  BDA: 'M.E. Computer Science and Engineering (Big Data Analytics)',
  SE: 'M.E. Software Engineering',
};

test('reads the current term\'s PG courses from the sample timetable database', async () => {
  clearEnv();
  const byCode = Object.fromEntries((await fetchAll()).map((c) => [c.courseCode, c]));
  assert.deepStrictEqual(Object.keys(byCode).sort(),
    ['BD4151', 'CP4151', 'CP4152', 'CP4351', 'CP4352', 'MA4151', 'SE4151', 'SE4152']);
  // placeholder PEC-01, UG CS3401, last year's CP4099 are skipped
  assert.strictEqual(byCode.CP4151.courseName, 'Advanced Data Structures and Algorithms');
  assert.strictEqual(byCode.CP4151.specialization, `${SPEC.CSE} / ${SPEC.BDA}`);
  assert.strictEqual(byCode.CP4151.studentCount, 11 + 8);       // dropped student not counted
  assert.strictEqual(byCode.MA4151.studentCount, 11 + 8 + 9);   // shared by three programmes
  assert.strictEqual(byCode.BD4151.studentCount, 8);            // inactive duplicate not added
  assert.strictEqual(byCode.SE4151.specialization, SPEC.SE);
  assert.strictEqual(byCode.SE4151.department, 'Computer Science and Engineering');
  assert.strictEqual(byCode.CP4351.semester, '3');
  assert.strictEqual(byCode.CP4351.studentCount, 10);
  assert.strictEqual(byCode.CP4151.department, 'Computer Science and Engineering');
  assert.strictEqual(byCode.CP4151.type, 'Regular');
});

test('department comes from DEPARTMENT_NAME when set', async () => {
  clearEnv();
  process.env.DEPARTMENT_NAME = 'Department of Computer Science and Engineering';
  const courses = await fetchAll();
  assert.ok(courses.every((c) => c.department === 'Department of Computer Science and Engineering'));
  clearEnv();
});

test('academic year and level overrides', async () => {
  clearEnv();
  process.env.COMBINED_ACADEMIC_YEAR = '2025-26';
  assert.deepStrictEqual((await fetchAll()).map((c) => c.courseCode), ['CP4099']);
  clearEnv();
  process.env.COMBINED_PROGRAM_LEVEL = 'ALL';
  assert.ok((await fetchAll()).some((c) => c.courseCode === 'CS3401'));
  process.env.COMBINED_PROGRAM_LEVEL = 'UG';
  assert.deepStrictEqual((await fetchAll()).map((c) => c.courseCode), ['CS3401']);
  clearEnv();
});

test('custom SQL override', async () => {
  clearEnv();
  process.env.COMBINED_COURSES_SQL = `SELECT course_code AS "courseCode", title AS "courseName", 7 AS "studentCount"
    FROM main_app_course WHERE is_placeholder = false AND course_code LIKE 'SE%'`;
  const courses = await fetchAll();
  assert.deepStrictEqual(courses.map((c) => c.courseCode).sort(), ['SE4151', 'SE4152']);
  assert.strictEqual(courses[0].studentCount, 7);
  clearEnv();
});

test('a query error is reported as 502, not a crash', async () => {
  clearEnv();
  process.env.COMBINED_COURSES_SQL = 'SELECT * FROM no_such_table';
  await assert.rejects(fetchAll(), (err) => err.statusCode === 502 && /no_such_table/.test(err.message));
  clearEnv();
});

test('programme labels', () => {
  assert.strictEqual(combinedDb.programmeLabel({ degree: 'ME', programName: 'Software Engineering' }), 'M.E. Software Engineering');
  assert.strictEqual(combinedDb.programmeLabel({ degree: 'MTECH', programName: 'IT', programSpecialization: 'AI' }), 'M.Tech. IT (AI)');
  assert.strictEqual(combinedDb.programmeLabel({ specialization: 'Given' }), 'Given');
});

test('isConfigured honours COMBINED_PG_URL', () => {
  const prev = process.env.COMBINED_PG_URL;
  process.env.COMBINED_PG_URL = 'postgres://u:p@localhost:5432/db';
  assert.strictEqual(combinedDb.isConfigured(), true);
  if (prev === undefined) delete process.env.COMBINED_PG_URL; else process.env.COMBINED_PG_URL = prev;
});

test('auto-generate keeps a shared course off the days of every programme that takes it', async () => {
  clearEnv();
  const { generateTimetable } = require('../utils/timetableGenerator');
  const courses = (await fetchAll()).map((c) => ({ ...c, examType: 'Regular' }));
  const { exams: scheduled, unscheduled } = generateTimetable(courses, { startDate: '2027-01-04', endDate: '2027-01-30' });
  assert.strictEqual(unscheduled.length, 0);
  const daysOf = (label) => scheduled
    .filter((e) => e.specialization.split(' / ').includes(label))
    .map((e) => e.date.slice(0, 10));
  for (const label of Object.values(SPEC)) {
    const days = daysOf(label);
    assert.strictEqual(new Set(days).size, days.length, `${label} has two exams on one day: ${days}`);
  }
});
