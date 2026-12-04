const Duty = require('../models/Duty');
const Seating = require('../models/Seating');
const Exam = require('../models/Exam');
const SeatingArrangement = require('../models/SeatingArrangement');
const Room = require('../models/Room');
const CompletedDuty = require('../models/CompletedDuty');
const Faculty = require('../models/Faculty');

exports.getDuties = async (req, res) => {
  try {
    const duties = await Duty.find().sort({ date: 1, session: 1, room: 1 });
    res.json(duties);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.addDuty = async (req, res) => {
  try {
    const duties = req.body;
    if (!Array.isArray(duties) || duties.length === 0) {
      return res.status(400).json({ message: 'Invalid payload. Expected an array of duties.' });
    }
    // Validate each duty: real faculty and room, YYYY-MM-DD date, FN/AN, no double booking
    const facultyIds = [...new Set(duties.map((d) => String(d.facultyId || '')))];
    const known = new Map((await Faculty.find({ facultyId: { $in: facultyIds } }, 'facultyId name').lean()).map((f) => [f.facultyId, f]));
    const rooms = new Set((await Room.find({}, 'roomNumber').lean()).map((r) => r.roomNumber));
    const clean = [];
    for (const d of duties) {
      const faculty = known.get(String(d.facultyId || ''));
      if (!faculty) return res.status(400).json({ message: `Unknown faculty: ${d.facultyId}` });
      if (!rooms.has(String(d.room || ''))) return res.status(400).json({ message: `Unknown room: ${d.room}` });
      const date = String(d.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date).getTime())) return res.status(400).json({ message: `Invalid date: ${d.date}` });
      if (!['FN', 'AN'].includes(d.session)) return res.status(400).json({ message: 'Session must be FN or AN' });
      clean.push({ facultyId: faculty.facultyId, facultyName: faculty.name, room: String(d.room), date, session: d.session });
    }
    // Same person twice in one request
    const seen = new Set();
    for (const d of clean) {
      const key = `${d.facultyId}|${d.date}|${d.session}`;
      if (seen.has(key)) return res.status(409).json({ message: `${d.facultyName} is listed twice for ${d.date} ${d.session}.` });
      seen.add(key);
    }
    // Check + insert under the same per-slot locks that auto-assign uses
    const { withLocks } = require('../utils/locks');
    return await withLocks(clean.map((d) => `duties|${d.date}|${d.session}`), async () => {
      const clash = await Duty.findOne({ $or: clean.map((d) => ({ facultyId: d.facultyId, date: d.date, session: d.session })) }).lean();
      if (clash) return res.status(409).json({ message: `${clash.facultyName} already has a duty on ${clash.date} ${clash.session} (room ${clash.room}).` });
      const savedDuties = await Duty.insertMany(clean);
      return res.status(201).json(savedDuties);
    });
  } catch (error) {
    res.status(500).json({ message: 'Error saving duties', error });
  }
};

