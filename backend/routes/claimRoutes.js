const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');
const ctrl = require('../controllers/claimController');

// Get all claims
router.get('/', auth, ctrl.getAllClaims);

// Add a new claim
router.post('/', coordinator, ctrl.addClaim);

// Update a claim
router.patch('/:id', coordinator, ctrl.updateClaim);

// Delete a claim
router.delete('/:id', coordinator, ctrl.deleteClaim);

// Generate claims from duties
router.post('/generate', coordinator, ctrl.generateClaimsFromDuties);

// Get claims by faculty
router.get('/faculty/:employeeId', auth, ctrl.getAllClaimsByFaculty);

// Get advance claim details
router.get('/advance-details', auth, ctrl.getAdvanceClaimDetails);

// Forward advance claim letter data
router.post('/forward-advance-letter', coordinator, ctrl.forwardAdvanceClaimLetter);

// Get latest forwarded advance claim letter
router.get('/forwarded-advance-letter', auth, ctrl.getForwardedAdvanceLetters);

// Get all types of claims
router.get('/all', auth, ctrl.getAllTypesOfClaims);

// Patch (upsert) a claim by claimId
router.patch('/:claimId', coordinator, ctrl.patchClaim);

// Get advance claim amount
router.get('/advance', auth, ctrl.getAdvanceClaimAmount);

module.exports = router;
