/**
 * Seat mapping engine — room / seat / register-number mapping (items 11, 12, 13).
 *
 * Strategies
 *  - round-robin            grid order (front row first), categories interleaved
 *  - two-students-per-bench both seats of every bench are used (bench by bench)
 *  - one-student-per-bench  only ONE seat per bench is used; capacity = number of benches (+ single seats)
 *  - bench-first            first seat of every bench, then the second seats (old "one per bench" behaviour)
 *  - alternate-bench        first seats of all benches, then second seats, interleaved across benches
 *  - serial-lab             lab systems in serial (label/number) order, e.g. S1, S2, S3 …
 *  - spread                 "BookMyShow / redBus" style: when there are fewer students than seats,
 *                           students are spread evenly across the room instead of packing the front
 *  - anna-university        alias of one-student-per-bench
 *
 * Within each category students are ordered by register number, so the hall
 * sheet reads in register-number order.
 */
const SEAT_ELEMENT_TYPES = new Set(['Seat', 'Bench']);

const STRATEGIES = [
  'round-robin',
  'two-students-per-bench',
  'one-student-per-bench',
  'bench-first',
  'alternate-bench',
  'serial-lab',
  'spread',
];

const DEFAULT_OPTIONS = {
  strategy: 'round-robin',
  orderBy: 'grid',
  avoidSameBenchCategory: true,
  sortByRegNo: true,
  occupiedSeats: [], // seat labels / ids already taken in this room for the same slot
};

const normalizeLabel = (label, fallbackIndex) => {
  const trimmed = String(label || '').trim();
  return trimmed || String(fallbackIndex + 1);
};

const naturalCompare = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

const buildSeatPool = (layoutElements = []) => layoutElements
  .filter((element) => SEAT_ELEMENT_TYPES.has(element.type) && element.status === 'Available')
  .map((element, index) => ({
    id: String(element.id ?? index),
    type: element.type,
    label: normalizeLabel(element.label, index),
    x: Number(element.x ?? 0),
    y: Number(element.y ?? 0),
    benchId: String(element.benchId || '').trim(),
    originalIndex: index,
  }))
  .sort((a, b) => {
    if (a.y !== b.y) return a.y - b.y;
    if (a.x !== b.x) return a.x - b.x;
    if (a.benchId !== b.benchId) return a.benchId.localeCompare(b.benchId);
    return a.originalIndex - b.originalIndex;
  });

const normalizeStrategy = (strategy) => {
  const value = String(strategy || '').trim().toLowerCase().replace(/_/g, '-');
  if (!value || value === 'grid' || value === 'roundrobin') return 'round-robin';
  if (value === 'anna-university') return 'one-student-per-bench';
  if (value === 'lab' || value === 'serial') return 'serial-lab';
  if (value === 'bookmyshow' || value === 'redbus' || value === 'distributed') return 'spread';
  return STRATEGIES.includes(value) ? value : 'round-robin';
};

const groupBenches = (seats) => {
  const benchGroups = [];
  const byId = new Map();
  const standaloneSeats = [];
  seats.forEach((seat) => {
    if (!seat.benchId) {
      standaloneSeats.push(seat);
      return;
    }
    if (!byId.has(seat.benchId)) {
      const group = { benchId: seat.benchId, seats: [] };
      byId.set(seat.benchId, group);
      benchGroups.push(group);
    }
    byId.get(seat.benchId).seats.push(seat);
  });
  return { benchGroups, standaloneSeats };
};

/** Picks `count` items spread as evenly as possible across `list` (keeps order). */
const spreadPick = (list, count) => {
  if (count >= list.length) return [...list];
  if (count <= 0) return [];
  const picked = [];
  const step = list.length / count;
  for (let i = 0; i < count; i += 1) picked.push(list[Math.floor(i * step + step / 2)]);
  return picked;
};

