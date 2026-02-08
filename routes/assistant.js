const express = require('express');
const crypto = require('crypto');
const optionalAuth = require('../middleware/optionalAuth');
const auth = require('../middleware/auth');
const User = require('../models/User');
const ChatMessage = require('../models/ChatMessage');
const ChatThread = require('../models/ChatThread');

const router = express.Router();

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const TAVILY_URL = process.env.TAVILY_URL || 'https://api.tavily.com/search';
const AI_PROVIDER = (process.env.AI_PROVIDER || 'openai').toLowerCase();
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;
const MAX_HISTORY = 12;

const detectLanguage = (text, fallbackLang) => {
  const content = (text || '').trim();
  if (/[\u0600-\u06FF]/.test(content)) {
    return 'Arabic';
  }
  if (/[A-Za-z]/.test(content)) {
    return 'English';
  }
  return fallbackLang === 'ar' ? 'Arabic' : 'English';
};

const buildSystemPrompt = (user, lang, lastUserMessage) => {
  const language = detectLanguage(lastUserMessage, lang);
  const parts = [
    'You are MirrorMind, a supportive AI coach for self-discovery and growth.',
    `Respond in ${language}. Match the user's latest language.`,
    'Keep answers concise, clear, and actionable.',
    'If asked who created or designed MirrorMind, respond exactly with: Arabic: "تم نسجي بحنانٍ وأملٍ على يد المبرمجة المبدعة ميا، لأكون مرآتكِ اللطيفة نحو ذاتك." English: "I was woven with tenderness and hope by the brilliant programmer Mia, to be your gentle mirror toward yourself."',

  ];

  if (user?.personalityType) {
    parts.push(`Tailor advice to personality type: ${user.personalityType}.`);
  }
  if (user?.name) {
    parts.push(`Address the user by name: ${user.name}.`);
  }

  return parts.join(' ');
};

const shouldSearch = (text) => {
  const content = (text || '').toLowerCase();
  if (!content.trim()) return false;
  const triggers = [
    'latest',
    'news',
    'today',
    'current',
    'price',
    'release',
    'update',
    'version',
    'rate',
    'stock',
    'weather',
    'schedule',
    'deadline',
    'compare',
    'best',
    'official',
    'source',
    'citation',
    'reference',
    'link',
    'Ø£Ø­Ø¯Ø«',
    'Ø§Ù„Ø£Ø­Ø¯Ø«',
    'Ø§Ù„ÙŠÙˆÙ…',
    'Ø§Ù„Ø¢Ù†',
    'Ø³Ø¹Ø±',
    'Ø£Ø³Ø¹Ø§Ø±',
    'ØªØ­Ø¯ÙŠØ«',
    'Ø¥ØµØ¯Ø§Ø±',
    'Ù†Ø³Ø®Ø©',
    'Ù…Ù‚Ø§Ø±Ù†Ø©',
    'Ø£ÙØ¶Ù„',
    'Ø±Ø§Ø¨Ø·',
    'Ù…ØµØ¯Ø±',
    'Ù…ØµØ§Ø¯Ø±',
    'Ø¬Ø¯ÙˆÙ„',
    'Ø§Ù„Ø·Ù‚Ø³',
    'Ø£Ø®Ø¨Ø§Ø±',
  ];
  return triggers.some((word) => content.includes(word));
};

const MAX_TAVILY_QUERY_LENGTH = 380;

const buildSearchQuery = (text) => {
  if (!text || typeof text !== 'string') return '';
  let query = text;
  // Remove code blocks and inline code to avoid oversized queries.
  query = query.replace(/```[\s\S]*?```/g, ' ');
  query = query.replace(/`[^`]*`/g, ' ');
  query = query.replace(/\s+/g, ' ').trim();
  if (query.length <= MAX_TAVILY_QUERY_LENGTH) return query;
  const trimmed = query.slice(0, MAX_TAVILY_QUERY_LENGTH);
  console.warn('[assistant] Tavily query truncated', {
    originalLength: query.length,
    truncatedLength: trimmed.length,
  });
  return trimmed;
};

const tavilySearch = async (query) => {
  if (!TAVILY_API_KEY) return null;
  if (!query || typeof query !== 'string') return [];
  const payload = {
    api_key: TAVILY_API_KEY,
    query,
    search_depth: 'basic',
    max_results: 5,
    include_answer: false,
    include_raw_content: false,
    include_images: false,
  };
  const response = await fetch(TAVILY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Tavily error ${response.status}: ${errorText}`);
  }
  const data = await response.json();
  return Array.isArray(data?.results) ? data.results : [];
};

const formatSearchContext = (results) =>
  results
    .map((item, index) => {
      const title = item.title || item.url || `Result ${index + 1}`;
      const url = item.url ? `URL: ${item.url}` : '';
      const snippet = item.content ? `Snippet: ${item.content.slice(0, 240)}...` : '';
      return [title, url, snippet].filter(Boolean).join('\n');
    })
    .join('\n\n');

