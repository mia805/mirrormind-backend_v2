const express = require('express');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const IdeaEntry = require('../models/IdeaEntry');

const router = express.Router();

const generateShareId = () => crypto.randomBytes(10).toString('hex');

const createUniqueShareId = async () => {
  let shareId = generateShareId();
  while (await IdeaEntry.exists({ shareId })) {
    shareId = generateShareId();
  }
  return shareId;
};

// @route   GET api/ideas
// @desc    Get saved idea entries for user
router.get('/', auth, async (req, res) => {
  try {
    const entries = await IdeaEntry.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50);
    return res.json(entries);
  } catch (err) {
    console.error('[ideas] List error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/ideas
// @desc    Save an idea entry
router.post('/', auth, async (req, res) => {
  try {
    const { title, form, result } = req.body || {};
    if (!form || !result) {
      return res.status(400).json({ msg: 'Missing required fields' });
    }
    const baseTitle = (title || form.title || '').trim();
    const safeTitle = baseTitle || 'Idea entry';
    const entry = await IdeaEntry.create({
      user: req.user.id,
      title: safeTitle,
      form,
      result,
    });
    return res.status(201).json(entry);
  } catch (err) {
    console.error('[ideas] Save error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PATCH api/ideas/:id
// @desc    Rename idea entry
router.patch('/:id', auth, async (req, res) => {
  try {
    const { title } = req.body || {};
    if (!title || !title.trim()) {
      return res.status(400).json({ msg: 'title is required' });
    }
    const entry = await IdeaEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Idea not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    entry.title = title.trim();
    entry.updatedAt = new Date();
    await entry.save();
    return res.json(entry);
  } catch (err) {
    console.error('[ideas] Rename error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/ideas/:id
// @desc    Delete idea entry
router.delete('/:id', auth, async (req, res) => {
  try {
    const entry = await IdeaEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Idea not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    await entry.deleteOne();
    return res.json({ success: true });
  } catch (err) {
    console.error('[ideas] Delete error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/ideas/:id/share
// @desc    Create or fetch share link for idea entry
router.post('/:id/share', auth, async (req, res) => {
  try {
    const entry = await IdeaEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Idea not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    if (!entry.shareId) {
      entry.shareId = await createUniqueShareId();
      entry.sharedAt = new Date();
      await entry.save();
    }
    return res.json({ shareId: entry.shareId });
  } catch (err) {
    console.error('[ideas] Share error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/ideas/:id/share
// @desc    Revoke a share link for an idea entry
router.delete('/:id/share', auth, async (req, res) => {
  try {
    const entry = await IdeaEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Idea not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    entry.shareId = undefined;
    entry.sharedAt = undefined;
    await entry.save();
    return res.json({ success: true });
  } catch (err) {
    console.error('[ideas] Unshare error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   GET api/ideas/shared/:shareId
// @desc    Get shared idea entry (public)
router.get('/shared/:shareId', async (req, res) => {
  try {
    const entry = await IdeaEntry.findOne({ shareId: req.params.shareId });
    if (!entry) {
      return res.status(404).json({ msg: 'Idea not found' });
    }
    return res.json({
      title: entry.title,
      form: entry.form,
      result: entry.result,
      sharedAt: entry.sharedAt,
      createdAt: entry.createdAt,
    });
  } catch (err) {
    console.error('[ideas] Shared error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
