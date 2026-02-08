const mongoose = require('mongoose');

const SchedulePlanSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  date: {
    type: String,
  },
  summary: {
    type: String,
  },
  title: {
    type: String,
    trim: true,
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
  plan: {
    type: Object,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('SchedulePlan', SchedulePlanSchema);
