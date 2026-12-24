import nodemailer from 'nodemailer';
import { config } from './config.js';

let transporter = null;

if (!config.brevoApiKey && config.smtp) {
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.auth,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

export function isDevOtpMode() {
  return !config.brevoApiKey && transporter === null;
}

export function parseSender(mailFrom) {
  let raw = String(mailFrom || '').trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }
  const match = raw.match(/^(?:"?([^"]*?)"?\s*)?<([^<>@\s]+@[^<>@\s]+)>$/);
  if (match) {
    const name = match[1].trim();
    const email = match[2].trim();
    return name ? { name, email } : { email };
  }
  return { email: raw };
}

export async function verifyMailer() {
  if (config.brevoApiKey) {
    const response = await fetch('https://api.brevo.com/v3/account', {
      headers: {
        accept: 'application/json',
        'api-key': config.brevoApiKey,
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Brevo API ${response.status}${detail ? `: ${detail}` : ''}`);
    }
    return true;
  }
  if (!transporter) return false;
  await transporter.verify();
  return true;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function sendOtpEmail({ to, code, expiresInSeconds }) {
  const minutes = Math.max(1, Math.ceil(expiresInSeconds / 60));

  if (isDevOtpMode()) {
    console.log(`[cove][dev-otp] ${to} -> ${code} (valid for ${minutes} min)`);
    return { delivered: false, dev: true };
  }

  const subject = `${code} is your Cove verification code`;
  const safeCode = escapeHtml(code);
  const text = [
    'Your Cove verification code',
    '',
    `Enter this code to verify ${to}: ${code}`,
    '',
    `The code expires in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    "If you didn't request this code, you can safely ignore this email.",
    '',
    '— Cove',
  ].join('\n');

  const html = `
    <!doctype html>
    <html lang="en">
      <body style="margin:0;padding:32px 16px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7;">
          <tr>
            <td style="padding:28px 32px 8px 32px;">
              <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;">Cove</div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px 0 32px;">
              <h1 style="margin:0 0 8px 0;font-size:24px;line-height:1.25;letter-spacing:-0.02em;">Verify your email</h1>
              <p style="margin:0;font-size:15px;line-height:1.6;color:#52525b;">Enter this code in Cove to finish signing in as <strong style="color:#18181b;">${escapeHtml(to)}</strong>.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px;">
              <div style="border-radius:12px;background:#eef2ff;padding:18px 12px;text-align:center;font-size:34px;font-weight:700;letter-spacing:10px;color:#3730a3;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${safeCode}</div>
              <p style="margin:16px 0 0 0;font-size:13px;line-height:1.5;color:#71717a;">This code expires in ${minutes} minute${minutes === 1 ? '' : 's'}. If you didn't request it, you can ignore this email.</p>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  if (config.brevoApiKey) {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': config.brevoApiKey,
      },
      body: JSON.stringify({
        sender: parseSender(config.mailFrom),
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Brevo API ${response.status}${detail ? `: ${detail}` : ''}`);
    }

    return { delivered: true, dev: false };
  }

  await transporter.sendMail({
    from: config.mailFrom,
    to,
    subject,
    text,
    html,
  });

  return { delivered: true, dev: false };
}
