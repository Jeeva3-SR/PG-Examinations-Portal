const express = require('express');
const path = require('path');
const multer = require('multer');
const ctrl = require('../controllers/examController');
const { requireRole } = require('../middleware/roles');

// Timetable changes are coordinator-only (admin passes too)
const coordinator = requireRole('coordinator');

const router = express.Router();

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls', '.csv'];

const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXTENSIONS.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Use XLSX or CSV files.'));
    }
  },
});

router.post('/upload/preview', coordinator, upload.single('file'), ctrl.previewTimetableUpload);
router.post('/upload/commit', coordinator, ctrl.commitTimetableUpload);
router.post('/upload', coordinator, upload.single('file'), ctrl.uploadTimetable);

router.get('/', ctrl.getAllExams);
router.get('/report/assignments', ctrl.getReportAssignments);
router.get('/consolidated', ctrl.getConsolidatedExams);
router.get('/range', ctrl.getExamsByRange);
router.get('/count', ctrl.getExamCount);

router.post('/', coordinator, ctrl.addExam);

// Items 6 & 8: auto-generate an editable timetable preview from the course list
router.post('/auto-generate', coordinator, ctrl.autoGenerateTimetable);
router.put('/', coordinator, ctrl.upsertExam);

router.get('/:id/delete-impact', coordinator, ctrl.getDeleteImpact);
router.patch('/:id', coordinator, ctrl.updateExam);
router.post('/:id/cancel', coordinator, ctrl.cancelExam);
router.delete('/:id', coordinator, ctrl.deleteExam);

module.exports = router;
