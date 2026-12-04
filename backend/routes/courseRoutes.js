const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/courseController');
const { requireRole } = require('../middleware/roles');

const coordinator = requireRole('coordinator');

// Get all courses
router.get('/', ctrl.getAllCourses);

// Item 5: course list from the timetable module's combined database
router.get('/combined/status', coordinator, ctrl.combinedStatus);
router.get('/combined', coordinator, ctrl.getCombinedCourses);
router.post('/sync-combined', coordinator, ctrl.syncCombinedCourses);

// Add a new course
router.post('/', coordinator, ctrl.addCourse);

// Update a course
router.patch('/:id', coordinator, ctrl.updateCourse);

// Delete a course
router.delete('/:id', coordinator, ctrl.deleteCourse);

module.exports = router;
