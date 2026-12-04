const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/facultyController');
const roles = require('../controllers/roleAssignmentController');
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const { facultyPrivacy } = require('../middleware/facultyPrivacy');

// Get all faculty members or a random sample
router.get('/', auth, facultyPrivacy, ctrl.getAllFaculty);

// Live roles of the logged-in user (frontend route guard)
router.get('/me/roles', requireRole('faculty', 'admin'), roles.myRoles);

// Coordinators with chief / assistant rank (3.1)
router.get('/coordinators/list', auth, roles.listCoordinators);

// Upsert (create or update) own faculty profile — roles cannot be changed here
router.post('/update-profile', auth, ctrl.upsertProfile);

// Admin-only role management (writes role history + coordinator ranks)
router.post('/:facultyId/roles', requireRole('admin'), roles.changeRole);
router.post('/:facultyId/make-chief', requireRole('admin'), roles.makeChiefCoordinator);

// Get faculty by ID
router.get('/:facultyId', auth, facultyPrivacy, ctrl.getFacultyById);

// Add new faculty member
router.post('/', requireRole('admin'), ctrl.addFaculty);

// Update faculty member (Mongo _id or facultyId). Roles are ignored unless the caller is admin.
router.put('/:id', auth, ctrl.updateFaculty);

// Delete faculty member
router.delete('/:id', requireRole('admin'), ctrl.deleteFaculty);

// Get faculty by department
router.get('/department/:department', auth, facultyPrivacy, ctrl.getFacultyByDepartment);

// Get faculty by specialization
router.get('/specialization/:specialization', auth, facultyPrivacy, ctrl.getFacultyBySpecialization);

// Update faculty availability
router.patch('/:id/availability', requireRole('coordinator'), ctrl.updateFacultyAvailability);

module.exports = router;
