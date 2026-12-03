const mongoose = require('mongoose');

const examSchema = new mongoose.Schema({
  date: {
    type: Date,
    required: true
  },
  day: {
    type: String,
    required: true
  },
  session: {
    type: String,
    enum: ['FN', 'AN'],
    required: true
  },
  courseCode: {
    type: String,
    required: true
  },
  courseName: {
    type: String,
    required: true
  },
  specialization: {
    type: String,
    required: true
  },
  // Item 2 / 9: multiple exam types, regular & arrear kept separate
  examType: {
    type: String,
    enum: ['Regular', 'Arrear', 'Supplementary', 'Re-Exam'],
    default: 'Regular'
  },
  source: {
    type: String,
    enum: ['upload', 'manual', 'auto-generated'],
    default: 'manual'
  },
  department: {
    type: String,
    required: true,
    trim: true,
    default: 'Unassigned'
  },
  status: {
    type: String,
    enum: ['active', 'cancelled'],
    default: 'active'
  },
  cancelledAt: {
    type: Date,
    default: null
  },
  cancelReason: {
    type: String,
    default: ''
  },
  originalDate: {
    type: Date,
    default: null
  },
  rescheduleType: {
    type: String,
    enum: ['prepone', 'postpone', null],
    default: null
  },
  rescheduleReason: {
    type: String,
    default: ''
  },
  rescheduledAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

examSchema.index({ date: 1, session: 1 });
examSchema.index(
  { date: 1, session: 1, courseCode: 1, department: 1, examType: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
    name: 'exam_unique_active_slot_type',
  }
);

module.exports = mongoose.model('Exam', examSchema);
