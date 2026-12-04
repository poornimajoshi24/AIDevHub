import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';

/** True when the server can actually deliver email. */
export const isEmailConfigured = () => Boolean(config.email.from && (config.email.brevoApiKey || config.email.smtpHost));

async function sendWithBrevo({ to, subject, text, html }) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': config.email.brevoApiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: config.email.from, name: config.email.fromName },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Brevo returned ${response.status}: ${detail.slice(0, 200)}`);
  }
}

async function sendWithSmtp({ to, subject, text, html }) {
  const transporter = nodemailer.createTransport({
    host: config.email.smtpHost,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transporter.sendMail({ from: `"${config.email.fromName}" <${config.email.from}>`, to, subject, text, html });
}

/**
 * Sends an email. Throws a 503 ApiError if delivery fails, so callers can tell the user.
 */
export async function sendEmail(message) {
  if (!isEmailConfigured()) {
    logger.info(`[email not configured] To: ${message.to} | ${message.subject}\n${message.text}`);
    return;
  }
  try {
    if (config.email.brevoApiKey) await sendWithBrevo(message);
    else await sendWithSmtp(message);
    logger.info(`Email sent to ${message.to}: ${message.subject}`);
  } catch (error) {
    logger.error(`Email to ${message.to} failed: ${error.message}`);
    throw new ApiError(503, 'We could not send the email right now. Please try again in a minute.');
  }
}

const PURPOSE_TEXT = {
  verify: { subject: 'Your AIDevHub verification code', action: 'verify your email address' },
  reset: { subject: 'Your AIDevHub password reset code', action: 'reset your password' },
};

/** Emails a 6-digit code for email verification or password reset. */
export function sendCodeEmail({ to, name, code, purpose }) {
  const { subject, action } = PURPOSE_TEXT[purpose];
  const text = `Hi ${name},\n\nYour code to ${action} is: ${code}\n\nIt expires in 10 minutes. If you did not ask for this, you can ignore this email.\n\nAIDevHub`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#18201B;line-height:1.5">
  <p>Hi ${escapeHtml(name)},</p>
  <p>Your code to ${action} is:</p>
  <p style="font-size:28px;font-weight:bold;letter-spacing:6px;margin:16px 0">${code}</p>
  <p>It expires in 10 minutes. If you did not ask for this, you can ignore this email.</p>
  <p style="color:#5B655E">AIDevHub</p></div>`;
  return sendEmail({ to, subject, text, html });
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
