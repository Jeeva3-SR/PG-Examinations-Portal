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
 * If neither is set the feature reports itself as "not configured" and the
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
    uri: process.env.COMBINED_DB_URI || '',
    apiUrl: process.env.COMBINED_COURSES_API_URL || '',
    collection: process.env.COMBINED_COURSES_COLLECTION || 'courses',
    fields,
  };
}

function isConfigured() {
  const { uri, apiUrl } = getConfig();
  return Boolean(uri || apiUrl);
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

async function fetchCombinedCourses() {
  const config = getConfig();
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

module.exports = { isConfigured, fetchCombinedCourses, mapCourse, getConfig };
