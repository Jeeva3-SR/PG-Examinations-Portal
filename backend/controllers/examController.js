const fs = require('fs');
const Exam = require('../models/Exam');
const StudentInput = require('../models/StudentInput');
const Duty = require('../models/Duty');
const SeatingArrangement = require('../models/SeatingArrangement');
const {
  parseTimetableFile,
  normalizeExamsForCommit,
} = require('../utils/timetableParser');
const {
  findDuplicateExam,
  findDuplicatesInBatch,
  formatDateKey,
  DUPLICATE_MESSAGE,
  normalizeDepartment,
  parseExamDate,
  enrichExam,
  normalizeExamType,
  buildExamKey,
} = require('../utils/examHelpers');
const Course = require('../models/Course');
const { generateTimetable } = require('../utils/timetableGenerator');
const combinedDb = require('../utils/combinedDb');
const { notifyAssignedPeople } = require('../utils/examNotifications');
const {
  getExamDeleteImpact,
  cleanupExamRelatedData,
} = require('../utils/examCleanup');

function cleanupUploadedFile(file) {
  if (file && fs.existsSync(file.path)) {
    fs.unlinkSync(file.path);
  }
}

function isDateOrSessionChanged(oldDate, oldSession, newDate, newSession) {
  return formatDateKey(oldDate) !== formatDateKey(newDate) || oldSession !== newSession;
}

async function handleTimetableUpload(req, res, { commit = false }) {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  try {
    const parsed = await parseTimetableFile(req.file.path, req.file.originalname);

    if (parsed.sessions.length === 0) {
      cleanupUploadedFile(req.file);
      return res.status(400).json({
        error: 'No timetable exams could be extracted. Please verify the file or edit entries manually.',
        extractedCourses: parsed.extractedCourses,
        sourceType: parsed.sourceType,
      });
    }

    if (!commit) {
      cleanupUploadedFile(req.file);
      return res.json({
        message: 'Timetable extracted successfully. Review and edit before committing.',
        sessions: parsed.sessions, // keep response structure key to match frontend expectation or map it
        extractedCourses: parsed.extractedCourses,
        sourceType: parsed.sourceType,
        count: parsed.sessionCount,
      });
    }

    const normalizedExams = normalizeExamsForCommit(parsed.sessions);
    const batchDuplicates = findDuplicatesInBatch(normalizedExams);
    if (batchDuplicates.length > 0) {
      cleanupUploadedFile(req.file);
      return res.status(409).json({
        error: DUPLICATE_MESSAGE,
        duplicates: batchDuplicates,
      });
    }

    const examsToInsert = normalizedExams.map((e) => ({ ...e, status: 'active' }));
    await Exam.deleteMany({});
    await Exam.insertMany(examsToInsert);
    cleanupUploadedFile(req.file);

    return res.json({
      message: 'Timetable uploaded and processed',
      count: examsToInsert.length,
      sourceType: parsed.sourceType,
    });
  } catch (err) {
    cleanupUploadedFile(req.file);
    if (err.code === 11000) {
      return res.status(409).json({ error: DUPLICATE_MESSAGE });
    }
    return res.status(500).json({ error: 'Failed to process file: ' + err.message });
  }
}

exports.previewTimetableUpload = async (req, res) => handleTimetableUpload(req, res, { commit: false });

exports.uploadTimetable = async (req, res) => handleTimetableUpload(req, res, { commit: true });

