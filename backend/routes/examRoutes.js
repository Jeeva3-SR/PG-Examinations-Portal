const express = require('express');
const path = require('path');
const multer = require('multer');
const ctrl = require('../controllers/examController');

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

router.post('/upload/preview', upload.single('file'), ctrl.previewTimetableUpload);
router.post('/upload/commit', ctrl.commitTimetableUpload);
router.post('/upload', upload.single('file'), ctrl.uploadTimetable);

router.get('/', ctrl.getAllExams);
router.get('/report/assignments', ctrl.getReportAssignments);
router.get('/consolidated', ctrl.getConsolidatedExams);
router.get('/range', ctrl.getExamsByRange);
router.get('/count', ctrl.getExamCount);

router.post('/', ctrl.addExam);
router.put('/', ctrl.upsertExam);

router.get('/:id/delete-impact', ctrl.getDeleteImpact);
router.patch('/:id', ctrl.updateExam);
router.post('/:id/cancel', ctrl.cancelExam);
router.delete('/:id', ctrl.deleteExam);

module.exports = router;
