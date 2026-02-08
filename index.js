require('dotenv').config();
﻿const path = require('path');
process.env.NODE_CONFIG_DIR = process.env.NODE_CONFIG_DIR || path.join(__dirname, 'config');

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const mongoose = require('mongoose');

const app = express();

connectDB();

mongoose.connection.on('connected', () => {
  console.log('DB host:', mongoose.connection.host);
  console.log('DB name:', mongoose.connection.db?.databaseName);
});

app.use(cors());
app.use(express.json({ extended: false }));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/skills', require('./routes/skills'));
app.use('/api/test', require('./routes/test'));
app.use('/api/assistant', require('./routes/assistant'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/tavily', require('./routes/tavily'));
app.use('/api/scheduler', require('./routes/scheduler'));
app.use('/api/profile', require('./routes/profile'));
app.use('/api/ideas', require('./routes/ideas'));
app.use('/api/passion', require('./routes/passion'));
app.use('/api/contact', require('./routes/contact'));

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/', (req, res) => {
  res.send('MirrorMind backend is running ✅');
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Backend running on port ${PORT}`);
});
