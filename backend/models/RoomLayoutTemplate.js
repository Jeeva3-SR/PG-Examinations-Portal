const mongoose = require('mongoose');

const roomLayoutTemplateSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  elements: [
    {
      id: { type: String, required: true },
      type: {
        type: String,
        enum: ['Seat', 'Bench', 'Wall', 'Partition', 'Door', 'Emergency Exit', 'Pillar', 'Invigilator Desk', 'Restricted Area'],
        required: true
      },
      x: { type: Number, required: true },
      y: { type: Number, required: true },
      width: { type: Number, default: 1 },
      height: { type: Number, default: 1 },
      label: { type: String, default: '' },
      status: {
        type: String,
        enum: ['Available', 'Disabled', 'Reserved', 'Broken', 'Blocked'],
        default: 'Available'
      },
      rotation: { type: Number, default: 0 },
      locked: { type: Boolean, default: false },
      seatsPerBench: { type: Number, default: 1 },
      benchId: { type: String, default: '' }
    }
  ],
  gridRows: { type: Number, default: 15 },
  gridCols: { type: Number, default: 15 },
  rowLabels: [{ type: String }],
  colLabels: [{ type: String }],
  startRowLabel: { type: String, default: 'A' },
  startColLabel: { type: String, default: '1' },
  rowLabelOrder: { type: String, enum: ['asc', 'desc'], default: 'asc' },
  colLabelOrder: { type: String, enum: ['asc', 'desc'], default: 'asc' }
}, {
  timestamps: true
});

const RoomLayoutTemplate = mongoose.model('RoomLayoutTemplate', roomLayoutTemplateSchema);

module.exports = RoomLayoutTemplate;
