// Item 5 with the timetable module's PostgreSQL schema (main_app_* tables), run on pg-mem.
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const combinedDb = require('../utils/combinedDb');

function buildDb() {
  const db = newDb();
  db.public.none(`
    CREATE TABLE main_app_academicyear (id BIGINT PRIMARY KEY, year VARCHAR(10));
    CREATE TABLE main_app_semester (id BIGINT PRIMARY KEY, academic_year_id INT, semester_number INT, start_date DATE, end_date DATE);
    CREATE TABLE main_app_program (id BIGINT PRIMARY KEY, code VARCHAR(20), name VARCHAR(200), degree VARCHAR(10), level VARCHAR(5), specialization VARCHAR(200));
    CREATE TABLE main_app_programbatch (id BIGINT PRIMARY KEY, academic_year_id INT, program_id INT, year_of_study INT, batch_name VARCHAR(10), capacity INT, is_active BOOLEAN);
    CREATE TABLE main_app_course (course_code VARCHAR(10) PRIMARY KEY, title VARCHAR(200), is_placeholder BOOLEAN);
    CREATE TABLE main_app_course_assignment (id BIGINT PRIMARY KEY, course_id VARCHAR(10), faculty_id INT, batch_id INT, academic_year_id INT, semester_id INT, is_active BOOLEAN);
    CREATE TABLE main_app_admissionbatch (id BIGINT PRIMARY KEY, program_id INT, admission_year INT);
    CREATE TABLE main_app_student_profile (id BIGINT PRIMARY KEY, register_no VARCHAR(10), admission_batch_id INT, batch_label VARCHAR(10), status VARCHAR(15), current_sem INT);
  `);
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const start = iso(new Date(today.getTime() - 100 * 864e5));
  const end = iso(new Date(today.getTime() + 20 * 864e5));
  db.public.none(`
    INSERT INTO main_app_academicyear VALUES (5, '2026-27'), (4, '2025-26');
    INSERT INTO main_app_semester VALUES (8, 5, 1, '${start}', '${end}'), (3, 4, 1, '2025-07-01', '2025-11-30');
    INSERT INTO main_app_program VALUES
      (6, 'MECSE', 'Computer Science and Engineering', 'ME', 'PG', NULL),
      (7, 'MEBDA', 'Computer Science and Engineering', 'ME', 'PG', 'Big Data Analytics'),
      (1, 'CSE',   'Computer Science and Engineering', 'BE', 'UG', NULL);
    INSERT INTO main_app_programbatch VALUES (21, 5, 6, 1, 'P', 30, true), (22, 5, 7, 1, 'Q', 25, true), (23, 5, 1, 3, 'N', 60, true), (20, 4, 6, 1, 'P', 30, true);
    INSERT INTO main_app_course VALUES ('CP4151','Advanced Data Structures',false), ('BD4101','Big Data Platforms',false), ('PEC-01','Elective I',true), ('CS3401','Algorithms',false);
    INSERT INTO main_app_course_assignment VALUES
      (1,'CP4151',15,21,5,8,true), (2,'CP4151',16,22,5,8,true),   -- same course, two PG programmes
      (3,'BD4101',15,22,5,8,true),
      (4,'PEC-01',15,21,5,8,true),                                -- placeholder: skipped
      (5,'CS3401',15,23,5,8,true),                                -- UG: skipped by default
      (6,'BD4101',15,22,5,8,false),                               -- inactive: skipped
      (7,'XX9999',15,20,4,3,true);                                -- old term: skipped
    INSERT INTO main_app_course VALUES ('XX9999','Old course',false);
    INSERT INTO main_app_admissionbatch VALUES (1, 6, 2026), (2, 7, 2026);
    INSERT INTO main_app_student_profile VALUES
      (1,'2026100001',1,'P','ACTIVE',1), (2,'2026100002',1,'P','ACTIVE',1), (3,'2026100003',1,'P','DROPPED',1),
      (4,'2026200001',2,'Q','ACTIVE',1), (5,'2026200002',2,'Q','ACTIVE',1), (6,'2026200003',2,'Q','ACTIVE',1);
  `);
  const { Client } = db.adapters.createPg();
  return new Client();
}

test('reads current PG courses from the timetable module schema', async () => {
  delete process.env.COMBINED_ACADEMIC_YEAR; delete process.env.COMBINED_PROGRAM_LEVEL; delete process.env.COMBINED_COURSES_SQL;
  const client = buildDb();
  const courses = await combinedDb.fetchFromPostgres({}, { client });
  const byCode = Object.fromEntries(courses.map((c) => [c.courseCode, c]));
  assert.deepStrictEqual(Object.keys(byCode).sort(), ['BD4101', 'CP4151']);
  assert.strictEqual(byCode.CP4151.courseName, 'Advanced Data Structures');
  assert.strictEqual(byCode.CP4151.studentCount, 5);             // 2 active in P + 3 in Q
  assert.strictEqual(byCode.CP4151.specialization, 'Big Data Analytics / MECSE');
  assert.strictEqual(byCode.CP4151.department, 'Computer Science and Engineering');
  assert.strictEqual(byCode.CP4151.semester, '1');
  assert.strictEqual(byCode.CP4151.type, 'Regular');
  assert.strictEqual(byCode.BD4101.studentCount, 3);
});

test('academic year and level overrides', async () => {
  process.env.COMBINED_ACADEMIC_YEAR = '2025-26';
  let courses = await combinedDb.fetchFromPostgres({}, { client: buildDb() });
  assert.deepStrictEqual(courses.map((c) => c.courseCode), ['XX9999']);
  delete process.env.COMBINED_ACADEMIC_YEAR;
  process.env.COMBINED_PROGRAM_LEVEL = 'ALL';
  courses = await combinedDb.fetchFromPostgres({}, { client: buildDb() });
  assert.ok(courses.some((c) => c.courseCode === 'CS3401'));
  delete process.env.COMBINED_PROGRAM_LEVEL;
});

test('isConfigured honours COMBINED_PG_URL', () => {
  const prev = process.env.COMBINED_PG_URL;
  process.env.COMBINED_PG_URL = 'postgres://u:p@localhost:5432/db';
  assert.strictEqual(combinedDb.isConfigured(), true);
  if (prev === undefined) delete process.env.COMBINED_PG_URL; else process.env.COMBINED_PG_URL = prev;
});
