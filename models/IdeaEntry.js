const mongoose = require('mongoose');

const IdeaEntrySchema = new mongoose.Schema({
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
    title: String,
    summary: String,
    audience: String,
    goal: String,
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

module.exports = mongoose.model('IdeaEntry', IdeaEntrySchema);
