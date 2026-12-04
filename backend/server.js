const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
// Create Express app
const app = express();

// Create uploads directory if it doesn't exist
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Routes
app.use('/api/exams', require('./routes/examRoutes'));
app.use('/api/courses', require('./routes/courseRoutes'));
app.use('/api/faculty', require('./routes/facultyRoutes'));
app.use('/api/duties', require('./routes/dutyRoutes'));
app.use('/api/claims', require('./routes/claimRoutes'));
app.use('/api/student-inputs', require('./routes/studentInputRoutes'));
app.use('/api/assigned-qpsetters', require('./routes/assignedQPSetterRoutes'));
app.use('/api/qporders', require('./routes/qpOrderRoutes'));
app.use('/api/evaluation-letter', require('./routes/evaluationLetterRoutes'));
app.use('/api/seating-arrangement', require('./routes/seatingArrangementRoutes'));
app.use('/api/letters', require('./routes/letterRoutes'));
app.use('/api/role-history', require('./routes/roleHistoryRoutes'));
app.use('/api/users', require('./routes/usersRoutes'));
app.use('/api/bank-accounts', require('./routes/bankAccountRoutes'));
app.use('/api/subject-assignments', require('./routes/subjectAssignmentRoutes'));
app.use('/api/rooms', require('./routes/roomRoutes'));
app.use('/api/acoe-letters', require('./routes/acoeLetterRoutes'));
app.use('/api', require('./routes/authRoutes'));
// Test route
app.get('/api/test', (req, res) => {
  res.json({ message: 'API is working' });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Global error handler:', err);

  if (err.isOperational) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  // Body parser errors: malformed JSON (400), body too large (413), etc.
  if (err.type && err.status && err.status >= 400 && err.status < 500) {
    const messages = { 'entity.parse.failed': 'Malformed JSON in request body', 'entity.too.large': 'Request body is too large' };
    return res.status(err.status).json({ error: messages[err.type] || err.message });
  }

  // Handle multer errors
  if (err.name === 'MulterError') {
    return res.status(400).json({
      error: 'File upload error',
      message: err.message
    });
  }

  // Handle mongoose validation errors
  if (err.name === 'ValidationError') {
    return res.status(400).json({
      error: 'Validation error',
      message: err.message
    });
  }

  // Handle mongoose cast errors (invalid ObjectId, etc)
  if (err.name === 'CastError') {
    return res.status(400).json({
      error: 'Invalid ID format',
      message: err.message
    });
  }

  // Handle other unknown errors
  res.status(500).json({
    error: 'Internal Server Error'
  });
});

// Handle 404 errors (ignore webpack HMR noise accidentally proxied to backend)
app.use((req, res) => {
  const isDevAsset = /\.hot-update\.(json|js)$/.test(req.url)
    || req.url.startsWith('/sockjs-node')
    || req.url.startsWith('/static/')
    || req.url === '/favicon.ico';

  if (isDevAsset) {
    return res.status(404).end();
  }

  console.log('404 - Route not found:', req.method, req.url);
  res.status(404).json({ message: 'Route not found' });
});

// Connect to MongoDB
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/exam-management';
if (require.main === module) mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB');
    try {
      const db = mongoose.connection.db;
      const collections = await db.listCollections().toArray();
      const collectionNames = collections.map(c => c.name);

      // 1. Rename collection 'sessions' to 'exams'
      if (collectionNames.includes('sessions')) {
        if (collectionNames.includes('exams')) {
          // Check if exams is empty
          const examCount = await db.collection('exams').countDocuments();
          if (examCount === 0) {
            console.log('[MIGRATION] Dropping empty auto-created "exams" collection...');
            await db.collection('exams').drop();
            console.log('[MIGRATION] Renaming collection "sessions" to "exams"...');
            await db.collection('sessions').rename('exams');
            console.log('[MIGRATION] Renamed collection "sessions" to "exams" successfully.');
          } else {
            console.log('[MIGRATION] "exams" collection already has data. Skipping rename.');
          }
        } else {
          console.log('[MIGRATION] Renaming collection "sessions" to "exams"...');
          await db.collection('sessions').rename('exams');
          console.log('[MIGRATION] Renamed collection "sessions" to "exams" successfully.');
        }
      }

      // 2. Rename field 'sessionRef' to 'examRef' in 'studentinputs'
      if (collectionNames.includes('studentinputs')) {
        console.log('[MIGRATION] Checking studentinputs for field rename...');
        const updateResult = await db.collection('studentinputs').updateMany(
          { sessionRef: { $exists: true } },
          { $rename: { sessionRef: 'examRef' } }
        );
        if (updateResult.modifiedCount > 0) {
          console.log(`[MIGRATION] Renamed sessionRef to examRef in ${updateResult.modifiedCount} studentinputs documents.`);
        }
      }

      // 3. Rename field 'session' to 'exam' in 'seatings'
      if (collectionNames.includes('seatings')) {
        console.log('[MIGRATION] Checking seatings for field rename...');
        const updateResult = await db.collection('seatings').updateMany(
          { session: { $exists: true } },
          { $rename: { session: 'exam' } }
        );
        if (updateResult.modifiedCount > 0) {
          console.log(`[MIGRATION] Renamed session to exam in ${updateResult.modifiedCount} seatings documents.`);
        }
      }

      // 4. Exam types: old unique index did not include examType, which blocks a
      //    Regular and an Arrear paper of the same course in the same slot.
      if (collectionNames.includes('exams') || collectionNames.includes('sessions')) {
        const examsCol = db.collection('exams');
        const indexes = await examsCol.indexes().catch(() => []);
        if (indexes.some((idx) => idx.name === 'exam_unique_active_slot')) {
          await examsCol.dropIndex('exam_unique_active_slot');
          console.log('[MIGRATION] Dropped old exam_unique_active_slot index (examType now part of the key).');
        }
        const typed = await examsCol.updateMany({ examType: { $exists: false } }, { $set: { examType: 'Regular' } });
        if (typed.modifiedCount > 0) console.log(`[MIGRATION] Set examType=Regular on ${typed.modifiedCount} exams.`);
        await mongoose.model('Exam').syncIndexes().catch((e) => console.warn('[MIGRATION] Exam index sync:', e.message));
      }

      // 5. Coordinator ranks (3.1): if coordinators exist without a rank, the
      //    earliest-assigned becomes chief and the rest assistants.
      const Faculty = mongoose.model('Faculty');
      const unranked = await Faculty.countDocuments({ roles: 'coordinator', coordinatorRank: { $in: [null] } });
      if (unranked > 0) {
        const { rebalanceCoordinatorRanks } = require('./utils/coordinatorRanks');
        await rebalanceCoordinatorRanks();
        console.log('[MIGRATION] Assigned chief/assistant coordinator ranks.');
      }
    } catch (migErr) {
      console.error('[MIGRATION] Database migration error:', migErr);
    }
  })
  .catch(err => console.error('MongoDB connection error:', err));

// Start server
const PORT = process.env.PORT || 5000;
if (require.main === module) app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  console.log('Available routes:');
  console.log('- GET /api/test');
  console.log('- POST /api/student-inputs');
  console.log('- GET /api/student-inputs');
  console.log('- GET /api/student-inputs/range');
  console.log('- GET /api/student-inputs/specialization/:specialization');
  console.log('- PUT /api/student-inputs/:id');
  console.log('- DELETE /api/student-inputs/:id');
});

module.exports = app;
