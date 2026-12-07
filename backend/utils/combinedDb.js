/**
 * Item 5 — read the course list from the combined database owned by the
 * timetable module.
 *
 * The timetable module lives outside this repository, so its location and
 * field names are configured through environment variables:
 *
 *   COMBINED_DB_URI               mongodb://.../combined   (required to enable)
 *   COMBINED_COURSES_COLLECTION   courses                  (default)
 *   COMBINED_COURSE_FIELDS        JSON map from our field -> their field, e.g.
 *       {"courseCode":"course_code","courseName":"title","specialization":"programme",
 *        "department":"dept","semester":"sem","studentCount":"strength","type":"category",
 *        "college":"campus"}
 *
 * Alternatively, if the timetable module exposes an HTTP API instead of a database:
 *   COMBINED_COURSES_API_URL      http://.../api/courses   (returns an array, or {courses|data: [...]})
 *   COMBINED_COURSES_API_KEY      optional bearer token
 * (the same COMBINED_COURSE_FIELDS map applies)
 *
 * Or, for the timetable module's PostgreSQL database (Django app, tables main_app_*):
 *   COMBINED_PG_URL               postgres://user:pass@host:5432/dbname
 *   COMBINED_PROGRAM_LEVEL        PG (default) | UG | ALL   — which programmes' courses to read
 *   COMBINED_ACADEMIC_YEAR        e.g. 2025-26 — read that academic year; default: semesters
 *                                 running now or ended in the last 120 days (exam season)
 *   COMBINED_COURSES_SQL          optional: your own SELECT returning the columns
 *                                 courseCode, courseName, specialization, department,
 *                                 semester, studentCount (type/college optional)
 *
 * If none is set the feature reports itself as "not configured" and the
 * portal keeps using its local Course collection.
 */
const mongoose = require('mongoose');

const DEFAULT_FIELDS = {
  courseCode: 'courseCode',
  courseName: 'courseName',
  specialization: 'specialization',
  department: 'department',
  semester: 'semester',
  studentCount: 'studentCount',
  type: 'type',
  college: 'college',
};

let connection = null;
let pgPool = null;

/*
 * Default query against the timetable module's schema (see Structured_All_Database_Schema.xlsx):
 *   main_app_course_assignment  — who teaches which course to which batch this term
 *   main_app_course             — course_code (PK) + title; elective placeholders skipped
 *   main_app_programbatch       — batch -> programme
 *   main_app_program            — degree + name + specialization (shown as the portal's
 *                                 specialization, e.g. "M.E. Computer Science and Engineering
 *                                 (Big Data Analytics)") and level (UG/PG). All programmes
 *                                 belong to this department (DEPARTMENT_NAME).
 *   main_app_semester / main_app_academicyear — the term
 *   main_app_student_profile + main_app_admissionbatch — active students of that programme,
 *                                 section and semester (the head count)
 * Each row is one course for one batch; rows of the same course are merged in JS.
 */
const DEFAULT_PG_SQL = `
SELECT c.course_code                       AS "courseCode",
       c.title                             AS "courseName",
       p.specialization                    AS "programSpecialization",
       p.name                              AS "programName",
       p.degree                            AS "degree",
       p.code                              AS "programCode",
       p.level                             AS "level",
       s.semester_number                   AS "semester",
       pb.batch_name                       AS "batchName",
       pb.capacity                         AS "capacity",
       COALESCE(st.n, 0)                   AS "studentCount"
  FROM main_app_course_assignment ca
  JOIN main_app_course c        ON c.course_code = ca.course_id
  JOIN main_app_semester s      ON s.id = ca.semester_id
  JOIN main_app_academicyear ay ON ay.id = ca.academic_year_id
  JOIN main_app_programbatch pb ON pb.id = ca.batch_id
  JOIN main_app_program p       ON p.id = pb.program_id
  LEFT JOIN (SELECT ab.program_id AS program_id, sp.batch_label AS batch_label,
                    sp.current_sem AS current_sem, COUNT(*) AS n
               FROM main_app_student_profile sp
               JOIN main_app_admissionbatch ab ON ab.id = sp.admission_batch_id
              WHERE sp.status = 'ACTIVE'
              GROUP BY ab.program_id, sp.batch_label, sp.current_sem) st
         ON st.program_id = p.id AND st.batch_label = pb.batch_name AND st.current_sem = s.semester_number
 WHERE ca.is_active = true
   AND c.is_placeholder = false
   AND ($1::text = 'ALL' OR p.level = $1::text)
   AND (($2::text <> '' AND ay.year = $2::text)
        OR ($2::text = '' AND s.start_date <= $3::date AND s.end_date >= $4::date))
`;