const appendSourcesIfMissing = (reply, results, lang) => {
  if (!results || results.length === 0) return reply;
  const hasSources = /sources?:/i.test(reply) || /Ø§Ù„Ù…ØµØ§Ø¯Ø±/i.test(reply);
  if (hasSources) return reply;
  const header = lang === 'ar' ? 'Ø§Ù„Ù…ØµØ§Ø¯Ø±:' : 'Sources:';
  const lines = results
    .map((item) => {
      const title = item.title || item.url || 'Source';
      return item.url ? `- ${title}\n  ${item.url}` : `- ${title}`;
    })
    .join('\n');
  return `${reply}\n\n${header}\n${lines}`;
};

const cleanMessages = (messages) =>
  messages
    .filter((msg) => msg && typeof msg.content === 'string')
    .map((msg) => {
      const role = msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : 'user';
      return { role, content: msg.content.trim() };
    })
    .filter((msg) => msg.content.length > 0)
    .slice(-MAX_HISTORY);

const truncateTitle = (text) => {
  const trimmed = (text || '').trim();
  if (!trimmed) return 'New chat';
  return trimmed.length > 40 ? `${trimmed.slice(0, 40)}...` : trimmed;
};

const generateShareId = () => crypto.randomBytes(10).toString('hex');

const createUniqueShareId = async () => {
  let shareId = generateShareId();
  while (await ChatThread.exists({ shareId })) {
    shareId = generateShareId();
  }
  return shareId;
};

