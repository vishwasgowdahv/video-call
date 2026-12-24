import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { AppError } from '../lib/errors.js';
import { serializeUser } from '../lib/serialize.js';
import { generateOtp, hashOtp, safeEqualHex, signSessionToken } from '../lib/tokens.js';
import { parseEmail, parseName, parseOtp } from '../lib/validation.js';
import { sendOtpEmail } from '../mail.js';
import { userFromSessionToken } from '../middleware/auth.js';

const router = Router();

function limiter(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.isTest ? limit * 100 : limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({
        error: 'Too many attempts from this network. Please wait a few minutes and try again.',
        code: 'RATE_LIMITED',
      }),
  });
}

const requestOtpLimiter = limiter(30);
const verifyOtpLimiter = limiter(60);

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  };
}

function setSessionCookie(res, user) {
  const token = signSessionToken(user);
  res.cookie(config.cookieName, token, { ...cookieOptions(), maxAge: SESSION_MAX_AGE_MS });
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

router.post('/request-otp', requestOtpLimiter, async (req, res, next) => {
  try {
    const email = parseEmail(req.body?.email);
    parseName(req.body?.name);

    const [latest] = await query(
      'SELECT created_at FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1',
      [email],
    );
    if (latest) {
      const elapsedSeconds = (Date.now() - new Date(latest.created_at).getTime()) / 1000;
      const retryAfterSeconds = Math.ceil(config.otp.resendSeconds - elapsedSeconds);
      if (retryAfterSeconds > 0) {
        return res.status(429).json({
          error: `Please wait ${plural(retryAfterSeconds, 'second')} before requesting a new code.`,
          code: 'OTP_COOLDOWN',
          retryAfterSeconds,
        });
      }
    }

    const code = generateOtp();
    const codeHash = hashOtp(email, code);

    const otpId = await withTransaction(async (connection) => {
      await connection.execute(
        'UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP(3) WHERE email = ? AND consumed_at IS NULL',
        [email],
      );
      const [result] = await connection.execute(
        `INSERT INTO otp_codes (email, code_hash, expires_at, created_at)
         VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND), UTC_TIMESTAMP(3))`,
        [email, codeHash, config.otp.expirySeconds],
      );
      return result.insertId;
    });

    let delivery;
    try {
      delivery = await sendOtpEmail({ to: email, code, expiresInSeconds: config.otp.expirySeconds });
    } catch (error) {
      console.error(`[cove][mail] Could not send OTP to ${email}: ${error.message}`);
      await query('DELETE FROM otp_codes WHERE id = ?', [otpId]);
      throw new AppError(
        "We couldn't send the verification email right now. Please try again shortly.",
        'MAIL_SEND_FAILED',
        502,
      );
    }

    const body = {
      ok: true,
      message: `We sent a 6-digit code to ${email}.`,
      expiresInSeconds: config.otp.expirySeconds,
      resendAfterSeconds: config.otp.resendSeconds,
    };

    if (delivery.dev) {
      body.devMode = true;
      body.devOtp = code;
      body.devNotice = 'Email is not configured, so this code is shown only in local development.';
    }

    res.json(body);
  } catch (error) {
    next(error);
  }
});

router.post('/verify-otp', verifyOtpLimiter, async (req, res, next) => {
  try {
    const email = parseEmail(req.body?.email);
    const code = parseOtp(req.body?.otp);
    const name = parseName(req.body?.name);

    const [otp] = await query(
      `SELECT id, code_hash, expires_at, attempts
       FROM otp_codes
       WHERE email = ? AND consumed_at IS NULL
       ORDER BY id DESC
       LIMIT 1`,
      [email],
    );

    if (!otp) {
      throw new AppError('That code has expired. Request a new one.', 'OTP_EXPIRED', 400);
    }

    if (new Date(otp.expires_at).getTime() <= Date.now()) {
      await query('UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP(3) WHERE id = ? AND consumed_at IS NULL', [
        otp.id,
      ]);
      throw new AppError('That code has expired. Request a new one.', 'OTP_EXPIRED', 400);
    }

    if (Number(otp.attempts) >= config.otp.maxAttempts) {
      await query('UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP(3) WHERE id = ? AND consumed_at IS NULL', [
        otp.id,
      ]);
      throw new AppError('Too many incorrect attempts. Request a new code.', 'OTP_LOCKED', 429);
    }

    if (!safeEqualHex(otp.code_hash, hashOtp(email, code))) {
      const attempts = Number(otp.attempts) + 1;
      const locked = attempts >= config.otp.maxAttempts;
      await query(
        locked
          ? 'UPDATE otp_codes SET attempts = ?, consumed_at = UTC_TIMESTAMP(3) WHERE id = ? AND consumed_at IS NULL'
          : 'UPDATE otp_codes SET attempts = ? WHERE id = ? AND consumed_at IS NULL',
        locked ? [attempts, otp.id] : [attempts, otp.id],
      );
      if (locked) {
        throw new AppError('Too many incorrect attempts. Request a new code.', 'OTP_LOCKED', 429);
      }
      const left = config.otp.maxAttempts - attempts;
      throw new AppError(
        `That code isn't correct. ${plural(left, 'attempt')} left.`,
        'OTP_INCORRECT',
        400,
      );
    }

    const userRow = await withTransaction(async (connection) => {
      const [consumed] = await connection.execute(
        'UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP(3) WHERE id = ? AND consumed_at IS NULL',
        [otp.id],
      );
      if (consumed.affectedRows !== 1) {
        throw new AppError('That code has already been used. Request a new one.', 'OTP_USED', 400);
      }

      const [existing] = await connection.execute('SELECT id FROM users WHERE email = ? FOR UPDATE', [email]);
      let userId;
      if (existing.length) {
        userId = existing[0].id;
        await connection.execute(
          `UPDATE users
           SET name = COALESCE(?, name),
               email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP(3)),
               last_seen_at = UTC_TIMESTAMP(3),
               updated_at = UTC_TIMESTAMP(3)
           WHERE id = ?`,
          [name, userId],
        );
      } else {
        const [inserted] = await connection.execute(
          `INSERT INTO users (email, name, email_verified_at, last_seen_at, created_at, updated_at)
           VALUES (?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
          [email, name],
        );
        userId = inserted.insertId;
      }

      const [rows] = await connection.execute(
        'SELECT id, email, name, email_verified_at, created_at FROM users WHERE id = ?',
        [userId],
      );
      return rows[0];
    });

    const user = serializeUser(userRow);
    setSessionCookie(res, user);
    res.json({ ok: true, user });
  } catch (error) {
    next(error);
  }
});

router.get('/me', async (req, res, next) => {
  try {
    const token = req.cookies?.[config.cookieName];
    if (!token) return res.json({ user: null });
    let user = null;
    try {
      user = await userFromSessionToken(token);
    } catch (error) {
      if (!['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(error?.name)) throw error;
    }
    res.json({ user });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie(config.cookieName, cookieOptions());
  res.json({ ok: true });
});

export default router;
