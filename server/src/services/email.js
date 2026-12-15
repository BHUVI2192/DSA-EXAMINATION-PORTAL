const nodemailer = require('nodemailer');
const env = require('../config/env');

let transporter = null;
const isConfigured = () => Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465, // 465 = implicit TLS, 587 = STARTTLS
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
  }
  return transporter;
}

/** Returns true if the mail was handed to the SMTP server, false otherwise (never throws). */
async function sendPasswordResetEmail(to, name, link) {
  if (!isConfigured()) {
    console.warn('SMTP is not configured - password reset email was NOT sent');
    return false;
  }
  try {
    await getTransporter().sendMail({
      from: env.SMTP_FROM,
      to,
      subject: 'Reset your DSA Examination Platform password',
      text: `Hello ${name},\n\nUse the link below to set a new password. It expires in ${env.RESET_TOKEN_TTL_MIN} minutes and can be used once.\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
      html: `<p>Hello ${escapeHtml(name)},</p><p>Use the link below to set a new password. It expires in ${env.RESET_TOKEN_TTL_MIN} minutes and can be used only once.</p><p><a href="${link}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
    });
    return true;
  } catch (err) {
    console.error('Failed to send reset email:', err.message);
    return false;
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = { sendPasswordResetEmail, isConfigured };
