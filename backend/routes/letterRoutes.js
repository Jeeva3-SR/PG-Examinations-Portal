const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const ctrl = require('../controllers/letterController');

// Get data for the advance claim letter and save it
router.get('/advance-claim', requireRole('coordinator', 'hod'), ctrl.getAdvanceClaim);

// Forward the advance requisition letter
router.post('/advance-requisition/forward', requireRole('coordinator'), ctrl.forwardAdvanceRequisition);

// Get the latest pending forwarded advance requisition letter
router.get('/advance-requisition/forwarded', auth, ctrl.getForwardedAdvanceRequisition);

// Get the very latest forwarded advance requisition letter
router.get('/advance-requisition/latest', auth, ctrl.getLatestAdvanceRequisition);

// Approve an advance requisition letter by id
router.put('/advance-requisition/:id/approve', requireRole('hod'), ctrl.approveAdvanceRequisition);

// Reject an advance requisition letter by id
router.put('/advance-requisition/:id/reject', requireRole('hod'), ctrl.rejectAdvanceRequisition);

module.exports = router;
