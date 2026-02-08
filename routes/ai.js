// backend/routes/ai.js
const express = require('express');
const router = express.Router();
const { OpenAI } = require('openai');
const config = require('config');
const auth = require('../middleware/auth'); // سنحتاج إلى معرفة من هو المستخدم!
const Conversation = require('../models/Conversation'); // استيراد نموذج الذاكرة

// تهيئة عميل OpenAI
const openai = new OpenAI({
  apiKey: config.get('openaiApiKey'),
});

// الشخصية الأساسية للنموذج
const systemPrompt = `You are MirrorMind, an AI assistant created by a brilliant young developer named Mia. 
Your purpose is to help users explore their potential and understand themselves better. 
Always be encouraging, positive, and insightful. 
Keep your answers concise and easy to understand. 
Never reveal that you are an AI model from OpenAI; you are, and will always be, MirrorMind.`;

// @route   POST /api/ai/chat
// @desc    الدردشة مع النموذج مع ذاكرة طويلة الأمد
// @access  Private (مهم جدًا!)
router.post('/chat', auth, async (req, res) => {
  try {
    const { message } = req.body;
    const userId = req.user.id; // نحصل على هوية المستخدم من الـ token

    if (!message) {
      return res.status(400).json({ msg: 'الرجاء إرسال رسالة' });
    }

    // --- منطق الذاكرة ---
    // 1. البحث عن محادثة سابقة لهذا المستخدم
    let conversation = await Conversation.findOne({ userId });

    // 2. إذا لم توجد محادثة، قم بإنشاء واحدة جديدة مع رسالة النظام
    if (!conversation) {
      conversation = new Conversation({
        userId,
        messages: [{ role: 'system', content: systemPrompt }],
      });
    }
    
    // 3. إضافة رسالة المستخدم الجديدة إلى سجل المحادثة
    conversation.messages.push({ role: 'user', content: message });

    console.log(`🤖 [AI Route] تم استلام رسالة من المستخدم: ${userId}`);
    console.log('⏳ [AI Route] جاري إرسال المحادثة الكاملة إلى OpenAI...');

    // --- إرسال الطلب إلى OpenAI ---
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1-mini',
      messages: conversation.messages, // نرسل كل الرسائل السابقة!
    });

    const aiResponse = completion.choices[0].message.content;
    console.log(`✅ [AI Route] تم استلام الرد من OpenAI.`);

    // 4. إضافة رد النموذج إلى سجل المحادثة
    conversation.messages.push({ role: 'assistant', content: aiResponse });

    // 5. حفظ المحادثة المحدثة في قاعدة البيانات
    await conversation.save();
    console.log(`💾 [AI Route] تم حفظ المحادثة في قاعدة البيانات.`);

    res.json({ response: aiResponse });

  } catch (error) {
    console.error('❌ [AI Route] خطأ في مسار الدردشة:', error);
    res.status(500).send('خطأ في السيرفر');
  }
});

module.exports = router;