/** Returns the seats a strategy will use, in fill order. `studentCount` matters only for "spread". */
const getSeatOrder = (seats = [], strategy, studentCount = Infinity) => {
  const seatList = [...seats];
  const normalized = normalizeStrategy(strategy);

  if (normalized === 'serial-lab') {
    return seatList.sort((a, b) => naturalCompare(a.label, b.label));
  }

  const { benchGroups, standaloneSeats } = groupBenches(seatList);

  if (normalized === 'one-student-per-bench') {
    // Strict: a bench never gets a second student
    return [...benchGroups.map((group) => group.seats[0]), ...standaloneSeats]
      .sort((a, b) => a.y - b.y || a.x - b.x);
  }

  if (normalized === 'bench-first') {
    const ordered = benchGroups.map((group) => group.seats[0]);
    ordered.push(...standaloneSeats);
    benchGroups.forEach((group) => ordered.push(...group.seats.slice(1)));
    return ordered;
  }

  if (normalized === 'two-students-per-bench') {
    const ordered = [];
    benchGroups.forEach((group) => ordered.push(...group.seats));
    ordered.push(...standaloneSeats);
    return ordered;
  }

  if (normalized === 'alternate-bench') {
    const ordered = [];
    const maxGroupSize = Math.max(1, ...benchGroups.map((group) => group.seats.length));
    for (let index = 0; index < maxGroupSize; index += 1) {
      benchGroups.forEach((group) => {
        if (group.seats[index]) ordered.push(group.seats[index]);
      });
    }
    ordered.push(...standaloneSeats);
    return ordered;
  }

  if (normalized === 'spread') {
    // Prefer one student per bench, spaced out; only use second seats if needed.
    const emptyBenches = benchGroups.filter((group) => !group.seats.some((s) => s.busyBench));
    const sharedSeats = benchGroups.filter((group) => group.seats.some((s) => s.busyBench)).flatMap((group) => group.seats);
    const firstSeats = [...emptyBenches.map((group) => group.seats[0]), ...standaloneSeats]
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const secondSeats = [...emptyBenches.flatMap((group) => group.seats.slice(1)), ...sharedSeats];
    if (studentCount <= firstSeats.length) return spreadPick(firstSeats, studentCount);
    return [...firstSeats, ...spreadPick(secondSeats, studentCount - firstSeats.length)];
  }

  return seatList;
};

/** How many students a room can take with a strategy. */
const capacityFor = (layoutElements = [], strategy, fallbackCapacity = 0, occupiedSeats = []) => {
  if (!layoutElements.length) return Math.max(0, (Number(fallbackCapacity) || 0) - new Set((occupiedSeats || []).map(String)).size);
  return getSeatOrder(freeSeats(layoutElements, strategy, occupiedSeats), strategy).length;
};

/**
 * Removes seats that are already taken. With one-student-per-bench, a bench that
 * already has a student from another course in this slot is skipped entirely,
 * so the rule holds across courses sharing the room.
 */
const freeSeats = (layoutElements, strategy, occupiedSeats = []) => {
  const occupied = new Set((occupiedSeats || []).map(String));
  const pool = buildSeatPool(layoutElements);
  const isTaken = (s) => occupied.has(s.label) || occupied.has(s.id);
  const busyBenches = new Set(pool.filter((s) => s.benchId && isTaken(s)).map((s) => s.benchId));
  const normalized = normalizeStrategy(strategy);
  if (normalized === 'one-student-per-bench') {
    return pool.filter((s) => !isTaken(s) && !(s.benchId && busyBenches.has(s.benchId)));
  }
  // Spread: seats next to another course's student are used only after empty benches
  return pool.filter((s) => !isTaken(s)).map((s) => (s.benchId && busyBenches.has(s.benchId) ? { ...s, busyBench: true } : s));
};

const buildCategoryQueues = (students, sortByRegNo) => {
  const queues = {};
  const order = [];
  students.forEach((student) => {
    const category = String(student.category || 'Unspecified');
    if (!queues[category]) {
      queues[category] = [];
      order.push(category);
    }
    queues[category].push(student);
  });
  if (sortByRegNo) order.forEach((category) => queues[category].sort((a, b) => naturalCompare(a.regNo, b.regNo)));
  return { queues, order };
};

