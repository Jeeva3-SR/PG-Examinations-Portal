const StudentInput = require('../models/StudentInput');
const SeatingArrangement = require('../models/SeatingArrangement');
const Duty = require('../models/Duty');
const { formatDateKey, getUtcDayBounds } = require('./examHelpers');

/**
 * Seating plans that belong to this exam only:
 *  - plans generated from this exam's student inputs (entryRef), or
 *  - legacy plans with the same course/slot whose entry isn't linked to ANOTHER exam
 *    (so cancelling the Regular paper doesn't remove the Arrear paper's seating).
 */
async function findExamSeating(examDoc) {
  const studentInputs = await StudentInput.find({ examRef: examDoc._id }, '_id').lean();
  const entryIds = studentInputs.map((si) => String(si._id));
  const { start, end } = getUtcDayBounds(examDoc.date);

  const sameSlot = await SeatingArrangement.find(
    { courseCode: examDoc.courseCode, session: examDoc.session, date: { $gte: start, $lte: end } },
    '_id entryRef roomNumber',
  ).lean();
  const byEntry = entryIds.length
    ? await SeatingArrangement.find({ entryRef: { $in: entryIds } }, '_id entryRef roomNumber').lean()
    : [];

  const otherEntryIds = sameSlot.map((a) => a.entryRef).filter((id) => id && !entryIds.includes(String(id)));
  const otherLinked = otherEntryIds.length
    ? new Set((await StudentInput.find({ _id: { $in: otherEntryIds }, examRef: { $ne: examDoc._id } }, '_id examRef').lean())
      .filter((si) => si.examRef).map((si) => String(si._id)))
    : new Set();
  const legacy = sameSlot.filter((a) => !a.entryRef || (!entryIds.includes(String(a.entryRef)) && !otherLinked.has(String(a.entryRef))));

  const all = new Map([...byEntry, ...legacy].map((a) => [String(a._id), a]));
  return { studentInputs, arrangements: [...all.values()] };
}

/** Duties in rooms that would be left with no other exam in this slot. */
async function findOrphanedDuties(examDoc, arrangementIds, rooms) {
  if (!rooms.length) return [];
  const { start, end } = getUtcDayBounds(examDoc.date);
  const dateKey = formatDateKey(examDoc.date);
  const stillUsed = new Set((await SeatingArrangement.find(
    { roomNumber: { $in: rooms }, session: examDoc.session, date: { $gte: start, $lte: end }, _id: { $nin: arrangementIds } },
    'roomNumber',
  ).lean()).map((a) => a.roomNumber));
  const freedRooms = rooms.filter((r) => !stillUsed.has(r));
  if (!freedRooms.length) return [];
  return Duty.find({ date: dateKey, session: examDoc.session, room: { $in: freedRooms } }, '_id').lean();
}

async function getExamDeleteImpact(examDoc) {
  const { studentInputs, arrangements } = await findExamSeating(examDoc);
  const rooms = [...new Set(arrangements.map((a) => a.roomNumber))];
  const duties = await findOrphanedDuties(examDoc, arrangements.map((a) => a._id), rooms);
  const hasSeating = arrangements.length > 0;
  const hasDuties = duties.length > 0;
  return {
    hasStudents: studentInputs.length > 0,
    hasSeating,
    hasDuties,
    hasAllocations: hasSeating || hasDuties,
    studentInputCount: studentInputs.length,
    seatingCount: arrangements.length,
    dutyCount: duties.length,
  };
}

/**
 * Removes this exam's seating, and invigilation duties only for rooms that no
 * other exam in the slot still uses. Student inputs are kept.
 */
async function cleanupExamRelatedData(examDoc) {
  const { studentInputs, arrangements } = await findExamSeating(examDoc);
  const ids = arrangements.map((a) => a._id);
  const rooms = [...new Set(arrangements.map((a) => a.roomNumber))];
  const duties = await findOrphanedDuties(examDoc, ids, rooms);

  const seatingResult = ids.length ? await SeatingArrangement.deleteMany({ _id: { $in: ids } }) : { deletedCount: 0 };
  const dutyResult = duties.length ? await Duty.deleteMany({ _id: { $in: duties.map((d) => d._id) } }) : { deletedCount: 0 };

  return {
    studentInputsPreserved: studentInputs.length,
    seatingDeleted: seatingResult.deletedCount,
    dutiesDeleted: dutyResult.deletedCount,
  };
}

module.exports = {
  getExamDeleteImpact,
  cleanupExamRelatedData,
};
