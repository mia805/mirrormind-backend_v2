const express = require('express');
const auth = require('../middleware/auth');

const router = express.Router();

const TAVILY_URL = process.env.TAVILY_URL || 'https://api.tavily.com/search';
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;

// @route   POST /api/tavily/search
// @desc    Search via Tavily API
// @access  Private
router.post('/search', auth, async (req, res) => {
  try {
    const {
      query,
      searchDepth = 'basic',
      maxResults = 5,
      includeAnswer = false,
      includeRawContent = false,
      includeImages = false,
    } = req.body || {};

    if (!query || !query.trim()) {
      return res.status(400).json({ msg: 'query is required' });
    }

    if (!TAVILY_API_KEY) {
      return res.status(500).json({ msg: 'Missing Tavily API key' });
    }

    const payload = {
      api_key: TAVILY_API_KEY,
      query: query.trim(),
      search_depth: searchDepth,
      max_results: maxResults,
      include_answer: includeAnswer,
      include_raw_content: includeRawContent,
      include_images: includeImages,
    };

    const response = await fetch(TAVILY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(500).json({
        msg: 'Tavily request failed',
        status: response.status,
        detail: errorText,
      });
    }

    const data = await response.json();
    return res.json(data);
  } catch (err) {
    console.error('[tavily] Search error', err);
    return res.status(500).json({ msg: 'Server error', detail: err.message });
  }
});

module.exports = router;
