const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const User = require('../models/User');

const QUESTION_DIMENSIONS = {
  // Extraversion (E) vs Introversion (I) -> positive favors E
  e1: 'EI', e2: 'EI', e3: 'EI', e4: 'EI', e5: 'EI', e6: 'EI', e7: 'EI',
  // Sensing (S) vs Intuition (N) -> positive favors S
  s1: 'SN', s2: 'SN', s3: 'SN', s4: 'SN', s5: 'SN', s6: 'SN', s7: 'SN',
  // Thinking (T) vs Feeling (F) -> positive favors T
  t1: 'TF', t2: 'TF', t3: 'TF', t4: 'TF', t5: 'TF', t6: 'TF', t7: 'TF',
  // Judging (J) vs Perceiving (P) -> positive favors J
  j1: 'JP', j2: 'JP', j3: 'JP', j4: 'JP', j5: 'JP', j6: 'JP', j7: 'JP', j8: 'JP', j9: 'JP',
};

const scoreToType = (dimensionScores) => {
  const ei = dimensionScores.EI >= 0 ? 'E' : 'I';
  const sn = dimensionScores.SN >= 0 ? 'S' : 'N';
  const tf = dimensionScores.TF >= 0 ? 'T' : 'F';
  const jp = dimensionScores.JP >= 0 ? 'J' : 'P';
  return `${ei}${sn}${tf}${jp}`;
};

// @route   POST api/test/submit
// @desc    Submit test answers and return personality type
router.post('/submit', auth, async (req, res) => {
  try {
    const answers = req.body.answers || {};

    const dimensionScores = { EI: 0, SN: 0, TF: 0, JP: 0 };

    Object.entries(answers).forEach(([questionId, value]) => {
      const dimension = QUESTION_DIMENSIONS[questionId];
      if (!dimension) return;
      dimensionScores[dimension] += Number(value || 0);
    });

    const personalityType = scoreToType(dimensionScores);

    try {
      await User.findByIdAndUpdate(req.user.id, { personalityType });
    } catch (dbError) {
      console.error('Failed to save personality type to DB:', dbError);
    }

    res.json({
      success: true,
      personalityType,
      scores: dimensionScores,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('??? ?? ???????');
  }
});

module.exports = router;
