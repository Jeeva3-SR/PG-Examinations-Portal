/**
 * Timetable auto-generator (items 6 & 8).
 *
 * Pure function — no database access — so it can be unit tested and the
 * result can be shown to the coordinator as an editable preview before
 * anything is committed.
 *
 * Rules:
 *  - Exams are placed in chronological slots (date x FN/AN) between startDate and endDate.
 *  - Sundays (and optionally Saturdays) and listed holidays are skipped.
 *  - Two exams of the same specialization never fall on the same day,
 *    and are at least `minGapDays` calendar days apart.
 *  - An Arrear/Supplementary paper is placed in the same slot as the Regular paper of
 *    the same course when `arrearWithRegular` is on (same question paper, same time).
 *  - `maxStudentsPerSlot` (optional) caps the total candidates in one slot (hall capacity).
 *  - Slots already used by existing exams count toward the same constraints, so the
 *    generator can fill in courses that are not scheduled yet (item 8).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const toDayKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
};

const dayKeyToDate = (key) => new Date(`${key}T00:00:00.000Z`);

const weekdayName = (key) =>
  dayKeyToDate(key).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

// Exams are grouped by specialization (exams have no semester field, so grouping by
// semester as well would let a new course land on the same day as an existing exam).
// A course shared by several programmes (e.g. from the timetable module, "A / B") belongs to
// every one of those groups, so it is kept off the days of all of them.
const groupKeysOf = (course) => {
  const keys = String(course.specialization || 'General').split(' / ')
    .map((part) => part.trim().toLowerCase()).filter(Boolean);
  return keys.length ? [...new Set(keys)] : ['general'];
};

const daysBetween = (a, b) => Math.round((dayKeyToDate(b) - dayKeyToDate(a)) / DAY_MS);

function buildSlots({ startDate, endDate, sessions, holidays, excludeSundays, excludeSaturdays, maxDays }) {
  const startKey = toDayKey(startDate);
  if (!startKey) throw new Error('A valid startDate is required');
  const endKey = endDate ? toDayKey(endDate) : null;
  if (endDate && !endKey) throw new Error('endDate is not a valid date');
  if (endKey && endKey < startKey) throw new Error('endDate must be on or after startDate');

  const holidaySet = new Set((holidays || []).map(toDayKey).filter(Boolean));
  const slotSessions = (Array.isArray(sessions) ? sessions : ['FN', 'AN']).filter((s) => ['FN', 'AN'].includes(s));
  if (!slotSessions.length) throw new Error('At least one of FN / AN must be selected');

  const slots = [];
  const limit = endKey ? daysBetween(startKey, endKey) + 1 : maxDays;
  for (let offset = 0; offset < limit; offset += 1) {
    const key = toDayKey(new Date(dayKeyToDate(startKey).getTime() + offset * DAY_MS));
    const weekday = dayKeyToDate(key).getUTCDay();
    if (excludeSundays !== false && weekday === 0) continue;
    if (excludeSaturdays && weekday === 6) continue;
    if (holidaySet.has(key)) continue;
    slotSessions.forEach((session) => slots.push({ dayKey: key, session }));
  }
  return slots;
}

function generateTimetable(courses = [], options = {}) {
  const {
    startDate,
    endDate,
    sessions = ['FN', 'AN'],
    holidays = [],
    excludeSundays = true,
    excludeSaturdays = false,
    minGapDays = 1,
    maxStudentsPerSlot = 0,
    arrearWithRegular = true,
    existingExams = [],
    defaultDepartment = '',
  } = options;

  const gap = Math.max(1, Number(minGapDays) || 1);
  const slotCap = Number(maxStudentsPerSlot) || 0;
  // Without an end date, allow up to 120 days of search space.
  const slots = buildSlots({ startDate, endDate, sessions, holidays, excludeSundays, excludeSaturdays, maxDays: 120 });

  const slotLoad = new Map(); // `${day}|${session}` -> students
  const groupDays = new Map(); // groupKey -> Set(dayKey)
  const regularSlotByCourse = new Map(); // courseCode -> slot

  const markGroupDay = (groupKey, dayKey) => {
    if (!groupDays.has(groupKey)) groupDays.set(groupKey, new Set());
    groupDays.get(groupKey).add(dayKey);
  };

  existingExams
    .filter((exam) => exam && exam.status !== 'cancelled')
    .forEach((exam) => {
      const dayKey = toDayKey(exam.date);
      if (!dayKey) return;
      const slotId = `${dayKey}|${exam.session}`;
      slotLoad.set(slotId, (slotLoad.get(slotId) || 0) + (Number(exam.studentCount) || 0));
      groupKeysOf(exam).forEach((key) => markGroupDay(key, dayKey));
      if ((exam.examType || 'Regular') === 'Regular') {
        regularSlotByCourse.set(String(exam.courseCode).toUpperCase(), { dayKey, session: exam.session });
      }
    });

  const groupFits = (groupKeys, dayKey) => groupKeys.every((groupKey) => {
    const days = groupDays.get(groupKey);
    if (!days) return true;
    for (const used of days) {
      if (Math.abs(daysBetween(used, dayKey)) < gap) return false;
    }
    return true;
  });

  const capacityFits = (slotId, count) => !slotCap || (slotLoad.get(slotId) || 0) + count <= slotCap;

  // Regular papers first (they anchor arrear papers), then bigger groups first,
  // then larger classes first so they get the earliest slots.
  const groupSizes = new Map();
  courses.forEach((c) => groupKeysOf(c).forEach((key) => groupSizes.set(key, (groupSizes.get(key) || 0) + 1)));
  // Courses shared by more programmes are the hardest to place, so they go first.
  const weightOf = (c) => groupKeysOf(c).reduce((sum, key) => sum + groupSizes.get(key), 0);
  const typeRank = (t) => (t === 'Regular' ? 0 : 1);
  const ordered = [...courses].sort((a, b) =>
    typeRank(a.examType || 'Regular') - typeRank(b.examType || 'Regular')
    || (weightOf(b) - weightOf(a))
    || ((Number(b.studentCount) || 0) - (Number(a.studentCount) || 0))
    || String(a.courseCode).localeCompare(String(b.courseCode)));

  const scheduled = [];
  const unscheduled = [];

  const place = (course, slot) => {
    const slotId = `${slot.dayKey}|${slot.session}`;
    const count = Number(course.studentCount) || 0;
    slotLoad.set(slotId, (slotLoad.get(slotId) || 0) + count);
    groupKeysOf(course).forEach((key) => markGroupDay(key, slot.dayKey));
    const examType = course.examType || 'Regular';
    if (examType === 'Regular') {
      regularSlotByCourse.set(String(course.courseCode).toUpperCase(), slot);
    }
    scheduled.push({
      date: dayKeyToDate(slot.dayKey).toISOString(),
      day: weekdayName(slot.dayKey),
      session: slot.session,
      courseCode: String(course.courseCode).trim().toUpperCase(),
      courseName: String(course.courseName || '').trim(),
      specialization: String(course.specialization || '').trim() || 'General',
      department: String(course.department || defaultDepartment || '').trim(),
      examType,
      semester: course.semester || '',
      studentCount: count,
      source: 'auto-generated',
      needsReview: !course.courseName || !(course.department || defaultDepartment),
    });
  };

  ordered.forEach((course) => {
    const examType = course.examType || 'Regular';
    const groupKeys = groupKeysOf(course);
    const count = Number(course.studentCount) || 0;

    if (examType !== 'Regular' && arrearWithRegular) {
      const anchor = regularSlotByCourse.get(String(course.courseCode).toUpperCase());
      if (anchor) {
        const slotId = `${anchor.dayKey}|${anchor.session}`;
        if (capacityFits(slotId, count)) {
          place(course, anchor);
          return;
        }
      }
    }

    const slot = slots.find((candidate) =>
      groupFits(groupKeys, candidate.dayKey)
      && capacityFits(`${candidate.dayKey}|${candidate.session}`, count));

    if (slot) {
      place(course, slot);
    } else {
      unscheduled.push({
        courseCode: course.courseCode,
        courseName: course.courseName,
        examType,
        reason: slotCap && count > slotCap
          ? `Needs ${count} seats but a slot only holds ${slotCap}`
          : 'No free slot in the date range (widen the dates, reduce the gap or allow Saturdays)',
      });
    }
  });

  scheduled.sort((a, b) => a.date.localeCompare(b.date) || a.session.localeCompare(b.session) || a.courseCode.localeCompare(b.courseCode));
  return { exams: scheduled, unscheduled, slotsConsidered: slots.length };
}

module.exports = { generateTimetable, buildSlots, toDayKey };
