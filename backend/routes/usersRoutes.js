const express = require('express');
const router = express.Router();
const { auth, adminAuth } = require('../middleware/auth');
const ctrl = require('../controllers/usersController');

// Get all users (admin)
router.get('/', adminAuth, ctrl.getAllUsers);

// Get user by userId (self or admin; password hash is never returned)
router.get('/:userId', auth, ctrl.getUserByUserId);

// HoD / Coordinator "reset password" pages change the logged-in user's own password
router.post('/hod/reset-password', auth, ctrl.changeOwnPassword);
router.post('/coordinator/reset-password', auth, ctrl.changeOwnPassword);
router.post('/me/change-password', auth, ctrl.changeOwnPassword);

// Old separate role logins (single login replaced them)
router.post('/hod/login', ctrl.legacyRoleLogin);
router.post('/coordinator/login', ctrl.legacyRoleLogin);

module.exports = router;
