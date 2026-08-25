const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const ctrl = require('../controllers/roomController');

// Template routes
router.get('/templates', auth, ctrl.getTemplates);
router.post('/templates', auth, ctrl.saveTemplate);

// Room CRUD routes
router.get('/', auth, ctrl.getAllRooms);
router.post('/', auth, ctrl.addRoom);
router.get('/:id', auth, ctrl.getRoom);
router.put('/:id', auth, ctrl.updateRoom);
router.delete('/:id', auth, ctrl.deleteRoom);

// Room Layout routes
router.get('/:id/layout', auth, ctrl.getRoomLayout);
router.post('/:id/layout', auth, ctrl.saveRoomLayout);
router.get('/:id/layout/versions', auth, ctrl.getRoomLayoutVersions);
router.post('/:id/layout/restore/:version', auth, ctrl.restoreRoomLayoutVersion);

module.exports = router;
