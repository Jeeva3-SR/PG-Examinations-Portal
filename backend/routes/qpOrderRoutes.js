const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/qpOrderController');
const { auth } = require('../middleware/auth');
const { requireRole, loadFacultyRoles } = require('../middleware/roles');

const coordinator = requireRole('coordinator');

// Fixed routes must come before '/:facultyId' (it used to swallow '/exam-month')
router.get('/exam-month', auth, ctrl.getExamMonth);

router.get('/', coordinator, ctrl.getAllOrders);
router.post('/', coordinator, ctrl.addOrder);
router.post('/generate-all', coordinator, ctrl.generateAllOrders);
router.post('/generate', coordinator, ctrl.generateOrder);
router.post('/generate-arrear-eval-letter', coordinator, ctrl.generateArrearEvalLetter);
router.post('/bulk-status', coordinator, ctrl.bulkUpdateStatus);
router.patch('/:id/status', auth, ctrl.updateOrderStatus);
router.delete('/:id', coordinator, ctrl.deleteOrder);

// Item 14: a faculty member sees only their own orders as a table (no letter text);
// coordinators (and admin) see the full letter.
router.get('/:facultyId', auth, async (req, res, next) => {
  try {
    const roles = await loadFacultyRoles(req);
    const isCoordinator = roles.includes('coordinator') || roles.includes('admin');
    const self = req.faculty?.facultyId === req.params.facultyId || req.user.userId === req.params.facultyId;
    if (!self && !isCoordinator) return res.status(403).json({ error: 'You can only view your own QP orders.' });
    req.hideLetterText = !isCoordinator;
    return next();
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}, ctrl.getOrdersByFaculty);

module.exports = router;
