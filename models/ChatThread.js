const mongoose = require('mongoose');

const ChatThreadSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  title: {
    type: String,
    trim: true,
    default: 'New chat',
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

module.exports = mongoose.model('ChatThread', ChatThreadSchema);
