/**
 * Fills a "combined database" with sample courses so item 5 (course list from
 * the timetable module) can be demoed without the real timetable module.
 *
 *   COMBINED_DB_URI=mongodb://localhost:27017/combined_timetable npm run seed:combined
 *
 * Uses the timetable-module style field names below, so it also shows how
 * COMBINED_COURSE_FIELDS maps them. Put these two lines in backend/.env:
 *   COMBINED_DB_URI=mongodb://localhost:27017/combined_timetable
 *   COMBINED_COURSE_FIELDS={"courseCode":"code","courseName":"title","specialization":"programme","department":"dept","semester":"sem","studentCount":"strength","type":"category","college":"campus"}
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const SAMPLE = [
  { code: 'CP3151', title: 'Advanced Data Structures and Algorithms', programme: 'M.E. CSE', dept: 'Computer Science and Engineering', sem: '1', strength: 48, category: 'regular', campus: 'CEG' },
  { code: 'CP3152', title: 'Database Practices', programme: 'M.E. CSE', dept: 'Computer Science and Engineering', sem: '1', strength: 48, category: 'regular', campus: 'CEG' },
  { code: 'CP3153', title: 'Network Technologies', programme: 'M.E. CSE', dept: 'Computer Science and Engineering', sem: '1', strength: 46, category: 'regular', campus: 'CEG' },
  { code: 'CP3351', title: 'Data Warehousing and Data Mining', programme: 'M.E. CSE', dept: 'Computer Science and Engineering', sem: '3', strength: 40, category: 'regular', campus: 'CEG' },
  { code: 'SE3151', title: 'Software Requirements Engineering', programme: 'M.E. SE', dept: 'Computer Science and Engineering', sem: '1', strength: 30, category: 'regular', campus: 'CEG' },
  { code: 'SE3152', title: 'Software Architecture', programme: 'M.E. SE', dept: 'Computer Science and Engineering', sem: '1', strength: 30, category: 'regular', campus: 'CEG' },
  { code: 'MU3151', title: 'Multimedia Systems', programme: 'M.E. Multimedia', dept: 'Computer Science and Engineering', sem: '1', strength: 18, category: 'regular', campus: 'MIT' },
  { code: 'CP3001', title: 'Machine Learning (old regulation)', programme: 'M.E. CSE', dept: 'Computer Science and Engineering', sem: '2', strength: 6, category: 'arrear', campus: 'CEG' },
];

async function main() {
  const uri = process.env.COMBINED_DB_URI;
  if (!uri) {
    console.error('Set COMBINED_DB_URI first, e.g. mongodb://localhost:27017/combined_timetable');
    process.exit(1);
  }
  const collection = process.env.COMBINED_COURSES_COLLECTION || 'courses';
  const conn = await mongoose.createConnection(uri).asPromise();
  const col = conn.db.collection(collection);
  for (const course of SAMPLE) {
    await col.updateOne({ code: course.code }, { $set: course }, { upsert: true });
  }
  console.log(`Seeded ${SAMPLE.length} courses into ${uri} (collection "${collection}").`);
  await conn.close();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { SAMPLE };
