const mongoose = require('mongoose');

/**
 * Item 15 — letters sent to the ACoE (Additional Controller of Examinations).
 * Evaluation and invigilation letters are generated and stored separately.
 * No HoD approval step (item 14): the coordinator generates and sends.
 */
const acoeLetterSchema = new mongoose.Schema({
  type: { type: String, enum: ['evaluation', 'invigilation'], required: true },
  refNo: { type: String, required: true, unique: true },
  subject: { type: String, required: true },
  fromDate: { type: Date },
  toDate: { type: Date },
  examType: { type: String, default: 'All' },
  rows: { type: Array, default: [] },
  letterText: { type: String, required: true },
  generatedBy: {
    facultyId: String,
    name: String,
    designation: String,
  },
  sentTo: { type: String, default: 'ACoE' },
  emailedTo: { type: String, default: '' },
  status: { type: String, enum: ['generated', 'sent'], default: 'generated' },
}, { timestamps: true });

module.exports = mongoose.model('AcoeLetter', acoeLetterSchema);
