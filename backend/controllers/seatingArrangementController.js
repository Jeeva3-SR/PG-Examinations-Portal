const Room = require('../models/Room');
const SeatingArrangement = require('../models/SeatingArrangement');
const RoomLayout = require('../models/RoomLayout');
const StudentInput = require('../models/StudentInput');
const Faculty = require('../models/Faculty');
const { allocateAcrossRooms, capacityFor, normalizeStrategy, STRATEGIES, buildSeatPool } = require('../utils/seatMappingEngine');
const { getUtcDayBounds } = require('../utils/examHelpers');
const { getRoomAvailability } = require('../utils/roomBooking');
const { describeActor } = require('../middleware/roles');
const { withLock } = require('../utils/locks');
const { formatDateKey } = require('../utils/examHelpers');

const STUDENT_FILES = [
  { status: 'cegRegularStatus', key: 'cegRegularKey', label: 'CEG Regular', type: 'Regular' },
  { status: 'cegArrearStatus', key: 'cegArrearKey', label: 'CEG Arrear', type: 'Arrear' },
  { status: 'mitRegularStatus', key: 'mitRegularKey', label: 'MIT Regular', type: 'Regular' },
  { status: 'mitArrearStatus', key: 'mitArrearKey', label: 'MIT Arrear', type: 'Arrear' },
];

const slotQuery = (date, session) => {
  const { start, end } = getUtcDayBounds(date);
  return { date: { $gte: start, $lte: end }, session };
};

const pickColumn = (row, names, fallbackIndex) => {
  for (const name of names) {
    if (row[name] !== undefined && String(row[name]).trim() !== '') return row[name];
  }
  // Case-insensitive match on header names
  const keys = Object.keys(row);
  const found = keys.find((k) => names.some((n) => k.trim().toLowerCase() === n.toLowerCase()));
  if (found) return row[found];
  return Object.values(row)[fallbackIndex] ?? '';
};

async function readStudentLists(entry) {
  const { getFileBuffer } = require('../utils/s3');
  const XLSX = require('xlsx');
  const uploaded = STUDENT_FILES.filter((f) => entry[f.status] === 'uploaded' && entry[f.key]);
  const lists = await Promise.all(uploaded.map(async (f) => {
    try {
      const buffer = await getFileBuffer(String(entry._id), f.status);
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      return rows.flatMap((row) => {
        const regNo = String(pickColumn(row, ['Register Number', 'Register No', 'Reg No', 'RegNo', 'Reg. No', 'Roll Number', 'RollNo'], 0)).trim();
        const name = String(pickColumn(row, ['Name', 'Student Name', 'StudentName', 'Student'], 1)).trim();
        return regNo ? [{ regNo, name, category: f.label, candidateType: f.type }] : [];
      });
    } catch (e) {
      console.warn(`Skipping ${f.label}: ${e.message}`);
      return [];
    }
  }));
  // Remove duplicate register numbers (same student listed twice)
  const seen = new Set();
  return lists.flat().filter((s) => (seen.has(s.regNo) ? false : (seen.add(s.regNo), true)));
}

/** Seats already used in a room for the slot by OTHER courses (so courses can share a hall). */
async function occupiedSeatsFor(roomNumber, date, session, excludeEntryId) {
  const others = await SeatingArrangement.find({ ...slotQuery(date, session), roomNumber }, 'entryRef students.seatNo students.seatId').lean();
  return others
    .filter((arr) => String(arr.entryRef) !== String(excludeEntryId))
    .flatMap((arr) => arr.students.flatMap((s) => [s.seatNo, s.seatId].filter(Boolean).map(String)));
}

async function loadRoomForAllocation(roomRef, date, session, excludeEntryId) {
  const roomNumber = roomRef.name || roomRef.roomNumber;
  const roomDoc = await Room.findOne({ roomNumber });
  const layout = roomDoc ? await RoomLayout.findOne({ room: roomDoc._id, isCurrent: true }).lean() : null;
  return {
    name: roomNumber,
    floor: roomDoc?.floor || '',
    capacity: Number(roomRef.capacity) || roomDoc?.calculatedCapacity || roomDoc?.capacity || 0,
    layoutElements: Array.isArray(layout?.elements) ? layout.elements : [],
    occupiedSeats: await occupiedSeatsFor(roomNumber, date, session, excludeEntryId),
  };
}

