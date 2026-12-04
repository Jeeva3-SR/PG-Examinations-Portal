const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/seatingArrangementController');
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');

const coordinator = requireRole('coordinator');

router.get('/rooms', auth, ctrl.getRooms);
router.get('/strategies', auth, ctrl.getStrategies);
router.get('/room-summary', auth, ctrl.getRoomSummary);

// Item 10: room availability (room booking module + seats already used in this slot)
router.get('/room-availability', coordinator, ctrl.getRoomAvailability);

// Generate a course's seating plan from the uploaded student lists
router.post('/generate-from-excel', coordinator, ctrl.generateFromExcel);

// Load the saved seating plan for a date + session (was unreachable: /generate was registered twice)
router.post('/generate', auth, ctrl.generateSeating);

// Item 13: seat-by-seat room map + move/swap a student
router.get('/room-map', auth, ctrl.getRoomMap);
router.put('/move-seat', coordinator, ctrl.moveSeat);

// Item 16: signatories for the seating PDF
router.get('/print-info', requireRole('coordinator', 'hod'), ctrl.getPrintInfo);

router.get('/by-entry/:entryId', auth, ctrl.getByEntry);
router.get('/by-room/:roomNumber', auth, ctrl.getByRoom);
router.get('/by-date-session', auth, ctrl.getByDateSession);

module.exports = router;