function getConfig() {
  let fields = DEFAULT_FIELDS;
  if (process.env.COMBINED_COURSE_FIELDS) {
    try {
      fields = { ...DEFAULT_FIELDS, ...JSON.parse(process.env.COMBINED_COURSE_FIELDS) };
    } catch (err) {
      console.warn('[combinedDb] COMBINED_COURSE_FIELDS is not valid JSON; using defaults');
    }
  }
  return {
    pgUrl: process.env.COMBINED_PG_URL || '',
    uri: process.env.COMBINED_DB_URI || '',
    apiUrl: process.env.COMBINED_COURSES_API_URL || '',
    collection: process.env.COMBINED_COURSES_COLLECTION || 'courses',
    fields,
  };
}

function isConfigured() {
  const { uri, apiUrl, pgUrl } = getConfig();
  return Boolean(pgUrl || uri || apiUrl);
}

async function fetchFromApi(config) {
  const headers = { Accept: 'application/json' };
  if (process.env.COMBINED_COURSES_API_KEY) headers.Authorization = `Bearer ${process.env.COMBINED_COURSES_API_KEY}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(config.apiUrl, { headers, signal: controller.signal });
    if (!response.ok) {
      const error = new Error(`Timetable module responded ${response.status}`);
      error.statusCode = 502;
      throw error;
    }
    const body = await response.json();
    const list = Array.isArray(body) ? body : body.courses || body.data || [];
    return list.map((doc) => mapCourse(doc, config.fields)).filter(Boolean);
  } catch (error) {
    if (!error.statusCode) error.statusCode = 502;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function getConnection() {
  const { uri } = getConfig();
  if (!uri) return null;
  if (connection && connection.readyState === 1) return connection;
  connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  return connection;
}

const pick = (doc, path) => String(path || '').split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), doc);

function mapCourse(doc, fields = DEFAULT_FIELDS) {
  const rawType = String(pick(doc, fields.type) || 'Regular').trim().toLowerCase();
  const rawCollege = String(pick(doc, fields.college) || 'CEG').trim().toUpperCase();
  const courseCode = String(pick(doc, fields.courseCode) || '').trim().toUpperCase();
  if (!courseCode) return null;
  return {
    courseCode,
    courseName: String(pick(doc, fields.courseName) || '').trim(),
    specialization: String(pick(doc, fields.specialization) || '').trim(),
    department: String(pick(doc, fields.department) || '').trim(),
    semester: String(pick(doc, fields.semester) || '').trim(),
    studentCount: Math.max(0, Number(pick(doc, fields.studentCount)) || 0),
    type: rawType.startsWith('arr') ? 'Arrear' : 'Regular',
    college: rawCollege.includes('MIT') ? 'MIT' : 'CEG',
  };
}

const isoDate = (d) => d.toISOString().slice(0, 10);

const DEGREE_LABELS = { ME: 'M.E.', MTECH: 'M.Tech.', 'M.TECH': 'M.Tech.', BE: 'B.E.', BTECH: 'B.Tech.', MCA: 'M.C.A.', MSC: 'M.Sc.' };
// "ME" + "Computer Science and Engineering" + "Big Data Analytics"
//   -> "M.E. Computer Science and Engineering (Big Data Analytics)"
function programmeLabel(row) {
  if (!row.programName && !row.degree) return String(row.specialization || '').trim();
  const degreeKey = String(row.degree || '').trim().toUpperCase();
  const degree = DEGREE_LABELS[degreeKey] || String(row.degree || '').trim();
  const name = [degree, String(row.programName || '').trim()].filter(Boolean).join(' ');
  const spec = String(row.programSpecialization || '').trim();
  return spec ? `${name} (${spec})` : name;
}

// One portal course per course code: sum the head count over batches/programmes, and
// join the specializations when a course is taught to more than one programme.
function mergeByCourse(rows) {
  const byCode = new Map();
  rows.forEach((row) => {
    const code = String(row.courseCode || '').trim().toUpperCase();
    if (!code) return;
    const spec = programmeLabel(row);
    const prev = byCode.get(code);
    if (!prev) {
      byCode.set(code, { ...row, courseCode: code, specs: new Set(spec ? [spec] : []), studentCount: Number(row.studentCount) || 0 });
    } else {
      if (spec) prev.specs.add(spec);
      prev.studentCount += Number(row.studentCount) || 0;
    }
  });
  // Every programme in the timetable module belongs to this department (same default as the
  // ACoE letters); the programme itself is carried in the specialization.
  const department = String(process.env.DEPARTMENT_NAME || '').trim() || 'Computer Science and Engineering';
  return [...byCode.values()].map(({ specs, ...row }) => ({
    ...row,
    specialization: [...specs].sort().join(' / '),
    department,
  }));
}

// serve:memory injects an in-memory PostgreSQL (dev/timetable-postgres/demoPool.js) here.
let injectedPool = null;
function setPgPool(pool) { injectedPool = pool; }

async function fetchFromPostgres(config, { client } = {}) {
  let db = client || injectedPool;
  if (!db) {
    if (!pgPool) {
      const { Pool } = require('pg');
      pgPool = new Pool({ connectionString: config.pgUrl, connectionTimeoutMillis: 5000, max: 2 });
    }
    db = pgPool;
  }
  const level = String(process.env.COMBINED_PROGRAM_LEVEL || 'PG').trim().toUpperCase();
  const academicYear = String(process.env.COMBINED_ACADEMIC_YEAR || '').trim();
  const today = new Date();
  const windowStart = new Date(today.getTime() - 120 * 24 * 3600 * 1000);
  const sql = process.env.COMBINED_COURSES_SQL || DEFAULT_PG_SQL;
  const params = process.env.COMBINED_COURSES_SQL ? [] : [level, academicYear, isoDate(today), isoDate(windowStart)];
  let result;
  try {
    result = await db.query(sql, params);
  } catch (err) {
    const error = new Error(`Timetable module database query failed: ${err.message}`);
    error.statusCode = 502;
    throw error;
  }
  const rows = mergeByCourse(result.rows || []);
  return rows.map((doc) => mapCourse(doc, DEFAULT_FIELDS)).filter(Boolean);
}

async function fetchCombinedCourses() {
  const config = getConfig();
  if (config.pgUrl) return fetchFromPostgres(config);
  if (!config.uri && config.apiUrl) return fetchFromApi(config);
  const conn = await getConnection();
  if (!conn) {
    const error = new Error('Combined timetable database is not configured. Set COMBINED_DB_URI (or COMBINED_COURSES_API_URL) in backend/.env.');
    error.statusCode = 503;
    throw error;
  }
  const docs = await conn.db.collection(config.collection).find({}).limit(5000).toArray();
  return docs.map((doc) => mapCourse(doc, config.fields)).filter(Boolean);
}

module.exports = { isConfigured, fetchCombinedCourses, fetchFromPostgres, setPgPool, programmeLabel, mergeByCourse, mapCourse, getConfig, DEFAULT_PG_SQL };