exports.getStrategies = (req, res) => {
  res.json([
    { value: 'round-robin', label: 'Grid order (front to back)' },
    { value: 'two-students-per-bench', label: 'Two per bench' },
    { value: 'one-student-per-bench', label: 'One per bench' },
    { value: 'alternate-bench', label: 'Alternate benches' },
    { value: 'serial-lab', label: 'Serial (lab systems)' },
    { value: 'spread', label: 'Spread out (BookMyShow / redBus style)' },
  ].filter((s) => STRATEGIES.includes(s.value)));
};

exports.getRooms = async (req, res) => {
  try {
    const rooms = await Room.find();
    res.json(rooms);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch rooms' });
  }
};

// GET /api/seating-arrangement/room-availability?date&session[&entryId] (item 10)
exports.getRoomAvailability = async (req, res) => {
  const { entryId, strategy } = req.query;
  let { date, session } = req.query;
  try {
    if ((!date || !session) && entryId) {
      const entry = await StudentInput.findById(entryId, 'date session').lean();
      if (entry) {
        date = entry.date;
        session = entry.session;
      }
    }
    if (!date || !session) return res.status(400).json({ error: 'date and session (or entryId) are required' });
    const result = await getRoomAvailability(date, session, { excludeEntryId: entryId });
    if (strategy) {
      // Seats usable with the chosen strategy (e.g. one per bench halves a room)
      await Promise.all(result.rooms.map(async (room) => {
        const layout = await RoomLayout.findOne({ room: room._id, isCurrent: true }, 'elements').lean();
        const occupied = await occupiedSeatsFor(room.roomNumber, date, session, entryId);
        room.strategyCapacity = room.status === 'booked-external' ? 0 : capacityFor(layout?.elements || [], strategy, room.capacity, occupied);
      }));
    }
    res.json({ ...result, date, session });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getRoomSummary = async (req, res) => {
  const { date, session, room } = req.query;
  if (!date || !session || !room) {
    return res.status(400).json({ message: 'Date, session, and room are required' });
  }
  try {
    const arrangements = await SeatingArrangement.find({ ...slotQuery(date, session), roomNumber: room });
    // A room can now hold several courses in the same slot
    const studentCount = arrangements.reduce((sum, a) => sum + a.students.length, 0);
    res.json({ studentCount, courses: arrangements.map((a) => a.courseCode) });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching room summary', error: error.message });
  }
};

/**
 * POST /api/seating-arrangement/generate-from-excel
 * body: { entryId, rooms: [{name, capacity}], strategy, candidateMode: 'mixed'|'separate', skipUnavailable }
 */
exports.generateFromExcel = async (req, res) => {
  const { entryId, rooms } = req.body;
  if (!entryId || !Array.isArray(rooms) || !rooms.length) {
    return res.status(400).json({ error: 'entryId and rooms array are required' });
  }
  if (!/^[a-f\d]{24}$/i.test(String(entryId))) return res.status(400).json({ error: 'Invalid entryId' });
  const entry = await StudentInput.findById(entryId, 'date session').lean().catch(() => null);
  if (!entry) return res.status(404).json({ error: 'Entry not found' });
  // One generation per exam slot at a time: plans in the same slot share rooms
  return withLock(`seating|${formatDateKey(entry.date)}|${entry.session}`, () => generateFromExcelLocked(req, res));
};

async function generateFromExcelLocked(req, res) {
  const { entryId, rooms, strategy, seatStrategy, candidateMode = 'mixed', skipUnavailable = true } = req.body;
  const chosenStrategy = normalizeStrategy(strategy || seatStrategy);
  try {
    const entry = await StudentInput.findById(entryId);
    if (!entry) return res.status(404).json({ error: 'Entry not found' });

    const allStudents = await readStudentLists(entry);
    if (!allStudents.length) {
      return res.status(404).json({ error: 'No student data found in uploaded files' });
    }

    // Item 10: leave out rooms the booking module says are taken
    let warnings = [];
    let roomRefs = rooms;
    if (skipUnavailable) {
      const availability = await getRoomAvailability(entry.date, entry.session, { excludeEntryId: entryId });
      const byNumber = new Map(availability.rooms.map((r) => [r.roomNumber, r]));
      roomRefs = rooms.filter((r) => {
        const info = byNumber.get(r.name || r.roomNumber);
        if (info && info.status === 'booked-external') {
          warnings.push(`Room ${info.roomNumber} is booked in the room booking module${info.booking?.purpose ? ` (${info.booking.purpose})` : ''} and was skipped.`);
          return false;
        }
        return true;
      });
      if (availability.bookingModule.error) warnings.push(`Room booking module unreachable: ${availability.bookingModule.error}`);
    }

    const allocRooms = await Promise.all(roomRefs.map((r) => loadRoomForAllocation(r, entry.date, entry.session, entryId)));
    const options = { avoidSameBenchCategory: true, strategy: chosenStrategy };

    // Item 9: keep Regular and Arrear candidates in separate rooms when asked
    let arrangements = [];
    let unplaced = [];
    if (candidateMode === 'separate') {
      const regular = allStudents.filter((s) => s.candidateType === 'Regular');
      const arrear = allStudents.filter((s) => s.candidateType === 'Arrear');
      const first = allocateAcrossRooms(regular, allocRooms, options);
      const usedRooms = new Set(first.arrangements.map((a) => a.roomName));
      const second = allocateAcrossRooms(arrear, allocRooms.filter((r) => !usedRooms.has(r.name)), options);
      arrangements = [
        ...first.arrangements.map((a) => ({ ...a, candidateType: 'Regular' })),
        ...second.arrangements.map((a) => ({ ...a, candidateType: 'Arrear' })),
      ];
      unplaced = [...first.unplaced, ...second.unplaced];
    } else {
      const result = allocateAcrossRooms(allStudents, allocRooms, options);
      arrangements = result.arrangements.map((a) => ({
        ...a,
        candidateType: new Set(a.students.map((s) => s.candidateType)).size > 1 ? 'Mixed' : (a.students[0]?.candidateType || 'Mixed'),
      }));
      unplaced = result.unplaced;
    }

    const actor = describeActor(req);
    const floorByRoom = new Map(allocRooms.map((r) => [r.name, r.floor]));
    await SeatingArrangement.deleteMany({ entryRef: entryId });
    const dateObj = entry.date instanceof Date ? entry.date : new Date(entry.date);
    const docs = arrangements.map((r) => ({
      entryRef: entryId,
      roomNumber: r.roomName,
      floor: floorByRoom.get(r.roomName) || '',
      date: dateObj,
      session: entry.session,
      courseCode: entry.courseCode,
      specialization: entry.specialization,
      strategy: chosenStrategy,
      candidateType: r.candidateType,
      generatedBy: actor,
      students: r.students.map((s) => ({
        studentName: s.name,
        regNo: s.regNo,
        courseCode: entry.courseCode,
        specialization: entry.specialization,
        category: s.category,
        seatNo: s.seatNo,
        seatId: s.seatId,
      })),
    }));
    if (docs.length) await SeatingArrangement.insertMany(docs);

    if (unplaced.length) {
      warnings.push(`${unplaced.length} student(s) could not be seated — add more rooms or pick a strategy that uses more seats.`);
    }

    res.json({
      arrangements,
      totalStudents: allStudents.length,
      seated: allStudents.length - unplaced.length,
      unplaced: unplaced.map((s) => ({ regNo: s.regNo, name: s.name, category: s.category })),
      roomsUsed: arrangements.length,
      strategy: chosenStrategy,
      candidateMode,
      generatedBy: actor,
      date: entry.date,
      session: entry.session,
      courseCode: entry.courseCode,
      warnings,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate seating plan', details: err.message });
  }
}

exports.getByEntry = async (req, res) => {
  try {
    const docs = await SeatingArrangement.find({ entryRef: req.params.entryId }).sort({ roomNumber: 1 });
    res.json(docs);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch seating plan', details: err.message });
  }
};

exports.getByRoom = async (req, res) => {
  try {
    const { roomNumber } = req.params;
    if (!roomNumber) return res.status(400).json({ error: 'Room number is required' });
    const arrangements = await SeatingArrangement.find({ roomNumber }).sort({ createdAt: -1 });
    res.json({ arrangements });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch seating arrangements for room', details: err.message });
  }
};

exports.getByDateSession = async (req, res) => {
  try {
    const { date, session } = req.query;
    if (!date || !session) return res.status(400).json({ error: 'Date and session are required' });
    const arrangements = await SeatingArrangement.find(slotQuery(date, session)).sort({ roomNumber: 1, courseCode: 1 });
    res.json({ arrangements });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/** POST /api/seating-arrangement/generate { date, session } — loads the saved plan for a slot. */
exports.generateSeating = async (req, res) => {
  const { date, session } = req.body;
  if (!date || !session) return res.status(400).json({ error: 'Date and session are required' });
  try {
    const arrangements = await SeatingArrangement.find(slotQuery(date, session)).sort({ roomNumber: 1, courseCode: 1 }).lean();
    if (!arrangements.length) {
      return res.status(404).json({
        error: 'No seating arrangements found for the selected date and session. Please upload student lists and generate the seating plan from the Student Input page first.',
      });
    }
    res.json({
      message: 'Seating arrangement loaded successfully',
      arrangements,
      roomsUsed: new Set(arrangements.map((a) => a.roomNumber)).size,
      totalStudents: arrangements.reduce((sum, r) => sum + r.students.length, 0),
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve seating arrangement', details: err.message });
  }
};

/**
 * GET /api/seating-arrangement/print-info?date&session — signatory details for the PDF (item 16):
 * the HoD (signature space) and the coordinator who generated the plan.
 */
exports.getPrintInfo = async (req, res) => {
  try {
    const { date, session } = req.query;
    const hod = await Faculty.findOne({ roles: 'hod' }, 'name department').lean();
    let generatedBy = null;
    if (date && session) {
      const latest = await SeatingArrangement.findOne(slotQuery(date, session)).sort({ updatedAt: -1 }).lean();
      generatedBy = latest?.generatedBy || null;
    }
    res.json({
      hod: hod ? { name: hod.name, department: hod.department } : null,
      generatedBy,
      printedBy: describeActor(req),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * GET /api/seating-arrangement/room-map?date&session&room  (item 13)
 * Seat-by-seat view of one room for a slot, for the BookMyShow-style picker.
 */
exports.getRoomMap = async (req, res) => {
  const { date, session, room } = req.query;
  if (!date || !session || !room) return res.status(400).json({ error: 'date, session and room are required' });
  try {
    const roomDoc = await Room.findOne({ roomNumber: room }).lean();
    if (!roomDoc) return res.status(404).json({ error: 'Room not found' });
    const layout = await RoomLayout.findOne({ room: roomDoc._id, isCurrent: true }).lean();
    const arrangements = await SeatingArrangement.find({ ...slotQuery(date, session), roomNumber: room }).lean();

    const occupant = new Map();
    arrangements.forEach((arr) => arr.students.forEach((s) => {
      const info = { arrangementId: arr._id, regNo: s.regNo, studentName: s.studentName, courseCode: s.courseCode, category: s.category };
      occupant.set(String(s.seatId || ''), info);
      occupant.set(`label:${s.seatNo}`, info);
    }));

    const elements = layout?.elements || [];
    let seats;
    if (elements.length) {
      // Number unlabelled seats the same way the seat engine does (counting available seats only)
      let availableIndex = 0;
      seats = elements
        .filter((el) => el.type === 'Seat' || el.type === 'Bench')
        .map((el) => {
          const isAvailable = el.status === 'Available';
          const fallback = isAvailable ? String(++availableIndex) : '—';
          const label = String(el.label || '').trim() || fallback;
          const who = occupant.get(String(el.id)) || occupant.get(`label:${label}`) || null;
          return {
            seatId: String(el.id),
            label,
            x: el.x, y: el.y, width: el.width, height: el.height,
            benchId: el.benchId || '',
            status: el.status !== 'Available' ? 'blocked' : (who ? 'occupied' : 'free'),
            occupant: who,
          };
        });
    } else {
      // No drawn layout: simple numbered grid, 6 per row
      const capacity = roomDoc.calculatedCapacity || roomDoc.capacity || 0;
      seats = Array.from({ length: capacity }, (_, i) => {
        const label = String(i + 1);
        const who = occupant.get(`label:${label}`) || null;
        return { seatId: label, label, x: i % 6, y: Math.floor(i / 6), width: 1, height: 1, benchId: '', status: who ? 'occupied' : 'free', occupant: who };
      });
    }

    // Students whose seat isn't in the current layout (layout changed after seating)
    const shownRegNos = new Set(seats.filter((s) => s.occupant).map((s) => s.occupant.regNo));
    const orphanedStudents = arrangements.flatMap((a) => a.students
      .filter((s) => !shownRegNos.has(s.regNo))
      .map((s) => ({ regNo: s.regNo, studentName: s.studentName, courseCode: s.courseCode, oldSeat: s.seatNo })));

    res.json({
      orphanedStudents,
      room: { roomNumber: roomDoc.roomNumber, floor: roomDoc.floor, capacity: roomDoc.calculatedCapacity || roomDoc.capacity, hasLayout: elements.length > 0 },
      seats,
      totals: {
        seats: seats.filter((s) => s.status !== 'blocked').length,
        occupied: seats.filter((s) => s.status === 'occupied').length,
        free: seats.filter((s) => s.status === 'free').length,
      },
      courses: arrangements.map((a) => ({ arrangementId: a._id, courseCode: a.courseCode, count: a.students.length, candidateType: a.candidateType, needsRegeneration: !!a.needsRegeneration })),
      needsRegeneration: arrangements.some((a) => a.needsRegeneration),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * PUT /api/seating-arrangement/move-seat  (item 13)
 * body: { date, session, room, regNo, targetSeatId | targetLabel }
 * Moves a student to a free seat, or swaps with the student already sitting there.
 */
exports.moveSeat = async (req, res) => {
  const { date, session } = req.body;
  if (!date || !session) return res.status(400).json({ error: 'date, session, room, regNo and a target seat are required' });
  if (Number.isNaN(new Date(date).getTime())) return res.status(400).json({ error: 'Invalid date' });
  return withLock(`seating|${formatDateKey(date)}|${session}`, () => moveSeatLocked(req, res));
};

async function moveSeatLocked(req, res) {
  const { date, session, room, regNo, targetSeatId, targetLabel } = req.body;
  if (!date || !session || !room || !regNo || (!targetSeatId && !targetLabel)) {
    return res.status(400).json({ error: 'date, session, room, regNo and a target seat are required' });
  }
  try {
    const roomDoc = await Room.findOne({ roomNumber: room }).lean();
    if (!roomDoc) return res.status(404).json({ error: 'Room not found' });
    const layout = await RoomLayout.findOne({ room: roomDoc._id, isCurrent: true }).lean();

    // Resolve the target seat
    let target;
    if (layout?.elements?.length) {
      const pool = buildSeatPool(layout.elements);
      target = pool.find((s) => (targetSeatId && s.id === String(targetSeatId)) || (targetLabel && s.label === String(targetLabel)));
      if (!target) return res.status(400).json({ error: 'Target seat does not exist or is not available in this room layout.' });
    } else {
      const label = String(targetLabel || targetSeatId);
      const capacity = roomDoc.calculatedCapacity || roomDoc.capacity || 0;
      if (!(Number(label) >= 1 && Number(label) <= capacity)) return res.status(400).json({ error: 'Target seat number is outside the room capacity.' });
      target = { id: label, label };
    }

    const arrangements = await SeatingArrangement.find({ ...slotQuery(date, session), roomNumber: room });
    let mover = null;
    let occupant = null;
    arrangements.forEach((arr) => arr.students.forEach((s) => {
      if (s.regNo === regNo) mover = { arr, s };
      if ((s.seatId && s.seatId === target.id) || s.seatNo === target.label) occupant = { arr, s };
    }));
    if (!mover) return res.status(404).json({ error: `Student ${regNo} is not seated in room ${room} for this slot.` });
    if (occupant && occupant.s.regNo === regNo) return res.json({ message: 'Student is already in that seat.' });

    const from = { seatNo: mover.s.seatNo, seatId: mover.s.seatId };
    mover.s.seatNo = target.label;
    mover.s.seatId = target.id;
    if (occupant) {
      occupant.s.seatNo = from.seatNo;
      occupant.s.seatId = from.seatId;
      occupant.arr.markModified('students');
      await occupant.arr.save();
    }
    mover.arr.markModified('students');
    if (!occupant || String(occupant.arr._id) !== String(mover.arr._id)) await mover.arr.save();

    res.json({
      message: occupant ? `Swapped ${regNo} with ${occupant.s.regNo}.` : `Moved ${regNo} to seat ${target.label}.`,
      swappedWith: occupant ? occupant.s.regNo : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
