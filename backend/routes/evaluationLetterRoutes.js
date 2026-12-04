const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const ctrl = require('../controllers/evaluationLetterController');

// Generate evaluation letter
router.get('/', auth, ctrl.getLetter);

// Forward the evaluation letter
router.post('/forward', coordinator, ctrl.forwardLetter);

// Get the latest forwarded evaluation letter (pending)
router.get('/forwarded', auth, ctrl.getForwardedLetter);

// Get the very latest forwarded evaluation letter regardless of status
router.get('/latest', auth, ctrl.getLatestLetter);

// Approve a specific evaluation letter
router.put('/:id/approve', requireRole('hod'), ctrl.approveLetter);

// Reject a specific evaluation letter
router.put('/:id/reject', requireRole('hod'), ctrl.rejectLetter);

module.exports = router;