const chooseCategoryForSeat = (seat, categoryOrder, categoryQueues, startIndex, benchCategoryMap, options) => {
  const availableCategories = categoryOrder.filter((category) => categoryQueues[category]?.length > 0);
  if (!availableCategories.length) return null;

  const avoidCategory = options.avoidSameBenchCategory && seat.benchId ? benchCategoryMap.get(seat.benchId) : null;
  if (avoidCategory && availableCategories.length > 1) {
    for (let offset = 0; offset < categoryOrder.length; offset += 1) {
      const currentIndex = (startIndex + offset) % categoryOrder.length;
      const category = categoryOrder[currentIndex];
      if (categoryQueues[category]?.length > 0 && category !== avoidCategory) {
        return { category, nextIndex: (currentIndex + 1) % categoryOrder.length };
      }
    }
  }

  for (let offset = 0; offset < categoryOrder.length; offset += 1) {
    const currentIndex = (startIndex + offset) % categoryOrder.length;
    const category = categoryOrder[currentIndex];
    if (categoryQueues[category]?.length > 0) {
      return { category, nextIndex: (currentIndex + 1) % categoryOrder.length };
    }
  }
  return null;
};

/**
 * Assigns students to seats in ONE room. Returns the assigned students
 * (each with seatNo and seatId). Students that did not fit are not returned —
 * callers must track who was placed (by regNo), not assume the first N.
 */
const mapStudentsToSeats = (students = [], layoutElements = [], roomCapacity = 0, options = {}) => {
  if (!Array.isArray(students) || students.length === 0) return [];

  const config = { ...DEFAULT_OPTIONS, ...options };
  const occupied = new Set((config.occupiedSeats || []).map(String));
  const strategy = config.strategy || config.orderBy;
  const hasLayout = Array.isArray(layoutElements) && layoutElements.length > 0;

  let orderedSeats;
  if (hasLayout) {
    orderedSeats = getSeatOrder(freeSeats(layoutElements, strategy, config.occupiedSeats), strategy, students.length);
  } else {
    // No layout drawn: numbered seats 1..capacity, skipping occupied numbers
    const capacity = Number(roomCapacity) || students.length;
    orderedSeats = [];
    for (let i = 1; i <= capacity; i += 1) {
      if (!occupied.has(String(i))) orderedSeats.push({ id: String(i), label: String(i), benchId: '' });
    }
    if (normalizeStrategy(strategy) === 'spread') orderedSeats = spreadPick(orderedSeats, Math.min(students.length, orderedSeats.length));
  }
  if (!orderedSeats.length) return [];

  const { queues: categoryQueues, order: categoryOrder } = buildCategoryQueues(students, config.sortByRegNo);
  const assignedStudents = [];
  const benchCategoryMap = new Map();
  let categoryIndex = 0;

  for (const seat of orderedSeats) {
    const selection = chooseCategoryForSeat(seat, categoryOrder, categoryQueues, categoryIndex, benchCategoryMap, config);
    if (!selection) break;
    const { category, nextIndex } = selection;
    const student = categoryQueues[category].shift();
    if (!student) break;
    if (seat.benchId && !benchCategoryMap.has(seat.benchId)) benchCategoryMap.set(seat.benchId, category);
    assignedStudents.push({ ...student, seatNo: seat.label, seatId: seat.id });
    categoryIndex = nextIndex;
  }

  return assignedStudents;
};

/**
 * Fills several rooms in order. Each student is placed at most once.
 * rooms: [{ name, layoutElements, capacity, occupiedSeats }]
 * Returns { arrangements: [{ roomName, students }], unplaced: [students] }
 */
const allocateAcrossRooms = (students = [], rooms = [], options = {}) => {
  let remaining = [...students];
  const arrangements = [];
  for (const room of rooms) {
    if (!remaining.length) break;
    const assigned = mapStudentsToSeats(remaining, room.layoutElements || [], room.capacity, {
      ...options,
      occupiedSeats: room.occupiedSeats || [],
    });
    if (!assigned.length) continue;
    const placed = new Set(assigned.map((s) => `${s.category}|${s.regNo}`));
    remaining = remaining.filter((s) => !placed.has(`${s.category}|${s.regNo}`));
    arrangements.push({ roomName: room.name, students: assigned });
  }
  return { arrangements, unplaced: remaining };
};

module.exports = {
  STRATEGIES,
  mapStudentsToSeats,
  allocateAcrossRooms,
  capacityFor,
  getSeatOrder,
  normalizeStrategy,
  buildSeatPool,
};
