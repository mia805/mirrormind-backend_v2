const express = require('express');
const crypto = require('crypto');
const optionalAuth = require('../middleware/optionalAuth');
const auth = require('../middleware/auth');
const User = require('../models/User');
const SchedulePlan = require('../models/SchedulePlan');

const router = express.Router();

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const AI_PROVIDER = (process.env.AI_PROVIDER || 'openai').toLowerCase();

const generateShareId = () => crypto.randomBytes(10).toString('hex');

const createUniqueShareId = async () => {
  let shareId = generateShareId();
  while (await SchedulePlan.exists({ shareId })) {
    shareId = generateShareId();
  }
  return shareId;
};

const buildSystemPrompt = (user, lang) => {
  const language = lang === 'ar' ? 'Arabic' : 'English';
  const parts = [
    'You are MirrorMind, a smart daily planner that turns tasks into a realistic schedule.',
    `Respond ONLY in ${language}. Do not mix languages or use foreign words.`,
    'Return VALID JSON only. No markdown. No extra text.',
    'Use 24-hour times. Keep the plan practical and balanced.',
  ];

  if (user?.name) {
    parts.push(`Address the user by name: ${user.name}.`);
  }

  return parts.join(' ');
};

const normalizeLines = (text) =>
  (text || '')
    .replace(/\+/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const parseTimeToken = (token) => {
  if (!token) return null;
  const cleaned = token.replace(/[^\d:]/g, '');
  if (!cleaned) return null;
  const [rawH, rawM] = cleaned.split(':');
  const h = Number(rawH);
  const m = rawM === undefined ? 0 : Number(rawM);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return { h, m };
};

const to24Hour = ({ h, m }, meridiem) => {
  let hour = h;
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  return { h: hour, m };
};

const pad = (n) => String(n).padStart(2, '0');

const formatTime = ({ h, m }) => `${pad(h)}:${pad(m)}`;

const addMinutes = ({ h, m }, minutes) => {
  const total = h * 60 + m + minutes;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return { h: nh, m: nm };
};

const parseFixedEvents = (constraintsText, defaultDuration) => {
  const lines = normalizeLines(constraintsText);
  return lines
    .map((line) => {
      const meridiem =
        /مساء|pm/i.test(line) ? 'pm' : /صباح|am/i.test(line) ? 'am' : null;
      const timeMatch = line.match(/(\d{1,2})(?::(\d{2}))?/);
      if (!timeMatch) return null;
      const time = parseTimeToken(timeMatch[0]);
      if (!time) return null;
      const normalized = meridiem ? to24Hour(time, meridiem) : time;
      const durationMatch = line.match(/(\d+)\s*(?:minute|minutes|min|دقيقة)/i);
      const hoursMatch = line.match(/(\d+)\s*(?:hour|hours|ساعة|ساعات)/i);
      let duration = defaultDuration || 60;
      if (durationMatch) {
        duration = Number(durationMatch[1]);
      } else if (hoursMatch) {
        duration = Number(hoursMatch[1]) * 60;
      }
      const start = formatTime(normalized);
      const end = formatTime(addMinutes(normalized, duration));
      return {
        title: line,
        start,
        end,
        duration,
      };
    })
    .filter(Boolean);
};

const toNumberOrDefault = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

const buildUserPrompt = (payload) => {
  const {
    date,
    startTime,
    endTime,
    tasks,
    constraints,
    energy,
    focusBlock,
    breakMinutes,
    meetingDuration,
    timezone,
  } = payload;

  const meetingMinutes = toNumberOrDefault(meetingDuration, 60);
  const fixedEvents = parseFixedEvents(constraints, meetingMinutes);

  return [
    `Date: ${date}`,
    `Time window: ${startTime} - ${endTime}`,
    `Timezone: ${timezone}`,
    `Energy level: ${energy}`,
    `Focus block length (minutes): ${focusBlock}`,
    `Break length (minutes): ${breakMinutes}`,
    `Default meeting duration (minutes): ${meetingMinutes}`,
    'Fixed events (cannot move):',
    fixedEvents.length
      ? fixedEvents.map((item) => `- [${item.start}-${item.end}] ${item.title}`).join('\n')
      : 'none',
    'Tasks (one per line):',
    tasks,
    '',
    'IMPORTANT: Always include every fixed event as a block in blocks with type "fixed". If a fixed event conflicts or is outside the time window, still include it and explain in notes.',
    'Output JSON with keys:',
    'summary, date, timezone, blocks (array of {start,end,title,type,notes}), unscheduled (array), tips (array), assumptions (array).',
  ].join('\n');
};

const parseJson = (text) => {
  if (!text) return null;
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch (err) {
    return null;
  }
};

const ensureFixedEvents = (plan, fixedEvents) => {
  if (!plan || !fixedEvents || fixedEvents.length === 0) return plan;
  const blocks = Array.isArray(plan.blocks) ? plan.blocks.slice() : [];
  const existingKey = new Set(
    blocks.map((b) => `${b.start || ''}-${b.end || ''}-${(b.title || '').toLowerCase()}`),
  );
  fixedEvents.forEach((event) => {
    const key = `${event.start}-${event.end}-${event.title.toLowerCase()}`;
    if (!existingKey.has(key)) {
      blocks.push({
        start: event.start,
        end: event.end,
        title: event.title,
        type: 'fixed',
        notes: '',
      });
    }
  });
  blocks.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  return { ...plan, blocks };
};

router.post('/plan', optionalAuth, async (req, res) => {
  try {
    const { manualPlan } = req.body || {};

    if (manualPlan) {
      if (!manualPlan.date) {
        return res.status(400).json({ msg: 'Missing date for manual plan' });
      }

      const planPayload = {
        ...manualPlan,
        timezone: manualPlan.timezone || req.body?.timezone,
      };

      if (req.user?.id) {
        try {
          const saved = await SchedulePlan.create({
            user: req.user.id,
            date: planPayload.date,
            summary: planPayload.summary || '',
            title: planPayload.title || '',
            plan: planPayload,
          });
          return res.json({ ...planPayload, savedId: saved._id });
        } catch (err) {
          console.error('[scheduler] Save manual plan error', err);
        }
      }

      return res.json(planPayload);
    }

    const {
      date,
      startTime,
      endTime,
      tasks,
      constraints,
      energy,
      focusBlock,
      breakMinutes,
      meetingDuration,
      timezone,
      lang,
    } = req.body || {};

    if (!date || !startTime || !endTime || !tasks) {
      return res.status(400).json({ msg: 'Missing required fields' });
    }

    let user = null;
    if (req.user && req.user.id) {
      user = await User.findById(req.user.id).select('name');
    }

    const systemPrompt = buildSystemPrompt(user, lang);
    const userPrompt = buildUserPrompt({
      date,
      startTime,
      endTime,
      tasks,
      constraints,
      energy,
      focusBlock,
      breakMinutes,
      meetingDuration,
      timezone,
    });

    const finalMessages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];

    if (AI_PROVIDER === 'ollama') {
      const model = process.env.OLLAMA_MODEL || 'llama3.2';
      const payload = {
        model,
        messages: finalMessages,
        stream: false,
        options: { temperature: 0.3 },
      };

      const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[scheduler] Ollama error', response.status, errorText);
        return res.status(500).json({ msg: 'AI request failed', detail: errorText, status: response.status });
      }

      const data = await response.json();
      const reply = data?.message?.content?.trim();
      const parsed = parseJson(reply);

      if (!parsed) {
        return res.status(500).json({ msg: 'Invalid AI response' });
      }
      const fixedEvents = parseFixedEvents(constraints, toNumberOrDefault(meetingDuration, 60));
      const ensured = ensureFixedEvents(parsed, fixedEvents);

      if (req.user?.id) {
        try {
          const saved = await SchedulePlan.create({
            user: req.user.id,
            date: ensured.date || date,
            summary: ensured.summary || '',
            plan: ensured,
          });
          return res.json({ ...ensured, savedId: saved._id });
        } catch (err) {
          console.error('[scheduler] Save plan error', err);
        }
      }

      return res.json(ensured);
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ msg: 'Missing OpenAI API key' });
    }

    const payload = {
      model: process.env.OPENAI_MODEL || 'gpt-4.1',
      messages: finalMessages,
      temperature: 0.3,
      max_tokens: 700,
      top_p: 0.9,
    };

    const response = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[scheduler] OpenAI error', response.status, errorText);
      return res.status(500).json({ msg: 'AI request failed', detail: errorText, status: response.status });
    }

    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content?.trim();
    const parsed = parseJson(reply);

    if (!parsed) {
      return res.status(500).json({ msg: 'Invalid AI response' });
    }
    const fixedEvents = parseFixedEvents(constraints, toNumberOrDefault(meetingDuration, 60));
    const ensured = ensureFixedEvents(parsed, fixedEvents);

    if (req.user?.id) {
      try {
        const saved = await SchedulePlan.create({
          user: req.user.id,
          date: ensured.date || date,
          summary: ensured.summary || '',
          plan: ensured,
        });
        return res.json({ ...ensured, savedId: saved._id });
      } catch (err) {
        console.error('[scheduler] Save plan error', err);
      }
    }

    return res.json(ensured);
  } catch (err) {
    console.error('[scheduler] Server error', err);
    return res.status(500).json({ msg: 'Server error', detail: err.message });
  }
});