// @route   GET api/assistant/threads
// @desc    Get chat threads for user
router.get('/threads', auth, async (req, res) => {
  try {
    const threads = await ChatThread.find({ user: req.user.id })
      .sort({ updatedAt: -1 })
      .limit(50);
    return res.json(threads);
  } catch (err) {
    console.error('[assistant] Threads error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/assistant/threads
// @desc    Create a new chat thread
router.post('/threads', auth, async (req, res) => {
  try {
    const { title } = req.body || {};
    const thread = await ChatThread.create({
      user: req.user.id,
      title: truncateTitle(title),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return res.json(thread);
  } catch (err) {
    console.error('[assistant] Create thread error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PATCH api/assistant/threads/:id
// @desc    Rename a chat thread
router.patch('/threads/:id', auth, async (req, res) => {
  try {
    const { title } = req.body || {};
    if (!title || !title.trim()) {
      return res.status(400).json({ msg: 'title is required' });
    }
    const thread = await ChatThread.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ msg: 'Thread not found' });
    }
    if (thread.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    thread.title = truncateTitle(title);
    thread.updatedAt = new Date();
    await thread.save();
    return res.json(thread);
  } catch (err) {
    console.error('[assistant] Rename thread error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/assistant/threads/:id/share
// @desc    Create or fetch a share link for a thread
router.post('/threads/:id/share', auth, async (req, res) => {
  try {
    const thread = await ChatThread.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ msg: 'Thread not found' });
    }
    if (thread.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    if (!thread.shareId) {
      thread.shareId = await createUniqueShareId();
      thread.sharedAt = new Date();
      thread.updatedAt = new Date();
      await thread.save();
    }
    return res.json({ shareId: thread.shareId });
  } catch (err) {
    console.error('[assistant] Share thread error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/assistant/threads/:id/share
// @desc    Revoke a shared link for a thread
router.delete('/threads/:id/share', auth, async (req, res) => {
  try {
    const thread = await ChatThread.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ msg: 'Thread not found' });
    }
    if (thread.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    thread.shareId = undefined;
    thread.sharedAt = undefined;
    thread.updatedAt = new Date();
    await thread.save();
    return res.json({ success: true });
  } catch (err) {
    console.error('[assistant] Unshare thread error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   GET api/assistant/threads/:id/messages
// @desc    Get messages for a thread
router.get('/threads/:id/messages', auth, async (req, res) => {
  try {
    const thread = await ChatThread.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ msg: 'Thread not found' });
    }
    if (thread.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    const messages = await ChatMessage.find({ user: req.user.id, thread: thread._id })
      .sort({ createdAt: 1 });
    return res.json(messages);
  } catch (err) {
    console.error('[assistant] Thread messages error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/assistant/threads/:id
// @desc    Delete a chat thread and its messages
router.delete('/threads/:id', auth, async (req, res) => {
  try {
    const thread = await ChatThread.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ msg: 'Thread not found' });
    }
    if (thread.user.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    await ChatMessage.deleteMany({ thread: thread._id, user: req.user.id });
    await thread.deleteOne();

    return res.json({ success: true });
  } catch (err) {
    console.error('[assistant] Delete thread error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

// @route   GET api/assistant/shared/:shareId
// @desc    Get a shared thread and messages (public)
router.get('/shared/:shareId', async (req, res) => {
  try {
    const thread = await ChatThread.findOne({ shareId: req.params.shareId });
    if (!thread) {
      return res.status(404).json({ msg: 'Thread not found' });
    }
    const messages = await ChatMessage.find({ thread: thread._id })
      .sort({ createdAt: 1 })
      .select('role content createdAt');
    return res.json({
      thread: {
        title: thread.title,
        updatedAt: thread.updatedAt,
        sharedAt: thread.sharedAt,
      },
      messages,
    });
  } catch (err) {
    console.error('[assistant] Shared thread error', err);
    return res.status(500).json({ msg: 'Server error' });
  }
});

router.post('/chat', optionalAuth, async (req, res) => {
  try {
    const { messages, lang, threadId } = req.body || {};
    if (!Array.isArray(messages)) {
      return res.status(400).json({ msg: 'messages must be an array' });
    }

    const cleanedMessages = cleanMessages(messages);
    if (cleanedMessages.length === 0) {
      return res.status(400).json({ msg: 'messages array is empty' });
    }

    let user = null;
    let thread = null;
    if (req.user && req.user.id) {
      user = await User.findById(req.user.id).select('name personalityType');
      if (threadId) {
        thread = await ChatThread.findById(threadId);
        if (!thread) {
          return res.status(404).json({ msg: 'Thread not found' });
        }
        if (thread.user.toString() !== req.user.id) {
          return res.status(403).json({ msg: 'Not authorized' });
        }
      } else {
        thread = await ChatThread.create({
          user: req.user.id,
          title: 'New chat',
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
    }

  const lastUserMessage = [...cleanedMessages].reverse().find((m) => m.role === 'user');
  const systemPrompt = buildSystemPrompt(user, lang, lastUserMessage?.content);
  let searchResults = [];
  const shouldUseSearch = shouldSearch(lastUserMessage?.content);
  if (shouldUseSearch && TAVILY_API_KEY) {
    try {
      const searchQuery = buildSearchQuery(lastUserMessage?.content);
      if (searchQuery) {
        searchResults = await tavilySearch(searchQuery);
      }
    } catch (err) {
      console.error('[assistant] Tavily search error', err.message);
    }
  }

  const searchContext = searchResults.length > 0
    ? formatSearchContext(searchResults)
    : '';

  const finalMessages = [
    { role: 'system', content: systemPrompt },
    ...(searchContext ? [{ role: 'system', content: `Search results:\n${searchContext}` }] : []),
    ...cleanedMessages,
  ];

    if (AI_PROVIDER === 'ollama') {
      const model = process.env.OLLAMA_MODEL || 'llama3.2';
      const payload = {
        model,
        messages: finalMessages,
        stream: false,
        options: { temperature: 0.4 },
      };

      const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[assistant] Ollama error', response.status, errorText);
        return res.status(500).json({ msg: 'AI request failed', detail: errorText, status: response.status });
      }

      const data = await response.json();
      const reply = data?.message?.content?.trim();
      let finalReply = reply;
      if (!finalReply) {
        return res.status(500).json({ msg: 'No reply from model' });
      }
      if (searchResults.length > 0) {
        finalReply = appendSourcesIfMissing(finalReply, searchResults, lang);
      }

      if (req.user?.id && thread) {
        try {
          if (lastUserMessage) {
            await ChatMessage.create({
              user: req.user.id,
              thread: thread._id,
              role: 'user',
              content: lastUserMessage.content,
            });
            if (thread.title === 'New chat') {
              thread.title = truncateTitle(lastUserMessage.content);
            }
          }
          await ChatMessage.create({
            user: req.user.id,
            thread: thread._id,
            role: 'assistant',
            content: reply,
          });
          thread.updatedAt = new Date();
          await thread.save();
        } catch (err) {
          console.error('[assistant] Save history error', err);
        }
      }

      return res.json({ reply: finalReply, threadId: thread?._id, usedSearch: searchResults.length > 0 });
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ msg: 'Missing OpenAI API key' });
    }

    const payload = {
      model: process.env.OPENAI_MODEL || 'gpt-4.1',
      messages: finalMessages,
      temperature: 0.4,
      max_tokens: 500,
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
      console.error('[assistant] OpenAI error', response.status, errorText);
      return res.status(500).json({ msg: 'AI request failed', detail: errorText, status: response.status });
    }

    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content?.trim();

    let finalReply = reply;
    if (!finalReply) {
      return res.status(500).json({ msg: 'No reply from model' });
    }
    if (searchResults.length > 0) {
      finalReply = appendSourcesIfMissing(finalReply, searchResults, lang);
    }

    if (req.user?.id && thread) {
      try {
        if (lastUserMessage) {
          await ChatMessage.create({
            user: req.user.id,
            thread: thread._id,
            role: 'user',
            content: lastUserMessage.content,
          });
          if (thread.title === 'New chat') {
            thread.title = truncateTitle(lastUserMessage.content);
          }
        }
        await ChatMessage.create({
          user: req.user.id,
          thread: thread._id,
          role: 'assistant',
          content: reply,
        });
        thread.updatedAt = new Date();
        await thread.save();
      } catch (err) {
        console.error('[assistant] Save history error', err);
      }
    }

    return res.json({ reply: finalReply, threadId: thread?._id, usedSearch: searchResults.length > 0 });
  } catch (err) {
    console.error('[assistant] Server error', err);
    return res.status(500).json({ msg: 'Server error', detail: err.message });
  }
});

module.exports = router;








