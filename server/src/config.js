import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(here, '../..');

dotenv.config({ path: process.env.ENV_FILE || path.join(projectRoot, '.env') });

const isProduction = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

function intFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number`);
  }
  return Math.floor(value);
}

function listFromEnv(name) {
  return String(process.env[name] || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function boolFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

const jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32 || jwtSecret === 'replace-with-at-least-32-random-characters') {
  throw new Error(
    'JWT_SECRET is required and must be a random value of at least 32 characters. Generate one with: openssl rand -hex 32',
  );
}

const dbName = process.env.DB_NAME || 'cove';
if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
  throw new Error('DB_NAME may only contain letters, numbers and underscores.');
}

const smtpHost = process.env.SMTP_HOST || '';
const smtpUser = process.env.SMTP_USER || '';
const smtpPass = process.env.SMTP_PASS || '';
const smtpPort = intFromEnv('SMTP_PORT', 587);
const brevoApiKey = (process.env.BREVO_API_KEY || '').trim();

if (isProduction && !smtpHost && !brevoApiKey) {
  throw new Error(
    'BREVO_API_KEY or SMTP_HOST is required when NODE_ENV=production so verification codes can be emailed.',
  );
}

const stunUrls = listFromEnv('STUN_URLS');
const turnUrls = listFromEnv('TURN_URLS');
const iceServers = [];

if (stunUrls.length) {
  iceServers.push({ urls: stunUrls });
} else {
  iceServers.push({ urls: ['stun:stun.l.google.com:19302'] });
}

if (turnUrls.length) {
  const turn = { urls: turnUrls };
  if (process.env.TURN_USERNAME) turn.username = process.env.TURN_USERNAME;
  if (process.env.TURN_CREDENTIAL) turn.credential = process.env.TURN_CREDENTIAL;
  iceServers.push(turn);
}

const dbHost = process.env.DB_HOST || '127.0.0.1';
const dbSsl = boolFromEnv('DB_SSL', dbHost.endsWith('.tidbcloud.com'));

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProduction,
  isTest,
  port: intFromEnv('PORT', 4000),
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : false,
  allowedOrigins: listFromEnv('ALLOWED_ORIGINS'),
  clientDist: process.env.CLIENT_DIST || path.join(projectRoot, 'client', 'dist'),
  serveClient: boolFromEnv('SERVE_CLIENT', true),

  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  otpSecret: process.env.OTP_SECRET || jwtSecret,
  cookieName: 'cove_session',
  cookieSecure: boolFromEnv('COOKIE_SECURE', isProduction),

  db: {
    host: dbHost,
    port: intFromEnv('DB_PORT', 3306),
    user: process.env.DB_USER || 'cove',
    password: process.env.DB_PASSWORD || '',
    name: dbName,
    ssl: dbSsl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  },

  brevoApiKey: brevoApiKey || null,
  smtp: smtpHost
    ? {
        host: smtpHost,
        port: smtpPort,
        secure: boolFromEnv('SMTP_SECURE', smtpPort === 465),
        auth: smtpUser ? { user: smtpUser, pass: smtpPass } : undefined,
      }
    : null,
  mailFrom: process.env.MAIL_FROM || 'Cove Calls <no-reply@cove.local>',
  devOtp: !isProduction && !smtpHost && !brevoApiKey,

  otp: {
    expirySeconds: intFromEnv('OTP_EXPIRY_SECONDS', 600),
    resendSeconds: intFromEnv('OTP_RESEND_SECONDS', 60),
    maxAttempts: intFromEnv('OTP_MAX_ATTEMPTS', 5),
  },

  calls: {
    ringTimeoutSeconds: intFromEnv('CALL_RING_TIMEOUT_SECONDS', 35),
    disconnectGraceSeconds: intFromEnv('CALL_DISCONNECT_GRACE_SECONDS', 8),
    historyLimit: intFromEnv('CALL_HISTORY_LIMIT', 50),
  },

  iceServers,
};