// @route   GET api/scheduler/plans
// @desc    Get saved plans for user
router.get('/plans', auth, async (req, res) => {
  try {
    const plans = await SchedulePlan.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(30);

    return res.json(plans);
  } catch (err) {
    console.error('[scheduler] Plans error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PATCH api/scheduler/plans/:id
// @desc    Rename a saved plan
router.patch('/plans/:id', auth, async (req, res) => {
  try {
    const { title } = req.body || {};
    if (!title || !title.trim()) {
      return res.status(400).json({ msg: 'title is required' });
    }
    const plan = await SchedulePlan.findById(req.params.id);
    if (!plan) {
      return res.status(404).json({ msg: 'Plan not found' });
    }
    if (plan.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    plan.title = title.trim();
    await plan.save();
    return res.json(plan);
  } catch (err) {
    console.error('[scheduler] Rename plan error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/scheduler/plans/:id
// @desc    Delete a saved plan
router.delete('/plans/:id', auth, async (req, res) => {
  try {
    const plan = await SchedulePlan.findById(req.params.id);
    if (!plan) {
      return res.status(404).json({ msg: 'Plan not found' });
    }
    if (plan.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    await plan.deleteOne();
    return res.json({ success: true });
  } catch (err) {
    console.error('[scheduler] Delete plan error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/scheduler/plans/:id/share
// @desc    Create or fetch a share link for a plan
router.post('/plans/:id/share', auth, async (req, res) => {
  try {
    const plan = await SchedulePlan.findById(req.params.id);
    if (!plan) {
      return res.status(404).json({ msg: 'Plan not found' });
    }
    if (plan.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    if (!plan.shareId) {
      plan.shareId = await createUniqueShareId();
      plan.sharedAt = new Date();
      await plan.save();
    }
    return res.json({ shareId: plan.shareId });
  } catch (err) {
    console.error('[scheduler] Share plan error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/scheduler/plans/:id/share
// @desc    Revoke a share link for a plan
router.delete('/plans/:id/share', auth, async (req, res) => {
  try {
    const plan = await SchedulePlan.findById(req.params.id);
    if (!plan) {
      return res.status(404).json({ msg: 'Plan not found' });
    }
    if (plan.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    plan.shareId = undefined;
    plan.sharedAt = undefined;
    await plan.save();
    return res.json({ success: true });
  } catch (err) {
    console.error('[scheduler] Unshare plan error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   GET api/scheduler/shared/:shareId
// @desc    Get a shared plan (public)
router.get('/shared/:shareId', async (req, res) => {
  try {
    const plan = await SchedulePlan.findOne({ shareId: req.params.shareId });
    if (!plan) {
      return res.status(404).json({ msg: 'Plan not found' });
    }
    return res.json({
      title: plan.title,
      summary: plan.summary,
      date: plan.date,
      plan: plan.plan,
      sharedAt: plan.sharedAt,
      createdAt: plan.createdAt,
    });
  } catch (err) {
    console.error('[scheduler] Shared plan error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