exports.commitTimetableUpload = async (req, res) => {
  const { sessions } = req.body;
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return res.status(400).json({ error: 'No exams provided to commit' });
  }

  try {
    const normalizedExams = normalizeExamsForCommit(sessions);
    const batchDuplicates = findDuplicatesInBatch(normalizedExams);
    if (batchDuplicates.length > 0) {
      return res.status(409).json({
        error: DUPLICATE_MESSAGE,
        duplicates: batchDuplicates,
      });
    }

    const mode = req.body.mode === 'append' ? 'append' : 'replace';
    let examsToInsert = normalizedExams.map((e) => ({ ...e, status: 'active' }));
    let skipped = [];

    if (mode === 'append') {
      // Item 8: add generated exams for existing courses without wiping the timetable
      const existing = await Exam.find({ status: { $ne: 'cancelled' } }, 'date session courseCode department examType').lean();
      const existingKeys = new Set(existing.map((e) => buildExamKey(e.date, e.session, e.courseCode, e.department, e.examType)));
      skipped = examsToInsert.filter((e) => existingKeys.has(buildExamKey(e.date, e.session, e.courseCode, e.department, e.examType)));
      examsToInsert = examsToInsert.filter((e) => !existingKeys.has(buildExamKey(e.date, e.session, e.courseCode, e.department, e.examType)));
    } else {
      await Exam.deleteMany({});
    }

    if (examsToInsert.length) await Exam.insertMany(examsToInsert);
    res.json({
      message: mode === 'append' ? 'Exams added to the timetable' : 'Timetable committed successfully',
      mode,
      count: examsToInsert.length,
      skippedExisting: skipped.length,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: DUPLICATE_MESSAGE });
    }
    res.status(400).json({ error: err.message });
  }
};

