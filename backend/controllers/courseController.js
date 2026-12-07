const Course = require('../models/Course');
const combinedDb = require('../utils/combinedDb');

const defaultCourses = [
  { courseCode: 'CP3351', courseName: 'Data Warehousing and Mining', studentCount: 50, type: 'Regular', college: 'CEG' },
  { courseCode: 'CP3061', courseName: 'Design Patterns', studentCount: 50, type: 'Regular', college: 'CEG' },
  { courseCode: 'OR3003', courseName: 'PERT/CPM', studentCount: 50, type: 'Regular', college: 'CEG' },
  { courseCode: 'OR3005', courseName: 'Supply Chain Management', studentCount: 50, type: 'Regular', college: 'CEG' },
  { courseCode: 'CP3064', courseName: 'Formal Specification Techniques', studentCount: 50, type: 'Regular', college: 'CEG' },
  { courseCode: 'CP3079', courseName: 'UI/UX Design', studentCount: 50, type: 'Regular', college: 'CEG' },
  { courseCode: 'CS23601', courseName: 'Machine Learning', studentCount: 50, type: 'Regular', college: 'CEG' }
];

const ensureDefaultCourses = async () => {
  const count = await Course.countDocuments();
  if (count > 0) return;
  await Course.insertMany(defaultCourses, { ordered: false }).catch(() => {});
};

exports.getAllCourses = async (req, res) => {
    try{
        await ensureDefaultCourses();
        const courses = await Course.find().sort({ courseCode : 1});
        res.json(courses);
    }
    catch(error)
    {
        res.status(500).json({ message: error.message });
    }
}

exports.addCourse = async (req, res) => {
    const course = new Course({
        courseCode : req.body.courseCode,
        courseName : req.body.courseName,
        studentCount : req.body.studentCount,
        type : req.body.type,
        college : req.body.college,
        specialization : req.body.specialization || '',
        department : req.body.department || '',
        semester : req.body.semester || ''
    });

    try {
        const newCourse = await course.save();
        res.status(201).json(newCourse);
    }
    catch(error)    {
        res.status(400).json({ message: error.message });
    }
}

exports.updateCourse = async (req, res) => {
    try {
        const course = await Course.findById(req.params.id);
        if (!course) {
            return res.status(404).json({ message: 'Course not found' });
        }
        Object.keys(req.body).forEach(key => {
            course[key] = req.body[key];
        });
        const updatedCourse = await course.save();
        res.json(updatedCourse);
    }
    catch(error)    {
        res.status(400).json({ message: error.message });
    }
}

exports.deleteCourse = async (req, res) => {
     try {
        const course = await Course.findById(req.params.id);
        if (!course) {
          return res.status(404).json({ message: 'Course not found' });
        }
    
        // Document#remove() no longer exists in Mongoose 7+
        await course.deleteOne();
        res.json({ message: 'Course deleted' });
      } catch (error) {
        res.status(500).json({ message: error.message });
      }
}

// GET /api/courses/combined/status — is the timetable module's combined DB configured?
exports.combinedStatus = async (req, res) => {
  const config = combinedDb.getConfig();
  res.json({
    configured: combinedDb.isConfigured(),
    source: config.pgUrl ? 'postgres' : config.uri ? 'database' : config.apiUrl ? 'api' : null,
    collection: config.collection,
    fields: config.fields,
  });
};

// GET /api/courses/combined — read-only preview of the combined DB course list (item 5)
exports.getCombinedCourses = async (req, res) => {
  try {
    const courses = await combinedDb.fetchCombinedCourses();
    res.json(courses);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// POST /api/courses/sync-combined — upsert the combined DB courses into this portal's course list (item 5)
exports.syncCombinedCourses = async (req, res) => {
  try {
    const fetched = await combinedDb.fetchCombinedCourses();
    // courseCode is unique here: if the timetable module lists a code as both Regular and
    // Arrear, keep the Regular row (arrear papers are scheduled with "Add arrear paper").
    const byCode = new Map();
    fetched.forEach((c) => {
      const prev = byCode.get(c.courseCode);
      if (!prev || (prev.type === 'Arrear' && c.type === 'Regular')) byCode.set(c.courseCode, c);
    });
    const courses = [...byCode.values()];
    const now = new Date();
    const ops = courses.map((c) => ({
      updateOne: {
        filter: { courseCode: c.courseCode },
        update: { $set: { ...c, source: 'combined-db', lastSyncedAt: now } },
        upsert: true,
      },
    }));
    const result = ops.length ? await Course.bulkWrite(ops, { ordered: false }) : { upsertedCount: 0, modifiedCount: 0 };
    res.json({
      message: `Synced ${courses.length} course(s) from the timetable module`,
      fetched: fetched.length,
      uniqueCourses: courses.length,
      inserted: result.upsertedCount || 0,
      updated: result.modifiedCount || 0,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};
