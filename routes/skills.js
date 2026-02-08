const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const Skill = require('../models/Skill');
const SkillRequest = require('../models/SkillRequest');

const allowedCategories = new Set(['music', 'tech', 'art', 'business', 'lifestyle']);

// @route   GET api/skills
// @desc    Get all skills
router.get('/', async (req, res) => {
  try {
    const skills = await Skill.find()
      .sort({ createdAt: -1 })
      .populate('user', ['name']);
    res.json(skills);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('??? ?? ???????');
  }
});

// @route   POST api/skills
// @desc    Add a new skill
router.post('/', auth, async (req, res) => {
  try {
    const { title, description, category } = req.body;

    if (!title || !description || !category) {
      return res.status(400).json({ msg: '???? ????? ???? ??????' });
    }

    if (!allowedCategories.has(category)) {
      return res.status(400).json({ msg: '??????? ??? ????' });
    }

    const skill = new Skill({
      title: title.trim(),
      description: description.trim(),
      category,
      user: req.user.id,
    });

    await skill.save();
    const populated = await Skill.findById(skill._id).populate('user', ['name']);

    res.status(201).json(populated);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('??? ?? ???????');
  }
});

// @route   PUT api/skills/:id
// @desc    Update a skill (owner only)
router.put('/:id', auth, async (req, res) => {
  try {
    const { title, description, category } = req.body;

    if (!title || !description || !category) {
      return res.status(400).json({ msg: '???? ????? ???? ??????' });
    }

    if (!allowedCategories.has(category)) {
      return res.status(400).json({ msg: '??????? ??? ????' });
    }

    const skill = await Skill.findById(req.params.id);
    if (!skill) {
      return res.status(404).json({ msg: '??????? ??? ??????' });
    }

    if (skill.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: '??? ???? ??' });
    }

    skill.title = title.trim();
    skill.description = description.trim();
    skill.category = category;

    await skill.save();
    const populated = await Skill.findById(skill._id).populate('user', ['name']);

    res.json(populated);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('??? ?? ???????');
  }
});

// @route   DELETE api/skills/:id
// @desc    Delete a skill (owner only)
router.delete('/:id', auth, async (req, res) => {
  try {
    const skill = await Skill.findById(req.params.id);
    if (!skill) {
      return res.status(404).json({ msg: '??????? ??? ??????' });
    }

    if (skill.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: '??? ???? ??' });
    }

    await skill.deleteOne();
    res.json({ msg: '?? ??? ???????' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('??? ?? ???????');
  }
});



// @route   POST api/skills/:id/contact
// @desc    Create a contact request for a skill owner
router.post('/:id/contact', auth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ msg: 'Invalid skill id' });
    }
    const { message, allowSelf } = req.body || {};
    if (!message || !message.trim()) {
      return res.status(400).json({ msg: 'Message is required' });
    }

    const skill = await Skill.findById(req.params.id).select('user title category');
    if (!skill) {
      return res.status(404).json({ msg: 'Skill not found' });
    }

    const ownerId = skill.user;
    if (!ownerId) {
      return res.status(400).json({ msg: 'Skill owner not found' });
    }

    if (ownerId.toString() === req.user.id && !allowSelf) {
      return res.status(400).json({ msg: 'Cannot contact your own skill' });
    }

    const request = new SkillRequest({
      skill: skill._id,
      fromUser: req.user.id,
      toUser: ownerId,
      message: message.trim(),
      messages: [
        {
          sender: req.user.id,
          message: message.trim(),
        },
      ],
    });

    await request.save();
    const populated = await request.populate([
      { path: 'fromUser', select: 'name email' },
      { path: 'skill', select: 'title category' },
    ]);

    return res.json(populated);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   GET api/skills/requests/inbox
