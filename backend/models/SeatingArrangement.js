const mongoose = require('mongoose');

const seatingArrangementSchema = new mongoose.Schema({
  entryRef: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentInput'
  },
  roomNumber: {
    type: String,
    required: true
  },
  date: {
    type: Date,
    required: true
  },
  session: {
    type: String,
    enum: ['FN', 'AN'],
    required: true
  },
  courseCode: String,
  specialization: String,
  floor: {
    type: String,
    default: ''
  },
  strategy: { type: String, default: 'round-robin' },
  // Set when the room's layout changes after this plan was made (seats may no longer exist)
  needsRegeneration: { type: Boolean, default: false },
  // Item 9: 'Regular' / 'Arrear' / 'Mixed'
  candidateType: { type: String, default: 'Mixed' },
  // Item 16: name of the coordinator who generated it, printed on the PDF
  generatedBy: {
    facultyId: String,
    name: String,
    designation: String
  },
  students: [
    {
      studentName: String,
      regNo: String,
      courseCode: String,
      specialization: String,
      category: String,
      seatNo: String,
      seatId: String
    }
  ]
}, {
  timestamps: true
});

module.exports = mongoose.model('SeatingArrangement', seatingArrangementSchema); 