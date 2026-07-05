const express = require('express');
const router = express.Router();
const roleHistoryController = require('../controllers/roleHistoryController');
// Import your authentication/admin validation middlewares if available
// const { protect, admin } = require('../middleware/authMiddleware');

// GET logs (Optionally filter with query string /api/role-history?facultyId=123)
router.get('/', roleHistoryController.getRoleHistory);

// POST new assignment configuration
router.post('/assign', roleHistoryController.assignRole);

// PUT update to close out/revoke role tenure
router.put('/revoke', roleHistoryController.revokeRole);

module.exports = router;