// @desc    Get contact requests for current user (skill owner)
router.get('/requests/inbox', auth, async (req, res) => {
  try {
    const requests = await SkillRequest.find({ toUser: req.user.id })
      .sort({ createdAt: -1 })
      .populate('fromUser', 'name email')
      .populate('skill', 'title category');

    return res.json(requests);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   GET api/skills/requests/sent
// @desc    Get contact requests sent by current user
router.get('/requests/sent', auth, async (req, res) => {
  try {
    const requests = await SkillRequest.find({ fromUser: req.user.id })
      .sort({ createdAt: -1 })
      .populate('toUser', 'name email')
      .populate('skill', 'title category');

    return res.json(requests);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   GET api/skills/requests/:id
// @desc    Get a single request (conversation)
router.get('/requests/:id', auth, async (req, res) => {
  try {
    const request = await SkillRequest.findById(req.params.id)
      .populate('fromUser', 'name email')
      .populate('toUser', 'name email')
      .populate('skill', 'title category');

    if (!request) {
      return res.status(404).json({ msg: 'Request not found' });
    }

    const isParticipant =
      request.fromUser?._id?.toString() === req.user.id ||
      request.toUser?._id?.toString() === req.user.id;

    if (!isParticipant) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    return res.json(request);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});


// @route   PATCH api/skills/requests/:id
// @desc    Update request status (accept/decline)
router.patch('/requests/:id', auth, async (req, res) => {
  try {
    const { status } = req.body || {};
    if (!['accepted', 'declined'].includes(status)) {
      return res.status(400).json({ msg: 'Invalid status' });
    }

    const request = await SkillRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ msg: 'Request not found' });
    }

    if (request.toUser.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    request.status = status;
    await request.save();

    const populated = await request.populate([
      { path: 'fromUser', select: 'name email' },
      { path: 'skill', select: 'title category' },
    ]);

    return res.json(populated);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   POST api/skills/requests/:id/reply
// @desc    Reply to a request (owner only)
router.post('/requests/:id/reply', auth, async (req, res) => {
  try {
    const { message } = req.body || {};
    if (!message || !message.trim()) {
      return res.status(400).json({ msg: 'Reply message is required' });
    }

    const request = await SkillRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ msg: 'Request not found' });
    }

    if (request.toUser.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    request.replyMessage = message.trim();
    request.repliedAt = new Date();
    request.messages.push({
      sender: req.user.id,
      message: message.trim(),
    });
    await request.save();

    const populated = await request.populate([
      { path: 'fromUser', select: 'name email' },
      { path: 'skill', select: 'title category' },
    ]);

    return res.json(populated);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   POST api/skills/requests/:id/messages
// @desc    Post a message in a request conversation
router.post('/requests/:id/messages', auth, async (req, res) => {
  try {
    const { message } = req.body || {};
    if (!message || !message.trim()) {
      return res.status(400).json({ msg: 'Message is required' });
    }

    const request = await SkillRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ msg: 'Request not found' });
    }

    const isParticipant =
      request.fromUser.toString() === req.user.id ||
      request.toUser.toString() === req.user.id;

    if (!isParticipant) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    request.messages.push({
      sender: req.user.id,
      message: message.trim(),
    });
    await request.save();

    const populated = await request.populate([
      { path: 'fromUser', select: 'name email' },
      { path: 'toUser', select: 'name email' },
      { path: 'skill', select: 'title category' },
    ]);

    return res.json(populated);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   PATCH api/skills/requests/:id/messages/:messageId
// @desc    Edit a message in a request conversation (sender only)
router.patch('/requests/:id/messages/:messageId', auth, async (req, res) => {
  try {
    const { message } = req.body || {};
    if (!message || !message.trim()) {
      return res.status(400).json({ msg: 'Message is required' });
    }

    const request = await SkillRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ msg: 'Request not found' });
    }

    const isParticipant =
      request.fromUser.toString() === req.user.id ||
      request.toUser.toString() === req.user.id;

    if (!isParticipant) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const messageDoc = request.messages.id(req.params.messageId);
    if (!messageDoc) {
      return res.status(404).json({ msg: 'Message not found' });
    }

    if (messageDoc.sender.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    messageDoc.message = message.trim();
    messageDoc.updatedAt = new Date();
    await request.save();

    const populated = await request.populate([
      { path: 'fromUser', select: 'name email' },
      { path: 'toUser', select: 'name email' },
      { path: 'skill', select: 'title category' },
    ]);

    return res.json(populated);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});

// @route   DELETE api/skills/requests/:id/messages/:messageId
// @desc    Delete a message in a request conversation (sender only)
router.delete('/requests/:id/messages/:messageId', auth, async (req, res) => {
  try {
    const request = await SkillRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ msg: 'Request not found' });
    }

    const isParticipant =
      request.fromUser.toString() === req.user.id ||
      request.toUser.toString() === req.user.id;

    if (!isParticipant) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const messageDoc = request.messages.id(req.params.messageId);
    if (!messageDoc) {
      return res.status(404).json({ msg: 'Message not found' });
    }

    if (messageDoc.sender.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    messageDoc.deleteOne();
    await request.save();

    const populated = await request.populate([
      { path: 'fromUser', select: 'name email' },
      { path: 'toUser', select: 'name email' },
      { path: 'skill', select: 'title category' },
    ]);

    return res.json(populated);
  } catch (err) {
    console.error(err);
    return res.status(500).send('Server error');
  }
});
module.exports = router;