exports.updateDuty = async (req, res) => {
  try {
    const duty = await Duty.findById(req.params.id);
    if (!duty) return res.status(404).json({ message: 'Duty not found' });
    Object.keys(req.body).forEach(key => { duty[key] = req.body[key]; });
    const updatedDuty = await duty.save();
    res.json(updatedDuty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteDuty = async (req, res) => {
  try {
    const duty = await Duty.findByIdAndDelete(req.params.id);
    if (!duty) return res.status(404).json({ message: 'Duty not found' });
    res.json({ message: 'Duty deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getByRange = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    // Duty.date is a 'YYYY-MM-DD' string, so compare strings (Date bounds never matched)
    const day = (v) => (v ? new Date(v).toISOString().slice(0, 10) : null);
    const range = {};
    if (day(startDate)) range.$gte = day(startDate);
    if (day(endDate)) range.$lte = day(endDate);
    const duties = await Duty.find(Object.keys(range).length ? { date: range } : {})
      .sort({ date: 1, session: 1, room: 1 });
    res.json(duties);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/**
 * Generates invigilation duties for an exam's date + session.
 * - One invigilator per 30 candidates, counted per ROOM (a room shared by
 *   several courses no longer gets one invigilator per course).
 * - Rooms that already have enough invigilators are left alone, and faculty
 *   already on duty in this slot are never booked twice (safe to re-run).
 * - Teachers of a course written in the room are preferred.
 */
exports.generate = async (req, res) => {
  try {
    const examDoc = await Exam.findById(req.params.examId);
    if (!examDoc) return res.status(404).json({ message: 'Exam not found' });
    return generateForSlot(examDoc.date.toISOString().split('T')[0], examDoc.session, res);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

// POST /api/duties/generate-slot { date: 'YYYY-MM-DD', session: 'FN' | 'AN' } — used by the Duties page
exports.generateSlot = async (req, res) => {
  const { date, session } = req.body;
  if (!date || !['FN', 'AN'].includes(session)) return res.status(400).json({ message: 'date and session (FN/AN) are required' });
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return res.status(400).json({ message: 'Invalid date' });
  try {
    return await generateForSlot(parsed.toISOString().slice(0, 10), session, res);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

async function generateForSlot(dayKey, examSession, res) {
  // One generation per slot at a time, so two clicks can't book the same faculty twice
  return require('../utils/locks').withLock(`duties|${dayKey}|${examSession}`, async () => {
    const examDoc = { session: examSession };
    const start = new Date(`${dayKey}T00:00:00.000Z`);
    const end = new Date(`${dayKey}T23:59:59.999Z`);
    const [seatingArrangements, activeProfiles, inactiveUsers, existing] = await Promise.all([
      SeatingArrangement.find({ date: { $gte: start, $lte: end }, session: examDoc.session }).lean(),
      Faculty.find({ isActive: { $ne: false } }).lean(),
      require('../models/User').find({ isActive: false }, 'userId').lean(),
      Duty.find({ date: dayKey, session: examDoc.session }).lean(),
    ]);
    if (!seatingArrangements.length) {
      return res.status(400).json({ message: 'No seating arrangement for this exam slot yet. Generate seating first.' });
    }
    // Deactivated logins are excluded even if their profile wasn't updated
    const inactive = new Set(inactiveUsers.map((u) => u.userId));
    const allFaculty = activeProfiles.filter((f) => !inactive.has(f.facultyId));

    // Merge arrangements by room
    const rooms = new Map();
    seatingArrangements.forEach((arr) => {
      const room = rooms.get(arr.roomNumber) || { roomNumber: arr.roomNumber, students: 0, courses: new Set() };
      room.students += arr.students?.length || 0;
      (arr.students || []).forEach((s) => s.courseCode && room.courses.add(String(s.courseCode).toUpperCase()));
      if (arr.courseCode) room.courses.add(String(arr.courseCode).toUpperCase());
      rooms.set(arr.roomNumber, room);
    });

    const busy = new Set(existing.map((d) => d.facultyId));
    const perRoom = new Map();
    existing.forEach((d) => perRoom.set(d.room, (perRoom.get(d.room) || 0) + 1));

    const shuffle = (array) => {
      for (let i = array.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
      }
      return array;
    };
    const teachesCourse = (f, codes) => (f.courseCode && codes.has(String(f.courseCode).toUpperCase()))
      || (Array.isArray(f.classesHandled) && f.classesHandled.some((c) => c.courseCode && codes.has(String(c.courseCode).toUpperCase())));
    // HoD and coordinators run the exams, so ordinary faculty are picked first;
    // they're only used if nobody else is free.
    const isStaff = (f) => (f.roles || []).some((r) => r === 'hod' || r === 'coordinator');
    const pool = [...shuffle(allFaculty.filter((f) => !isStaff(f))), ...shuffle(allFaculty.filter(isStaff))];

    const duties = [];
    const shortfall = [];
    for (const room of [...rooms.values()].sort((a, b) => String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, { numeric: true }))) {
      const needed = Math.max(1, Math.ceil(room.students / 30)) - (perRoom.get(room.roomNumber) || 0);
      for (let i = 0; i < needed; i += 1) {
        const pick = pool.find((f) => !busy.has(f.facultyId) && teachesCourse(f, room.courses))
          || pool.find((f) => !busy.has(f.facultyId));
        if (!pick) {
          shortfall.push(room.roomNumber);
          break;
        }
        busy.add(pick.facultyId);
        duties.push({ facultyId: pick.facultyId, facultyName: pick.name, room: room.roomNumber, date: dayKey, session: examDoc.session });
      }
    }

    if (duties.length) await Duty.insertMany(duties);
    return res.status(201).json({
      message: duties.length ? `Generated ${duties.length} invigilation duty(ies)` : 'Every room already has enough invigilators',
      created: duties.length,
      shortfallRooms: [...new Set(shortfall)],
    });
  });
}

exports.getDates = async (req, res) => {
  try {
    const dateSessions = await Exam.aggregate([
      { $group: { _id: { date: '$date', session: '$session' } } },
      { $project: { date: '$_id.date', session: '$_id.session', _id: 0 } },
      { $sort: { date: 1, session: 1 } }
    ]);
    res.json(dateSessions);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching dates and sessions', error });
  }
};

exports.getRooms = async (req, res) => {
  const { date, session } = req.query;
  if (!date || !session) return res.status(400).json({ message: 'Date and session are required' });
  try {
    const startOfDay = new Date(date);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date(startOfDay);
    endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);

    let rooms = await SeatingArrangement.distinct('roomNumber', {
      date: { $gte: startOfDay, $lt: endOfDay },
      session
    });

    if (!rooms || rooms.length === 0) {
      const allRooms = await Room.find().sort({ floor: 1, roomNumber: 1 });
      rooms = allRooms.map(r => r.roomNumber);
    }
    res.json(rooms);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching rooms', error: error.message });
  }
};

exports.getByFaculty = async (req, res) => {
  try {
    const { facultyId } = req.params;
    const duties = await Duty.find({ facultyId }).sort({ date: 1 });
    res.json(duties);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching faculty duties', error: error.message });
  }
};

/**
 * Marks a duty completed / not completed. The duty must exist, and the record is
 * always attributed to the faculty the duty belongs to. A faculty member can only
 * mark their own duties; coordinators/admin can mark anyone's.
 */
exports.markCompleted = async (req, res) => {
  try {
    const { status } = req.body;
    const dutyId = typeof req.body.dutyId === 'string' ? req.body.dutyId : null; // no query operators
    if (!dutyId || !/^[a-f\d]{24}$/i.test(dutyId) || !['completed', 'not completed'].includes(status)) {
      return res.status(400).json({ message: 'Invalid data' });
    }
    const duty = await Duty.findById(dutyId).lean();
    if (!duty) return res.status(404).json({ message: 'Duty not found' });

    const { loadFacultyRoles } = require('../middleware/roles');
    const roles = await loadFacultyRoles(req);
    const isCoordinator = roles.includes('coordinator') || roles.includes('admin');
    const me = req.faculty?.facultyId || req.user?.userId;
    if (!isCoordinator && duty.facultyId !== me) {
      return res.status(403).json({ message: 'You can only update your own duties.' });
    }

    const result = await CompletedDuty.findOneAndUpdate(
      { dutyId },
      {
        dutyId,
        facultyId: duty.facultyId,
        facultyName: duty.facultyName,
        dutyDetails: { date: duty.date, session: duty.session, courseName: duty.courseName || '' },
        status,
        updatedAt: new Date(),
      },
      { upsert: true, new: true }
    );
    res.status(200).json(result);
  } catch (error) {
    console.error('Error marking duty:', error);
    res.status(500).json({ message: 'Server error while marking duty.' });
  }
};

exports.removeCompleted = async (req, res) => {
  try {
    const { dutyId } = req.params;
    const result = await CompletedDuty.findOneAndDelete({ dutyId });
    if (!result) return res.status(404).json({ message: 'Completed duty record not found' });
    res.status(200).json({ message: 'Completed duty record removed successfully' });
  } catch (error) {
    console.error('Error removing completed duty record:', error);
    res.status(500).json({ message: 'Server error while removing completed duty record.' });
  }
};

exports.getCompleted = async (req, res) => {
  try {
    const records = await CompletedDuty.find({});
    res.json(records);
  } catch (error) {
    console.error('Error fetching completed duties:', error);
    res.status(500).json({ message: 'Server error while fetching completed duties.' });
  }
};

// POST /api/duties/:id/complete — same rules as markCompleted (was always a 500: dutyId was never set)
exports.complete = async (req, res) => {
  req.body = { dutyId: req.params.id, status: 'completed' };
  return exports.markCompleted(req, res);
};
