const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const AssignedQPSetter = require('../models/AssignedQPSetter');
const ctrl = require('../controllers/assignedQPSetterController');

// Get all assignments
router.get('/', auth, ctrl.getAllAssignments);

// Add new assignment
router.post('/', coordinator, ctrl.addAssignment);

// Delete assignment
router.delete('/:id', coordinator, ctrl.deleteAssignment);

module.exports = router; 