const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/acoeLetterController');
const { requireRole } = require('../middleware/roles');

// Item 15: evaluation & invigilation letters to the ACoE (coordinator generates; HoD can view)
router.get('/preview', requireRole('coordinator'), ctrl.preview);
router.post('/', requireRole('coordinator'), ctrl.create);
router.get('/', requireRole('coordinator', 'hod'), ctrl.list);
router.get('/:id', requireRole('coordinator', 'hod'), ctrl.getOne);

module.exports = router;
