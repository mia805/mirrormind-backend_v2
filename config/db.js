const mongoose = require('mongoose');
const config = require('config');

const connectDB = async () => {
  try {
    const db = config.get('mongodbUri');
    await mongoose.connect(db);
    console.log('✅ MongoDB connected');
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  }
};

module.exports = connectDB;
