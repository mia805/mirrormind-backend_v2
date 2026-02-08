const express = require('express');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const PassionEntry = require('../models/PassionEntry');

const router = express.Router();

const generateShareId = () => crypto.randomBytes(10).toString('hex');

const createUniqueShareId = async () => {
  let shareId = generateShareId();
  while (await PassionEntry.exists({ shareId })) {
    shareId = generateShareId();
  }
  return shareId;
};

// @route   GET api/passion
// @desc    Get saved passion entries for user
router.get('/', auth, async (req, res) => {
  try {
    const entries = await PassionEntry.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50);
    return res.json(entries);
  } catch (err) {
    console.error('[passion] List error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/passion
// @desc    Save a passion entry
router.post('/', auth, async (req, res) => {
  try {
    const { title, form, result } = req.body || {};
    if (!form || !result) {
      return res.status(400).json({ msg: 'Missing required fields' });
    }
    const baseTitle = (title || form.personality || form.interests || '').trim();
    const safeTitle = baseTitle || 'Passion entry';
    const entry = await PassionEntry.create({
      user: req.user.id,
      title: safeTitle,
      form,
      result,
    });
    return res.status(201).json(entry);
  } catch (err) {
    console.error('[passion] Save error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PATCH api/passion/:id
// @desc    Rename passion entry
router.patch('/:id', auth, async (req, res) => {
  try {
    const { title } = req.body || {};
    if (!title || !title.trim()) {
      return res.status(400).json({ msg: 'title is required' });
    }
    const entry = await PassionEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Passion entry not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    entry.title = title.trim();
    entry.updatedAt = new Date();
    await entry.save();
    return res.json(entry);
  } catch (err) {
    console.error('[passion] Rename error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/passion/:id
// @desc    Delete passion entry
router.delete('/:id', auth, async (req, res) => {
  try {
    const entry = await PassionEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Passion entry not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    await entry.deleteOne();
    return res.json({ success: true });
  } catch (err) {
    console.error('[passion] Delete error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/passion/:id/share
// @desc    Create or fetch share link for passion entry
router.post('/:id/share', auth, async (req, res) => {
  try {
    const entry = await PassionEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Passion entry not found' });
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
    console.error('[passion] Share error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/passion/:id/share
// @desc    Revoke a share link for a passion entry
router.delete('/:id/share', auth, async (req, res) => {
  try {
    const entry = await PassionEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ msg: 'Passion entry not found' });
    }
    if (entry.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    entry.shareId = undefined;
    entry.sharedAt = undefined;
    await entry.save();
    return res.json({ success: true });
  } catch (err) {
    console.error('[passion] Unshare error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   GET api/passion/shared/:shareId
// @desc    Get shared passion entry (public)
router.get('/shared/:shareId', async (req, res) => {
  try {
    const entry = await PassionEntry.findOne({ shareId: req.params.shareId });
    if (!entry) {
      return res.status(404).json({ msg: 'Passion entry not found' });
    }
    return res.json({
      title: entry.title,
      form: entry.form,
      result: entry.result,
      sharedAt: entry.sharedAt,
      createdAt: entry.createdAt,
    });
  } catch (err) {
    console.error('[passion] Shared error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
