const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const ctrl = require('../controllers/roomController');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const { getRoomAvailability } = require('../utils/roomBooking');

// Template routes
router.get('/templates', auth, ctrl.getTemplates);
router.post('/templates', coordinator, ctrl.saveTemplate);

// Room CRUD routes
router.get('/', auth, ctrl.getAllRooms);

// Item 10: GET /api/rooms/availability?date=YYYY-MM-DD&session=FN
router.get('/availability', auth, async (req, res) => {
  const { date, session } = req.query;
  if (!date || !session) return res.status(400).json({ error: 'date and session are required' });
  try {
    res.json(await getRoomAvailability(date, session));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
router.post('/', coordinator, ctrl.addRoom);
router.get('/:id', auth, ctrl.getRoom);
router.put('/:id', coordinator, ctrl.updateRoom);
router.delete('/:id', coordinator, ctrl.deleteRoom);

// Room Layout routes
router.get('/:id/layout', auth, ctrl.getRoomLayout);
router.post('/:id/layout', coordinator, ctrl.saveRoomLayout);
router.get('/:id/layout/versions', auth, ctrl.getRoomLayoutVersions);
router.post('/:id/layout/restore/:version', coordinator, ctrl.restoreRoomLayoutVersion);

module.exports = router;
