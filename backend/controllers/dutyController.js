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
    const savedDuties = await Duty.insertMany(duties);
    res.status(201).json(savedDuties);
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
  {
    const examDoc = { session: examSession };
    const start = new Date(`${dayKey}T00:00:00.000Z`);
    const end = new Date(`${dayKey}T23:59:59.999Z`);
    const [seatingArrangements, allFaculty, existing] = await Promise.all([
      SeatingArrangement.find({ date: { $gte: start, $lte: end }, session: examDoc.session }).lean(),
      Faculty.find().lean(),
      Duty.find({ date: dayKey, session: examDoc.session }).lean(),
    ]);
    if (!seatingArrangements.length) {
      return res.status(400).json({ message: 'No seating arrangement for this exam slot yet. Generate seating first.' });
    }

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
  }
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

exports.markCompleted = async (req, res) => {
  try {
    let { dutyId, facultyId, facultyName, status } = req.body;
    if (!dutyId || !facultyId || !['completed', 'not completed'].includes(status)) {
      return res.status(400).json({ message: 'Invalid data' });
    }
    if (!facultyName) {
      const faculty = await Faculty.findOne({ facultyId });
      if (!faculty) return res.status(404).json({ message: 'Faculty not found' });
      facultyName = faculty.name;
    }
    const result = await CompletedDuty.findOneAndUpdate(
      { dutyId },
      { facultyId, facultyName, status, updatedAt: new Date() },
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

exports.complete = async (req, res) => {
  try {
    const duty = await Duty.findById(req.params.id);
    if (!duty) return res.status(404).json({ message: 'Duty not found' });

    const completedDuty = new CompletedDuty({
      facultyId: duty.facultyId,
      facultyName: duty.facultyName,
      dutyDetails: { date: duty.date, session: duty.session, courseName: duty.courseName },
      status: 'completed',
    });
    await completedDuty.save();
    res.status(201).json({ message: 'Duty marked as complete' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
