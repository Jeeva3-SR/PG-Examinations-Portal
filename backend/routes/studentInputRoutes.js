const express = require('express');
const router = express.Router();
const multer = require('multer');
const ctrl = require('../controllers/studentInputController');
const { requireRole } = require('../middleware/roles');
const coordinator = requireRole('coordinator');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get('/', ctrl.getAllInputs);
router.post('/', coordinator, ctrl.addInput);
router.get('/range', ctrl.getInputsByRange);
router.get('/by-exam/:examId', ctrl.getInputByExam);
router.get('/specialization/:specialization', ctrl.getInputsBySpecialization);
router.put('/:id', coordinator, ctrl.updateInput);
router.patch('/:id/status', coordinator, ctrl.updateStatus);
router.patch('/:id/upload', coordinator, upload.single('file'), ctrl.uploadFile);
router.delete('/:id', coordinator, ctrl.deleteInput);
router.get('/specialization-summary', ctrl.getSpecializationSummary);
router.get('/total-ceg', ctrl.getTotalCeg);

module.exports = router;
