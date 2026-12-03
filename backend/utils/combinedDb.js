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
 * If COMBINED_DB_URI is not set the feature reports itself as "not configured"
 * and the portal keeps using its local Course collection.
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
    collection: process.env.COMBINED_COURSES_COLLECTION || 'courses',
    fields,
  };
}

function isConfigured() {
  return Boolean(getConfig().uri);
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
  const conn = await getConnection();
  if (!conn) {
    const error = new Error('Combined timetable database is not configured. Set COMBINED_DB_URI in backend/.env.');
    error.statusCode = 503;
    throw error;
  }
  const docs = await conn.db.collection(config.collection).find({}).limit(5000).toArray();
  return docs.map((doc) => mapCourse(doc, config.fields)).filter(Boolean);
}

module.exports = { isConfigured, fetchCombinedCourses, mapCourse, getConfig };
