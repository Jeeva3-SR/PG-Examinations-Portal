const mongoose = require('mongoose');

const roleHistorySchema = new mongoose.Schema(
  {
    facultyId: {
      type: String,
      required: true,
      ref: 'Faculty'
    },
    facultyName: {
      type: String,
      required: true
    },

    role: {
      type: String,
      required: true,
      enum: ['Faculty', 'Coordinator', 'Assistant Coordinator', 'HoD', 'Admin']
    },

    startDate: {
      type: Date,
      required: true,
      default: Date.now
    },

    endDate: {
      type: Date,
      default: null
    },

    assignedBy: {
      type: String,
      required: true
    }
  },
  {
    collection: 'rolehistory'
  }
);

module.exports = mongoose.model('RoleHistory', roleHistorySchema);