/**
 * Stand-in for the room booking module (item 10), for development and demos.
 *
 *   npm run mock:room-booking            -> http://localhost:6100/api/bookings
 *   ROOM_BOOKING_API_URL=http://localhost:6100/api/bookings   (in backend/.env)
 *
 * Bookings come from dev/bookings.json (edit it while the server runs; it is
 * re-read on every request). Implements the contract utils/roomBooking.js expects:
 *   GET /api/bookings?date=YYYY-MM-DD&session=FN|AN
 *   -> [{ roomNumber, status, bookedBy, purpose, date, session }]
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.MOCK_ROOM_BOOKING_PORT || 6100);
const FILE = process.env.MOCK_BOOKINGS_FILE || path.join(__dirname, 'bookings.json');

function readBookings() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (error) {
    console.warn(`[mock-room-booking] could not read ${FILE}: ${error.message}`);
    return [];
  }
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (req.method !== 'GET' || url.pathname !== '/api/bookings') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Not found. Use GET /api/bookings?date=YYYY-MM-DD&session=FN' }));
    }
    const date = url.searchParams.get('date');
    const session = url.searchParams.get('session');
    const list = readBookings().filter((b) =>
      (!date || String(b.date).slice(0, 10) === date) && (!session || b.session === session || b.session === 'FULL'));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(list));
  });
}

if (require.main === module) {
  createServer().listen(PORT, () => {
    console.log(`[mock-room-booking] http://localhost:${PORT}/api/bookings  (data: ${FILE})`);
  });
}

module.exports = { createServer };
