import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-0123456789abcdefghijklmnopqrstuvwxyz';
process.env.NODE_ENV = 'test';

const { AppError, errorPayload } = await import('../src/lib/errors.js');
const { normalizeEmail, parseEmail, parseName, parseOtp, parsePositiveInt } = await import(
  '../src/lib/validation.js'
);
const { generateOtp, hashOtp, safeEqualHex } = await import('../src/lib/tokens.js');
const { serializeUser, serializeCall, serializeContact, iso } = await import('../src/lib/serialize.js');
const { parseSender } = await import('../src/mail.js');

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  Alice@Example.COM '), 'alice@example.com');
  assert.equal(normalizeEmail(null), '');
});

test('parseEmail accepts normal addresses and rejects malformed ones', () => {
  assert.equal(parseEmail('  Maya@Example.com '), 'maya@example.com');
  assert.throws(() => parseEmail('not-an-email'), (error) => error instanceof AppError && error.code === 'INVALID_EMAIL');
  assert.throws(() => parseEmail('a@b'), (error) => error.code === 'INVALID_EMAIL');
  assert.throws(() => parseEmail(''), (error) => error.code === 'INVALID_EMAIL');
});

test('parseName collapses whitespace, strips control characters and enforces the limit', () => {
  assert.equal(parseName('  Maya   Kapoor  '), 'Maya Kapoor');
  assert.equal(parseName('Maya\u0000Kapoor'), 'Maya Kapoor');
  assert.equal(parseName('   '), null);
  assert.equal(parseName(undefined), null);
  assert.throws(() => parseName('a'.repeat(81)), (error) => error.code === 'INVALID_NAME');
  assert.equal(parseName('a'.repeat(80)).length, 80);
});

test('parseOtp only accepts six digits', () => {
  assert.equal(parseOtp(' 123456 '), '123456');
  assert.throws(() => parseOtp('12345'), (error) => error.code === 'INVALID_OTP');
  assert.throws(() => parseOtp('12345a'), (error) => error.code === 'INVALID_OTP');
  assert.throws(() => parseOtp('1234567'), (error) => error.code === 'INVALID_OTP');
});

test('parsePositiveInt bounds the history limit', () => {
  assert.equal(parsePositiveInt(undefined, 50, 100), 50);
  assert.equal(parsePositiveInt('25', 50, 100), 25);
  assert.equal(parsePositiveInt('999', 50, 100), 100);
  assert.equal(parsePositiveInt('0', 50, 100), 50);
  assert.equal(parsePositiveInt('-3', 50, 100), 50);
  assert.equal(parsePositiveInt('abc', 50, 100), 50);
});

test('generateOtp always returns six digits', () => {
  for (let index = 0; index < 200; index += 1) {
    assert.match(generateOtp(), /^\d{6}$/);
  }
});

test('hashOtp is deterministic, keyed and 64 hex characters', () => {
  const first = hashOtp('alice@example.com', '123456');
  const second = hashOtp('alice@example.com', '123456');
  const otherCode = hashOtp('alice@example.com', '654321');
  const otherEmail = hashOtp('bob@example.com', '123456');
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.notEqual(first, otherCode);
  assert.notEqual(first, otherEmail);
  assert.equal(safeEqualHex(first, second), true);
  assert.equal(safeEqualHex(first, otherCode), false);
  assert.equal(safeEqualHex('not-hex', first), false);
});

test('serializers turn database rows into JSON-safe values', () => {
  const user = serializeUser({
    id: 42n,
    email: 'alice@example.com',
    name: null,
    email_verified_at: new Date('2026-01-02T03:04:05.000Z'),
    created_at: new Date('2026-01-02T03:04:05.000Z'),
  });
  assert.deepEqual(user, {
    id: '42',
    email: 'alice@example.com',
    name: null,
    emailVerifiedAt: '2026-01-02T03:04:05.000Z',
    createdAt: '2026-01-02T03:04:05.000Z',
  });

  const call = serializeCall({
    id: 'call-1',
    caller_id: '1',
    callee_id: '2',
    caller_email: 'alice@example.com',
    callee_email: 'bob@example.com',
    status: 'ended',
    started_at: new Date('2026-01-02T03:04:05.000Z'),
    answered_at: new Date('2026-01-02T03:04:07.000Z'),
    ended_at: new Date('2026-01-02T03:05:07.000Z'),
    duration_seconds: 60,
    end_reason: 'hangup',
  });
  assert.equal(call.callerId, '1');
  assert.equal(call.durationSeconds, 60);
  assert.equal(call.startedAt, '2026-01-02T03:04:05.000Z');
  assert.equal(call.endedAt, '2026-01-02T03:05:07.000Z');

  const contact = serializeContact({
    id: 7,
    user_id: 2,
    email: 'bob@example.com',
    name: 'Bob',
    created_at: new Date('2026-01-02T03:04:05.000Z'),
  });
  assert.equal(contact.userId, '2');
  assert.equal(contact.id, '7');
  assert.equal(serializeContact({ id: 8, email: 'x@example.com' }).userId, null);
  assert.equal(iso(null), null);
  assert.equal(iso('not-a-date'), null);
});

test('errorPayload hides internal error details', () => {
  const known = errorPayload(new AppError('Nope', 'NOPE', 409));
  assert.deepEqual(known, { status: 409, body: { error: 'Nope', code: 'NOPE' } });
  const unknown = errorPayload(new Error('database password leaked'));
  assert.equal(unknown.status, 500);
  assert.equal(unknown.body.code, 'INTERNAL_ERROR');
  assert.ok(!unknown.body.error.includes('password'));
});

test('parseSender extracts optional name and email from MAIL_FROM', () => {
  assert.deepEqual(parseSender('Cove Calls <no-reply@cove.local>'), {
    name: 'Cove Calls',
    email: 'no-reply@cove.local',
  });
  assert.deepEqual(parseSender('"Cove <no-reply@cove.local>"'), {
    name: 'Cove',
    email: 'no-reply@cove.local',
  });
  assert.deepEqual(parseSender('"Cove" <no-reply@cove.local>'), {
    name: 'Cove',
    email: 'no-reply@cove.local',
  });
  assert.deepEqual(parseSender('user@example.com'), { email: 'user@example.com' });
});
