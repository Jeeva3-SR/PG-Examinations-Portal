const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const ctrl = require('../controllers/subjectAssignmentController');

// Get all subject assignments
router.get('/', auth, ctrl.getAllAssignments);

// Add a new subject assignment
router.post('/', coordinator, ctrl.addAssignment);

// Delete a subject assignment
router.delete('/:id', coordinator, ctrl.deleteAssignment);

module.exports = router;
