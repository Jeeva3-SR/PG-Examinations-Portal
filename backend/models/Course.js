const mongoose = require('mongoose');

const courseSchema = new mongoose.Schema({
  courseCode: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  courseName: {
    type: String,
    required: true,
    trim: true
  },
  studentCount: {
    type: Number,
    required: true,
    min: 0
  },
  type: {
    type: String,
    enum: ['Regular', 'Arrear'],
    required: true
  },
  college: {
    type: String,
    enum: ['CEG', 'MIT'],
    required: true
  },
  // Used by the timetable auto-generator (items 6 & 8)
  specialization: { type: String, trim: true, default: '' },
  department: { type: String, trim: true, default: '' },
  semester: { type: String, trim: true, default: '' },
  // Where this course came from: entered here, or synced from the combined timetable DB (item 5)
  source: { type: String, enum: ['local', 'combined-db'], default: 'local' },
  lastSyncedAt: { type: Date, default: null }
}, {
  timestamps: true
});

module.exports = mongoose.model('Course', courseSchema);