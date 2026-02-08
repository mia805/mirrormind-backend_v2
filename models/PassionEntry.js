const mongoose = require('mongoose');

const PassionEntrySchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  title: {
    type: String,
    trim: true,
  },
  form: {
    personality: String,
    interests: String,
    strengths: String,
    values: String,
    constraints: String,
  },
  result: {
    type: Object,
    required: true,
  },
  shareId: {
    type: String,
    trim: true,
    unique: true,
    sparse: true,
  },
  sharedAt: {
    type: Date,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('PassionEntry', PassionEntrySchema);
