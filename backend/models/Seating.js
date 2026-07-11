const mongoose = require('mongoose');

const seatingSchema = new mongoose.Schema({
  roomNo: {
    type: String,
    required: true
  },
  exam: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Exam',
    required: true
  },
  courseCode: {
    type: String,
    required: true,
    ref: 'Course'
  },
  students: [{
    rollNo: String,
    name: String,
    seatNo: Number
  }],
  capacity: {
    type: Number,
    required: true
  }
}, {
  timestamps: true
});

// Compound index for room and exam
seatingSchema.index({ roomNo: 1, exam: 1 });

module.exports = mongoose.model('Seating', seatingSchema);