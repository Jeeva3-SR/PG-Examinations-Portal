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
} = require('../utils/examHelpers');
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

    const examsToInsert = normalizedExams.map((e) => ({ ...e, status: 'active' }));
    await Exam.deleteMany({});
    await Exam.insertMany(examsToInsert);
    res.json({
      message: 'Timetable committed successfully',
      count: examsToInsert.length,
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
  const { date, session, courseCode, courseName, specialization, department } = req.body;
  const normalizedDepartment = normalizeDepartment(department);

  if (!date || !session || !courseCode || !courseName || !specialization || !normalizedDepartment) {
    return res.status(400).json({ message: 'All fields including department are required' });
  }

  const duplicate = await findDuplicateExam({
    date,
    session,
    courseCode,
    department: normalizedDepartment,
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
    } = req.body;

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
      excludeId: examDoc._id,
    });
    if (duplicate) {
      return res.status(409).json({ message: DUPLICATE_MESSAGE });
    }

    if (scheduleChanged) {
      examDoc.originalDate = examDoc.originalDate || oldDate;
      examDoc.rescheduleType = rescheduleType;
      examDoc.rescheduleReason = rescheduleReason.trim();
      examDoc.rescheduledAt = new Date();
    }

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

    res.json(enrichExam(updatedExam));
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
  try {
    const updated = await Exam.findOneAndUpdate(
      { date, courseCode },
      { day, session, courseName, department },
      { upsert: true, new: true }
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
    res.status(500).json({ message: 'Server error fetching exam count.' });
  }
};
