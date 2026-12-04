const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole, loadFacultyRoles } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const ctrl = require('../controllers/claimController');

// Get all claims
router.get('/', requireRole('coordinator', 'hod'), ctrl.getAllClaims);

// Add a new claim
router.post('/', coordinator, ctrl.addClaim);

// Update a claim
// HoD sign-off (must come before '/:id')
router.patch('/hod-decision/:claimId', requireRole('hod'), ctrl.hodDecision);
router.patch('/:id', coordinator, ctrl.updateClaim);

// Delete a claim
router.delete('/:id', coordinator, ctrl.deleteClaim);

// Generate claims from duties
router.post('/generate', coordinator, ctrl.generateClaimsFromDuties);

// Get claims by faculty
// Own claims, or any faculty's for coordinators / HoD
router.get('/faculty/:employeeId', auth, async (req, res, next) => {
  try {
    const roles = await loadFacultyRoles(req);
    const me = req.faculty?.facultyId || req.user.userId;
    if (req.params.employeeId === me || roles.some((r) => ['coordinator', 'hod', 'admin'].includes(r))) return next();
    return res.status(403).json({ message: 'You can only view your own claims.' });
  } catch (error) {
    return next(error);
  }
}, ctrl.getAllClaimsByFaculty);

// Get advance claim details
router.get('/advance-details', auth, ctrl.getAdvanceClaimDetails);

// Forward advance claim letter data
router.post('/forward-advance-letter', coordinator, ctrl.forwardAdvanceClaimLetter);

// Get latest forwarded advance claim letter
router.get('/forwarded-advance-letter', auth, ctrl.getForwardedAdvanceLetters);

// Get all types of claims
router.get('/all', requireRole('coordinator', 'hod'), ctrl.getAllTypesOfClaims);

// Faculty: own claims and "request release" (Release Claim page)
router.get('/mine', requireRole('faculty', 'admin'), ctrl.getMyClaims);
router.post('/request-release', requireRole('faculty', 'admin'), ctrl.requestRelease);

// Patch (upsert) a claim by claimId
router.patch('/:claimId', coordinator, ctrl.patchClaim);

// Get advance claim amount
router.get('/advance', auth, ctrl.getAdvanceClaimAmount);

module.exports = router;
