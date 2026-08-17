const SEAT_ELEMENT_TYPES = new Set(['Seat', 'Bench']);

const DEFAULT_OPTIONS = {
  strategy: 'round-robin',
  orderBy: 'grid',
  avoidSameBenchCategory: true,
};

const normalizeLabel = (label, fallbackIndex) => {
  const trimmed = String(label || '').trim();
  return trimmed || String(fallbackIndex + 1);
};

const buildSeatPool = (layoutElements = []) => {
  return layoutElements
    .filter((element) => SEAT_ELEMENT_TYPES.has(element.type) && element.status === 'Available')
    .map((element, index) => ({
      id: element.id,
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
};

const normalizeStrategy = (strategy) => {
  const value = String(strategy || '').trim().toLowerCase();
  if (!value || value === 'grid' || value === 'round-robin' || value === 'roundrobin') return 'round-robin';
  if (value === 'one-student-per-bench' || value === 'one_student_per_bench') return 'one-student-per-bench';
  if (value === 'two-students-per-bench' || value === 'two_students_per_bench') return 'two-students-per-bench';
  if (value === 'serial-lab' || value === 'serial_lab' || value === 'lab') return 'serial-lab';
  if (value === 'alternate-bench' || value === 'alternate_bench') return 'alternate-bench';
  if (value === 'anna-university' || value === 'anna_university') return 'anna-university';
  return 'round-robin';
};

const getSeatOrder = (seats = [], strategy) => {
  const seatList = [...seats];
  const normalizedStrategy = normalizeStrategy(strategy);

  if (normalizedStrategy === 'one-student-per-bench') {
    const benchGroups = [];
    const standaloneSeats = [];
    seatList.forEach((seat) => {
      if (seat.benchId) {
        if (!benchGroups.some((group) => group.benchId === seat.benchId)) {
          benchGroups.push({ benchId: seat.benchId, seats: [] });
        }
        const group = benchGroups.find((entry) => entry.benchId === seat.benchId);
        group.seats.push(seat);
      } else {
        standaloneSeats.push(seat);
      }
    });

    const ordered = [];
    benchGroups.forEach((group) => ordered.push(group.seats[0]));
    ordered.push(...standaloneSeats);
    benchGroups.forEach((group) => {
      group.seats.slice(1).forEach((seat) => ordered.push(seat));
    });
    return ordered;
  }

  if (normalizedStrategy === 'two-students-per-bench') {
    const benchGroups = [];
    const standaloneSeats = [];
    seatList.forEach((seat) => {
      if (seat.benchId) {
        if (!benchGroups.some((group) => group.benchId === seat.benchId)) {
          benchGroups.push({ benchId: seat.benchId, seats: [] });
        }
        const group = benchGroups.find((entry) => entry.benchId === seat.benchId);
        group.seats.push(seat);
      } else {
        standaloneSeats.push(seat);
      }
    });

    const ordered = [];
    benchGroups.forEach((group) => group.seats.forEach((seat) => ordered.push(seat)));
    ordered.push(...standaloneSeats);
    return ordered;
  }

  if (normalizedStrategy === 'alternate-bench') {
    const benchGroups = [];
    const standaloneSeats = [];
    seatList.forEach((seat) => {
      if (seat.benchId) {
        if (!benchGroups.some((group) => group.benchId === seat.benchId)) {
          benchGroups.push({ benchId: seat.benchId, seats: [] });
        }
        const group = benchGroups.find((entry) => entry.benchId === seat.benchId);
        group.seats.push(seat);
      } else {
        standaloneSeats.push(seat);
      }
    });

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

  if (normalizedStrategy === 'anna-university') {
    return getSeatOrder(seatList, 'one-student-per-bench');
  }

  return seatList;
};

const buildCategoryQueues = (students) => {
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

  return { queues, order };
};

const chooseCategoryForSeat = (
  seat,
  categoryOrder,
  categoryQueues,
  startIndex,
  benchCategoryMap,
  options
) => {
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

const mapStudentsToSeats = (students = [], layoutElements = [], roomCapacity = 0, options = {}) => {
  if (!Array.isArray(students) || students.length === 0) return [];

  const config = { ...DEFAULT_OPTIONS, ...options };
  const availableSeats = Array.isArray(layoutElements) ? buildSeatPool(layoutElements) : [];
  const maxCapacity = availableSeats.length > 0 ? availableSeats.length : Number(roomCapacity) || students.length;
  if (maxCapacity <= 0) return [];

  const orderedSeats = getSeatOrder(availableSeats, config.strategy || config.orderBy);
  const { queues: categoryQueues, order: categoryOrder } = buildCategoryQueues(students);
  const assignedStudents = [];
  const benchCategoryMap = new Map();
  let categoryIndex = 0;

  for (let seatIndex = 0; seatIndex < maxCapacity; seatIndex += 1) {
    const seat = orderedSeats[seatIndex] || { label: String(seatIndex + 1), benchId: '' };
    const selection = chooseCategoryForSeat(seat, categoryOrder, categoryQueues, categoryIndex, benchCategoryMap, config);
    if (!selection) break;

    const { category, nextIndex } = selection;
    const student = categoryQueues[category].shift();
    if (!student) break;

    if (seat.benchId && !benchCategoryMap.has(seat.benchId)) {
      benchCategoryMap.set(seat.benchId, category);
    }

    assignedStudents.push({ ...student, seatNo: seat.label });
    categoryIndex = nextIndex;

    const stillAvailable = categoryOrder.some((cat) => categoryQueues[cat]?.length > 0);
    if (!stillAvailable) break;
  }

  return assignedStudents;
};

module.exports = { mapStudentsToSeats };
