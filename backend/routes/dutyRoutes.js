const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const ctrl = require('../controllers/dutyController');

// Get all duties
router.get('/', auth, ctrl.getDuties);

// Save duty assignments (batch)
router.post('/', coordinator, ctrl.addDuty);

// Update a duty
router.patch('/:id', coordinator, ctrl.updateDuty);

// Delete a duty
router.delete('/:id', coordinator, ctrl.deleteDuty);

// Get duties by date range
router.get('/range', auth, ctrl.getByRange);

// Auto-generate duties for a session
router.post('/generate/:examId', coordinator, ctrl.generate);

// Auto-assign invigilators for a date + session (Duties page)
router.post('/generate-slot', coordinator, ctrl.generateSlot);

// Get distinct dates and sessions
router.get('/dates', auth, ctrl.getDates);

// Get distinct rooms for a date and session
router.get('/rooms', auth, ctrl.getRooms);

// Get duties for a specific faculty
router.get('/faculty/:facultyId', auth, ctrl.getByFaculty);

// Mark duty as completed or not completed
router.post('/completed-duties', auth, ctrl.markCompleted);

// Remove completed duty record
router.delete('/completed-duties/:dutyId', coordinator, ctrl.removeCompleted);

// Get all completed duty records
router.get('/completed-duties', auth, ctrl.getCompleted);

// Mark duty as completed by id
router.post('/:id/complete', auth, ctrl.complete);

module.exports = router;
