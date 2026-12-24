import { z } from 'zod';
import { AppError } from './errors.js';

export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

const emailSchema = z.string().email().max(320);

export function parseEmail(value, { field = 'email' } = {}) {
  const email = normalizeEmail(value);
  const result = emailSchema.safeParse(email);
  if (!result.success) {
    throw new AppError(
      field === 'email' ? 'Enter a valid email address.' : `Enter a valid ${field} address.`,
      'INVALID_EMAIL',
      400,
    );
  }
  return email;
}

export function parseName(value) {
  if (value === undefined || value === null) return null;
  const name = String(value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return null;
  if (name.length > 80) {
    throw new AppError('Name must be 80 characters or fewer.', 'INVALID_NAME', 400);
  }
  return name;
}

export function parseOtp(value) {
  const code = String(value ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new AppError('Enter the 6-digit code from your email.', 'INVALID_OTP', 400);
  }
  return code;
}

export function parsePositiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 1) return fallback;
  return Math.min(Math.floor(number), max);
}
