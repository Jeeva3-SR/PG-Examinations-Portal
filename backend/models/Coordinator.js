const mongoose = require('mongoose');

const coordinatorSchema = new mongoose.Schema({
  name: { type: String, required: true },
  designation: { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('Coordinator', coordinatorSchema);
