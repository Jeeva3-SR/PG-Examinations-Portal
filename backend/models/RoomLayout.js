const mongoose = require('mongoose');

const roomLayoutSchema = new mongoose.Schema({
  room: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: true
  },
  version: {
    type: Number,
    required: true
  },
  elements: [
    {
      id: { type: String, required: true },
      type: {
        type: String,
        enum: ['Seat', 'Bench', 'Wall', 'Partition', 'Door', 'Emergency Exit', 'Pillar', 'Invigilator Desk', 'Restricted Area'],
        required: true
      },
      x: { type: Number, required: true }, // Grid column (can support decimal positioning for structural elements)
      y: { type: Number, required: true }, // Grid row (can support decimal positioning for structural elements)
      width: { type: Number, default: 1 },
      height: { type: Number, default: 1 },
      label: { type: String, default: '' },
      status: {
        type: String,
        enum: ['Available', 'Disabled', 'Reserved', 'Broken', 'Blocked'],
        default: 'Available'
      },
      rotation: { type: Number, default: 0 }, // Rotation angle in degrees (0, 90, 180, 270)
      locked: { type: Boolean, default: false }, // Locking mechanism to prevent accidental drag/edit
      seatsPerBench: { type: Number, default: 1 }, // For Bench type: number of seats in the bench (1-4)
      benchId: { type: String, default: '' } // Groups seat squares belonging to the same bench
    }
  ],
  gridRows: { type: Number, default: 15 },
  gridCols: { type: Number, default: 15 },
  calculatedCapacity: { type: Number, default: 0 },
  isCurrent: { type: Boolean, default: true },
  rowLabels: [{ type: String }], // Custom row labels e.g. ['A', 'B', 'C', ...]
  colLabels: [{ type: String }], // Custom column labels e.g. ['1', '2', '3', ...]
  startRowLabel: { type: String, default: 'A' },
  startColLabel: { type: String, default: '1' },
  rowLabelOrder: { type: String, enum: ['asc', 'desc'], default: 'asc' },
  colLabelOrder: { type: String, enum: ['asc', 'desc'], default: 'asc' },
  modifiedBy: { type: String, default: 'System' },
  modifiedByUserId: { type: String, default: 'System' }
}, {
  timestamps: true
});

// Ensure a compound index on room and version
roomLayoutSchema.index({ room: 1, version: 1 }, { unique: true });

const RoomLayout = mongoose.model('RoomLayout', roomLayoutSchema);

module.exports = RoomLayout;
