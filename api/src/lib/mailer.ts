import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config.js';
import { logger } from './logger.js';

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
};

/** Emails "sent" while NODE_ENV=test, so tests can read the codes. */
export const testOutbox: MailMessage[] = [];

let transporter: Transporter | null = null;

function smtpTransport(): Transporter {
  transporter ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
  });
  return transporter;
}

/** "Name <a@b.rw>" or "a@b.rw" -> the parts Brevo wants. */
function parseSender(from: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return match ? { ...(match[1] ? { name: match[1].replace(/^"|"$/g, '') } : {}), email: match[2]! } : { email: from.trim() };
}

/** Brevo's HTTPS API (port 443), for hosts that block SMTP. */
async function sendWithBrevo(apiKey: string, message: MailMessage): Promise<void> {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: parseSender(config.MAIL_FROM),
      to: [{ email: message.to }],
      subject: message.subject,
      htmlContent: message.html,
      textContent: message.text,
      ...(message.attachments?.length
        ? { attachment: message.attachments.map((file) => ({ name: file.filename, content: file.content.toString('base64') })) }
        : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Brevo answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
}

/**
 * Sends an email. With BREVO_API_KEY it goes through Brevo's HTTPS API. With SMTP_HOST set it goes through SMTP (nodemailer). Otherwise, in development the
 * message is written to MAIL_DEV_DIR as an .eml file (codes are never logged), and in tests it is kept
 * in memory. Production always has SMTP (enforced by config).
 */
export async function sendMail(message: MailMessage): Promise<void> {
  if (config.BREVO_API_KEY) {
    await sendWithBrevo(config.BREVO_API_KEY, message);
    logger.info('email sent'); // never log the subject: it can carry a code
    return;
  }
  if (config.SMTP_HOST) {
    await smtpTransport().sendMail({ from: config.MAIL_FROM, ...message });
    logger.info('email sent'); // never log the subject: it can carry a code
    return;
  }
  if (config.NODE_ENV === 'test') {
    testOutbox.push(message);
    return;
  }
  const dev = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  const info = await dev.sendMail({ from: config.MAIL_FROM, ...message });
  const dir = path.resolve(config.MAIL_DEV_DIR);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.eml`);
  await writeFile(file, info.message as Buffer);
  logger.warn({ file }, 'SMTP_HOST not set: email written to the dev mail folder');
}

/* ---------- Templates ---------- */

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

function codeEmail(params: { name: string; intro: string; code: string; minutes: number; outro: string }) {
  const { name, intro, code, minutes, outro } = params;
  const text = `Hello ${name},\n\n${intro}\n\n    ${code}\n\nThe code expires in ${minutes} minutes.\n${outro}\n\n${config.CIS_NAME}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f7fc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0">
<tr><td style="padding:28px 32px 8px;font-size:20px;font-weight:bold;color:#1f56e8">${escapeHtml(config.CIS_NAME)}</td></tr>
<tr><td style="padding:8px 32px;font-size:15px;line-height:1.5">Hello ${escapeHtml(name)},<br><br>${escapeHtml(intro)}</td></tr>
<tr><td align="center" style="padding:16px 32px"><div style="display:inline-block;letter-spacing:8px;font-size:32px;font-weight:bold;background:#eef3ff;color:#1f2a44;border-radius:12px;padding:14px 24px">${code}</div></td></tr>
<tr><td style="padding:8px 32px 28px;font-size:13px;line-height:1.5;color:#475569">The code expires in ${minutes} minutes.<br>${escapeHtml(outro)}</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

export function verificationEmail(to: string, name: string, code: string, minutes: number): MailMessage {
  return {
    to,
    subject: `${code} is your ${config.CIS_NAME} verification code`,
    ...codeEmail({
      name,
      code,
      minutes,
      intro: 'Use this code to verify your email address and finish signing in.',
      outro: 'If you did not create an account, you can ignore this email.',
    }),
  };
}

export function passwordResetEmail(to: string, name: string, code: string, minutes: number): MailMessage {
  return {
    to,
    subject: `Reset your ${config.CIS_NAME} password`,
    ...codeEmail({
      name,
      code,
      minutes,
      intro: 'We received a request to reset your password. Enter this code to choose a new one.',
      outro: 'If you did not ask to reset your password, ignore this email: your password stays the same.',
    }),
  };
}
