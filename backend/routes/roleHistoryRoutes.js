const express = require('express');
const router = express.Router();
const roleHistoryController = require('../controllers/roleHistoryController');
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');

// GET logs (optionally filter with /api/role-history?facultyId=123) — any logged-in user
router.get('/', auth, roleHistoryController.getRoleHistory);

// Writes are admin-only. Prefer POST /api/faculty/:facultyId/roles, which also updates the faculty's roles.
router.post('/assign', requireRole('admin'), roleHistoryController.assignRole);
router.put('/revoke', requireRole('admin'), roleHistoryController.revokeRole);

module.exports = router;
