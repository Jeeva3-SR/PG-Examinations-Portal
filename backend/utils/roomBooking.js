/**
 * Item 10 — room availability from the room booking module.
 *
 * The room booking module is a separate service. Configure it with:
 *
 *   ROOM_BOOKING_API_URL    e.g. http://localhost:6000/api/bookings
 *   ROOM_BOOKING_API_KEY    optional, sent as "Authorization: Bearer <key>"
 *
 * Expected contract (GET):
 *   {ROOM_BOOKING_API_URL}?date=YYYY-MM-DD&session=FN|AN
 *   -> [{ roomNumber: "101", status: "booked", bookedBy: "...", purpose: "..." }, ...]
 *   (also accepts { bookings: [...] } or { data: [...] }; "room" / "roomNo" aliases)
 *
 * Whether or not the booking module is configured, rooms already used by this
 * portal's own seating arrangements for the same slot are reported as occupied.
 */
const Room = require('../models/Room');
const SeatingArrangement = require('../models/SeatingArrangement');
const { getUtcDayBounds, formatDateKey } = require('./examHelpers');

function isConfigured() {
  return Boolean(process.env.ROOM_BOOKING_API_URL);
}

function normalizeBookings(payload) {
  const list = Array.isArray(payload) ? payload : payload?.bookings || payload?.data || [];
  return list
    .map((item) => ({
      roomNumber: String(item.roomNumber ?? item.room ?? item.roomNo ?? '').trim(),
      status: String(item.status || 'booked').toLowerCase(),
      bookedBy: item.bookedBy || item.owner || '',
      purpose: item.purpose || item.title || '',
    }))
    .filter((item) => item.roomNumber && item.status !== 'cancelled' && item.status !== 'available');
}

async function fetchExternalBookings(date, session) {
  if (!isConfigured()) return { configured: false, bookings: [] };
  const url = new URL(process.env.ROOM_BOOKING_API_URL);
  url.searchParams.set('date', formatDateKey(date));
  url.searchParams.set('session', session);
  const headers = { Accept: 'application/json' };
  if (process.env.ROOM_BOOKING_API_KEY) headers.Authorization = `Bearer ${process.env.ROOM_BOOKING_API_KEY}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`Room booking module responded ${response.status}`);
    return { configured: true, bookings: normalizeBookings(await response.json()) };
  } catch (error) {
    return { configured: true, bookings: [], error: error.message };
  }
}

/**
 * Returns every room with an availability verdict for the slot.
 * `excludeEntryId` lets the caller ignore its own previous arrangement when regenerating.
 */
async function getRoomAvailability(date, session, { excludeEntryId } = {}) {
  const { start, end } = getUtcDayBounds(date);
  const [rooms, external, internal] = await Promise.all([
    Room.find().sort({ floor: 1, roomNumber: 1 }).lean(),
    fetchExternalBookings(date, session),
    SeatingArrangement.find({ date: { $gte: start, $lte: end }, session }, 'roomNumber entryRef courseCode students').lean(),
  ]);

  const externalByRoom = new Map(external.bookings.map((b) => [b.roomNumber, b]));
  const internalByRoom = new Map();
  internal.forEach((arr) => {
    if (excludeEntryId && String(arr.entryRef) === String(excludeEntryId)) return;
    const used = internalByRoom.get(arr.roomNumber) || { seatsUsed: 0, courses: [] };
    used.seatsUsed += arr.students?.length || 0;
    used.courses.push(arr.courseCode);
    internalByRoom.set(arr.roomNumber, used);
  });

  return {
    bookingModule: { configured: external.configured, error: external.error || null },
    rooms: rooms.map((room) => {
      const capacity = room.calculatedCapacity || room.capacity;
      const booking = externalByRoom.get(room.roomNumber);
      const used = internalByRoom.get(room.roomNumber);
      const seatsUsed = used?.seatsUsed || 0;
      let status = 'available';
      if (booking) status = 'booked-external';
      else if (seatsUsed >= capacity) status = 'full';
      else if (seatsUsed > 0) status = 'partially-used';
      return {
        _id: room._id,
        roomNumber: room.roomNumber,
        floor: room.floor,
        building: room.building,
        capacity,
        seatsUsed,
        seatsFree: booking ? 0 : Math.max(0, capacity - seatsUsed),
        status,
        available: status === 'available' || status === 'partially-used',
        booking: booking || null,
        usedByCourses: used?.courses || [],
      };
    }),
  };
}

module.exports = { isConfigured, getRoomAvailability, normalizeBookings, fetchExternalBookings };