exports.getAllExams = async (req, res) => {
  try {
    const { courseName } = req.query;
    const query = courseName ? { courseName } : {};
    const exams = await Exam.find(query).sort({ date: 1, session: 1 });
    res.json(exams.map((exam) => enrichExam(exam)));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getReportAssignments = async (req, res) => {
  try {
    const [inputs, duties, seatings] = await Promise.all([
      StudentInput.find({}, 'examRef date session courseCode total'),
      Duty.find({}, 'date session'),
      SeatingArrangement.find({}, 'date session courseCode'),
    ]);

    res.json({
      studentBySessionId: inputs
        .filter((item) => item.examRef)
        .map((item) => ({
          sessionId: item.examRef.toString(), // keep key named sessionId to match frontend property expectation
          total: item.total || 0,
        })),
      studentByKey: inputs.map((item) => ({
        key: `${formatDateKey(item.date)}|${item.session}|${item.courseCode}`,
        total: item.total || 0,
      })),
      dutySlots: [...new Set(duties.map((duty) => `${duty.date}|${duty.session}`))],
      seatingKeys: seatings.map(
        (item) => `${formatDateKey(item.date)}|${item.session}|${item.courseCode}`
      ),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getConsolidatedExams = async (req, res) => {
  try {
    const exams = await Exam.find()
      .sort({ date: 1, session: 1 })
      .populate('courseCode', 'courseCode courseName studentCount');

    const consolidated = exams.map((exam) => {
      const dateObj = new Date(exam.date);
      const formattedDate = !Number.isNaN(dateObj.getTime())
        ? dateObj.toLocaleDateString('en-GB', { timeZone: 'UTC' })
        : exam.date;

      return {
        id: exam._id,
        date: formattedDate,
        session: exam.session,
        specialization: exam.specialization,
        department: exam.department,
        courseCode: exam.courseCode?.courseCode || exam.courseCode || 'N/A',
        courseName: exam.courseCode?.courseName || exam.courseName,
        totalStudents: exam.courseCode?.studentCount || 0,
      };
    });

    res.json(consolidated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getExamsByRange = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const exams = await Exam.find({
      date: {
        $gte: new Date(startDate),
        $lte: new Date(endDate),
      },
    })
      .sort({ date: 1, session: 1 })
      .populate('courseCode', 'courseCode courseName');
    res.json(exams);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.addExam = async (req, res) => {
  const { date, session, courseName, specialization, department, examType } = req.body;
  const courseCode = req.body.courseCode == null ? req.body.courseCode : String(req.body.courseCode).trim();
  const normalizedDepartment = normalizeDepartment(department);
  const normalizedType = normalizeExamType(examType);

  if (!date || !session || !courseCode || !courseName || !specialization || !normalizedDepartment) {
    return res.status(400).json({ message: 'All fields including department are required' });
  }
  if (Number.isNaN(parseExamDate(date)?.getTime())) return res.status(400).json({ message: 'Invalid date' });
  if (!['FN', 'AN'].includes(session)) return res.status(400).json({ message: 'Session must be FN or AN' });

  const duplicate = await findDuplicateExam({
    date,
    session,
    courseCode,
    department: normalizedDepartment,
    examType: normalizedType,
  });
  if (duplicate) {
    return res.status(409).json({ message: DUPLICATE_MESSAGE });
  }

  const dateObj = parseExamDate(date);
  const day = dateObj.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

  const newExam = new Exam({
    date: dateObj,
    day,
    session,
    courseCode: courseCode.trim().toUpperCase(),
    courseName: courseName.trim(),
    specialization: specialization.trim(),
    department: normalizedDepartment,
    examType: normalizedType,
    source: 'manual',
    status: 'active',
  });

  try {
    const savedExam = await newExam.save();
    res.status(201).json(enrichExam(savedExam));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: DUPLICATE_MESSAGE });
    }
    res.status(400).json({ message: error.message });
  }
};

exports.getDeleteImpact = async (req, res) => {
  try {
    const examDoc = await Exam.findById(req.params.id);
    if (!examDoc) {
      return res.status(404).json({ message: 'Exam not found' });
    }
    const impact = await getExamDeleteImpact(examDoc);
    res.json(impact);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateExam = async (req, res) => {
  try {
    const examDoc = await Exam.findById(req.params.id);
    if (!examDoc) {
      return res.status(404).json({ message: 'Exam not found' });
    }
    if (examDoc.status === 'cancelled') {
      return res.status(400).json({ message: 'Cancelled exams cannot be edited.' });
    }

    const oldDate = examDoc.date;
    const oldSession = examDoc.session;
    const {
      date,
      session,
      courseCode,
      courseName,
      specialization,
      department,
      day,
      rescheduleType,
      rescheduleReason,
      examType,
    } = req.body;
    const newExamType = normalizeExamType(examType || examDoc.examType);

    const newDate = date ? parseExamDate(date) : examDoc.date;
    const newSessionSlot = session || examDoc.session;
    const newCourseCode = (courseCode || examDoc.courseCode).trim().toUpperCase();
    const newDepartment = normalizeDepartment(department || examDoc.department);

    if (!newDepartment) {
      return res.status(400).json({ message: 'Department name is required' });
    }

    const scheduleChanged = isDateOrSessionChanged(oldDate, oldSession, newDate, newSessionSlot);
    if (scheduleChanged) {
      if (!rescheduleType || !['prepone', 'postpone'].includes(rescheduleType)) {
        return res.status(400).json({ message: 'Select Pre-pone or Postpone when changing date or session slot' });
      }
      if (!rescheduleReason || !rescheduleReason.trim()) {
        return res.status(400).json({ message: 'Reason is required for pre-pone/postpone' });
      }
    }

    const duplicate = await findDuplicateExam({
      date: newDate,
      session: newSessionSlot,
      courseCode: newCourseCode,
      department: newDepartment,
      examType: newExamType,
      excludeId: examDoc._id,
    });
    if (duplicate) {
      return res.status(409).json({ message: DUPLICATE_MESSAGE });
    }

    let rescheduleCleanup = null;
    if (scheduleChanged) {
      // Seating and duties were for the old slot: remove them (only this exam's, and
      // duties only for rooms no other exam uses) and move the student counts along.
      rescheduleCleanup = await cleanupExamRelatedData({
        _id: examDoc._id, date: oldDate, session: oldSession, courseCode: examDoc.courseCode,
      });
      examDoc.originalDate = examDoc.originalDate || oldDate;
      examDoc.rescheduleType = rescheduleType;
      examDoc.rescheduleReason = rescheduleReason.trim();
      examDoc.rescheduledAt = new Date();
    }

    examDoc.examType = newExamType;
    examDoc.date = newDate;
    examDoc.session = newSessionSlot;
    examDoc.courseCode = newCourseCode;
    if (courseName) examDoc.courseName = courseName.trim();
    if (specialization) examDoc.specialization = specialization.trim();
    examDoc.department = newDepartment;
    examDoc.day = day || newDate.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    examDoc.markModified('department');

    const updatedExam = await examDoc.save();

    if (scheduleChanged) {
      await StudentInput.updateMany({ examRef: examDoc._id }, { $set: { date: updatedExam.date, session: updatedExam.session } });
    }

    if (scheduleChanged) {
      await notifyAssignedPeople({
        session: updatedExam,
        type: 'rescheduled',
        details: {
          oldDate,
          oldSession,
          rescheduleType,
          rescheduleReason: rescheduleReason.trim(),
          newDate: updatedExam.date,
          newSession: updatedExam.session,
        },
      });
    }

    const response = enrichExam(updatedExam);
    if (rescheduleCleanup) {
      response.rescheduleCleanup = {
        ...rescheduleCleanup,
        note: rescheduleCleanup.seatingDeleted
          ? 'The seating plan for the old slot was removed. Generate seating again for the new date.'
          : null,
      };
    }
    res.json(response);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: DUPLICATE_MESSAGE });
    }
    res.status(400).json({ message: error.message });
  }
};

exports.cancelExam = async (req, res) => {
  try {
    const examDoc = await Exam.findById(req.params.id);
    if (!examDoc) {
      return res.status(404).json({ message: 'Exam not found' });
    }
    if (examDoc.status === 'cancelled') {
      return res.status(400).json({ message: 'Exam is already cancelled.' });
    }

    const { cancelReason } = req.body;
    const cleanupResult = await cleanupExamRelatedData(examDoc);

    examDoc.status = 'cancelled';
    examDoc.cancelledAt = new Date();
    examDoc.cancelReason = cancelReason ? cancelReason.trim() : '';
    await examDoc.save();

    const notificationResult = await notifyAssignedPeople({
      session: examDoc,
      type: 'cancelled',
      details: { cancelReason: examDoc.cancelReason },
    });

    res.json({
      message: 'Exam cancelled successfully',
      session: enrichExam(examDoc), // key 'session' is preserved in JSON payload to match client-side parse expectations
      notified: notificationResult.notified,
      recipients: notificationResult.recipients,
      cleanup: cleanupResult,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.deleteExam = async (req, res) => {
  try {
    const examDoc = await Exam.findById(req.params.id);
    if (!examDoc) {
      return res.status(404).json({ message: 'Exam not found' });
    }

    const cleanupResult = await cleanupExamRelatedData(examDoc);

    const notificationResult = await notifyAssignedPeople({
      session: examDoc,
      type: examDoc.status === 'cancelled' ? 'cancelled' : 'deleted',
      details: { cancelReason: examDoc.cancelReason || 'Exam removed from timetable.' },
    });

    await Exam.findByIdAndDelete(req.params.id);
    res.json({
      message: 'Exam deleted successfully',
      notified: notificationResult.notified,
      recipients: notificationResult.recipients,
      cleanup: cleanupResult,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.upsertExam = async (req, res) => {
  const { date, courseCode, day, session, courseName, department } = req.body;
  if (!date || !courseCode) {
    return res.status(400).json({ error: 'date and courseCode are required' });
  }
  const dateObj = parseExamDate(date);
  if (Number.isNaN(dateObj?.getTime())) return res.status(400).json({ error: 'Invalid date' });
  try {
    const existing = await Exam.findOne({ date: dateObj, courseCode });
    // Creating needs the same fields as POST /api/exams; updating may change only some
    if (!existing && (!['FN', 'AN'].includes(session) || !courseName || !department || !req.body.specialization)) {
      return res.status(400).json({ error: 'To create an exam, session (FN/AN), courseName, specialization and department are required' });
    }
    const updated = await Exam.findOneAndUpdate(
      { date: dateObj, courseCode },
      {
        day: day || dateObj.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
        ...(session ? { session } : {}),
        ...(courseName ? { courseName } : {}),
        ...(department ? { department } : {}),
        ...(req.body.specialization ? { specialization: req.body.specialization } : {}),
      },
      { upsert: true, new: true, runValidators: true }
    );
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update exam' });
  }
};

exports.getExamCount = async (req, res) => {
  try {
    const examCount = await Exam.countDocuments({});
    res.json({ examCount });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') return res.status(400).json({ error: error.message });
    res.status(500).json({ message: 'Server error fetching exam count.' });
  }
};

/**
 * POST /api/exams/auto-generate  (items 6 & 8)
 * Builds an editable timetable preview from the course list. Nothing is saved:
 * the coordinator edits the preview and commits it through /upload/commit
 * (mode "append" keeps already-scheduled exams).
 *
 * body: {
 *   startDate, endDate?, sessions?: ['FN','AN'], holidays?: [date], excludeSaturdays?, minGapDays?,
 *   maxStudentsPerSlot?, examTypes?: ['Regular','Arrear'], courseCodes?: [..],
 *   courseSource?: 'local' | 'combined', onlyUnscheduled?: true, defaultDepartment?, arrearWithRegular?
 * }
 */
exports.autoGenerateTimetable = async (req, res) => {
  try {
    const {
      courseSource = 'local',
      courseCodes,
      examTypes = ['Regular', 'Arrear'],
      onlyUnscheduled = true,
      defaultDepartment = '',
    } = req.body;

    let courses;
    if (courseSource === 'combined') {
      courses = await combinedDb.fetchCombinedCourses();
    } else {
      courses = await Course.find().lean();
    }

    const wantedTypes = new Set((examTypes || []).map(normalizeExamType));
    // A course row is either Regular or Arrear (courseCode is unique). This option adds an
    // Arrear paper for every Regular course, placed in the same slot as the regular paper.
    if (req.body.addArrearForRegular) {
      const arrearCodes = new Set(courses.filter((c) => normalizeExamType(c.type) === 'Arrear').map((c) => c.courseCode));
      courses = [...courses, ...courses
        .filter((c) => normalizeExamType(c.type) === 'Regular' && !arrearCodes.has(c.courseCode))
        .map((c) => ({ ...c, type: 'Arrear', studentCount: 0 }))];
      wantedTypes.add('Arrear');
    }
    let candidates = courses.map((c) => ({
      courseCode: c.courseCode,
      courseName: c.courseName,
      specialization: c.specialization,
      department: c.department || defaultDepartment,
      semester: c.semester,
      studentCount: c.studentCount,
      examType: normalizeExamType(c.type),
    })).filter((c) => wantedTypes.has(c.examType));

    if (Array.isArray(courseCodes) && courseCodes.length) {
      const wanted = new Set(courseCodes.map((code) => String(code).trim().toUpperCase()));
      candidates = candidates.filter((c) => wanted.has(String(c.courseCode).toUpperCase()));
    }

    const existingExams = await Exam.find({ status: { $ne: 'cancelled' } }).lean();
    let alreadyScheduled = [];
    if (onlyUnscheduled) {
      const scheduled = new Set(existingExams.map((e) => `${e.courseCode}|${e.examType || 'Regular'}`));
      alreadyScheduled = candidates.filter((c) => scheduled.has(`${String(c.courseCode).toUpperCase()}|${c.examType}`));
      candidates = candidates.filter((c) => !scheduled.has(`${String(c.courseCode).toUpperCase()}|${c.examType}`));
    }

    if (!candidates.length) {
      return res.status(400).json({
        error: alreadyScheduled.length
          ? 'Every selected course already has an exam in the timetable.'
          : 'No courses found to schedule. Add courses (or sync from the timetable module) first.',
        alreadyScheduled: alreadyScheduled.map((c) => c.courseCode),
      });
    }

    const result = generateTimetable(candidates, {
      ...req.body,
      defaultDepartment,
      existingExams: onlyUnscheduled ? existingExams : [],
    });

    return res.json({
      sessions: result.exams,
      count: result.exams.length,
      unscheduled: result.unscheduled,
      alreadyScheduled: alreadyScheduled.map((c) => c.courseCode),
      slotsConsidered: result.slotsConsidered,
      sourceType: courseSource === 'combined' ? 'timetable module (combined DB)' : 'course list',
      commitMode: onlyUnscheduled ? 'append' : 'replace',
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({ error: error.message });
  }
};
