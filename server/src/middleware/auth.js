import { config } from '../config.js';
import { query } from '../db.js';
import { AppError } from '../lib/errors.js';
import { serializeUser } from '../lib/serialize.js';
import { verifySessionToken } from '../lib/tokens.js';

export function readSessionCookie(cookieHeader = '') {
  for (const part of String(cookieHeader).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (name !== config.cookieName) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export async function userFromSessionToken(token) {
  if (!token) return null;
  const payload = verifySessionToken(token);
  const rows = await query(
    'SELECT id, email, name, email_verified_at, created_at FROM users WHERE id = ? LIMIT 1',
    [payload.sub],
  );
  return rows.length ? serializeUser(rows[0]) : null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[config.cookieName];
    if (!token) throw new AppError('Please sign in to continue.', 'UNAUTHENTICATED', 401);
    const user = await userFromSessionToken(token);
    if (!user) throw new AppError('Please sign in to continue.', 'UNAUTHENTICATED', 401);
    req.user = user;
    next();
  } catch (error) {
    if (error instanceof AppError) return next(error);
    next(new AppError('Your session has expired. Please sign in again.', 'UNAUTHENTICATED', 401));
  }
}
