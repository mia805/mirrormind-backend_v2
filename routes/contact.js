const express = require('express');
const nodemailer = require('nodemailer');

const router = express.Router();

const buildTransporter = () => {
  const service = process.env.MAIL_SERVICE;
  const host = process.env.MAIL_HOST;
  const port = Number(process.env.MAIL_PORT || 587);
  const secure = process.env.MAIL_SECURE === 'true' || port === 465;
  const user = process.env.MAIL_USER;
  const pass = process.env.MAIL_PASS;

  if (!user || !pass) return null;

  if (service) {
    return nodemailer.createTransport({
      service,
      auth: { user, pass },
    });
  }

  if (!host) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
};

router.post('/', async (req, res) => {
  const name = (req.body?.name || '').trim();
  const email = (req.body?.email || '').trim();
  const message = (req.body?.message || '').trim();

  if (!name || !email || !message) {
    return res.status(400).json({ msg: 'Missing required fields' });
  }

  const transporter = buildTransporter();
  const toEmail = process.env.MAIL_TO || process.env.CONTACT_EMAIL || process.env.MAIL_USER;
  const fromEmail = process.env.MAIL_FROM || process.env.MAIL_USER;

  if (!transporter || !toEmail || !fromEmail) {
    return res.status(501).json({ msg: 'Email service not configured' });
  }

  try {
    const subject = `MirrorMind Contact: ${name}`;
    const text = `Name: ${name}\nEmail: ${email}\n\n${message}`;
    const html = `
      <div style="font-family:Arial,sans-serif;line-height:1.6;">
        <h2 style="margin:0 0 12px;">MirrorMind Contact</h2>
        <p><strong>Name:</strong> ${name}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Message:</strong></p>
        <p style="white-space:pre-wrap;">${message}</p>
      </div>
    `;

    await transporter.sendMail({
      from: fromEmail,
      to: toEmail,
      replyTo: email,
      subject,
      text,
      html,
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error('[contact] send error', err);
    return res.status(500).json({ msg: 'Failed to send message' });
  }
});

module.exports = router;
