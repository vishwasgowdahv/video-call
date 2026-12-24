import { randomUUID } from 'node:crypto';
import { pool, query, withTransaction } from '../db.js';
import { AppError } from '../lib/errors.js';
import { iso } from '../lib/serialize.js';

export async function findVerifiedUserByEmail(email) {
  const rows = await query(
    `SELECT id, email, name, email_verified_at
     FROM users
     WHERE email = ? AND email_verified_at IS NOT NULL
     LIMIT 1`,
    [email],
  );
  return rows[0] || null;
}

export async function getCallById(callId) {
  const rows = await query('SELECT * FROM calls WHERE id = ? LIMIT 1', [callId]);
  return rows[0] || null;
}

export async function getActiveCallForUser(userId) {
  const rows = await query(
    `SELECT * FROM calls
     WHERE status IN ('ringing', 'accepted') AND (caller_id = ? OR callee_id = ?)
     ORDER BY started_at DESC LIMIT 1`,
    [userId, userId],
  );
  return rows[0] || null;
}

/**
 * Create a ringing call after locking both user rows. The locks serialise
 * concurrent dial attempts so two people cannot both ring the same user.
 */
export async function createCall({ caller, callee }) {
  const callId = randomUUID();

  await withTransaction(async (connection) => {
    const ids = [String(caller.id), String(callee.id)].sort((a, b) => Number(a) - Number(b));

    const [locked] = await connection.execute(
      'SELECT id, email, name FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE',
      ids,
    );
    if (locked.length !== 2) {
      throw new AppError('One of these accounts no longer exists.', 'USER_NOT_FOUND', 404);
    }

    const [active] = await connection.execute(
      `SELECT id, caller_id, callee_id
       FROM calls
       WHERE status IN ('ringing', 'accepted')
         AND (caller_id IN (?, ?) OR callee_id IN (?, ?))
       LIMIT 1`,
      [caller.id, callee.id, caller.id, callee.id],
    );

    if (active.length) {
      const busyCall = active[0];
      const callerIsBusy =
        String(busyCall.caller_id) === String(caller.id) || String(busyCall.callee_id) === String(caller.id);
      throw new AppError(
        callerIsBusy ? 'You are already on another call.' : 'That person is on another call right now.',
        callerIsBusy ? 'ALREADY_IN_CALL' : 'CALLEE_BUSY',
        409,
      );
    }

    const byId = new Map(locked.map((row) => [String(row.id), row]));
    const callerRow = byId.get(String(caller.id));
    const calleeRow = byId.get(String(callee.id));

    await connection.execute(
      `INSERT INTO calls (id, caller_id, callee_id, caller_email, callee_email, status, started_at)
       VALUES (?, ?, ?, ?, ?, 'ringing', UTC_TIMESTAMP(3))`,
      [callId, callerRow.id, calleeRow.id, callerRow.email, calleeRow.email],
    );

    const pairs = [
      [callerRow.id, calleeRow.email, calleeRow.name || null],
      [calleeRow.id, callerRow.email, callerRow.name || null],
    ];
    for (const [ownerId, email, name] of pairs) {
      await connection.execute(
        `INSERT INTO contacts (owner_id, email, name, created_at)
         VALUES (?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE name = COALESCE(VALUES(name), name)`,
        [ownerId, email, name],
      );
    }
  });

  return getCallById(callId);
}

export async function acceptCall(callId, calleeId) {
  const [result] = await pool.execute(
    `UPDATE calls
     SET status = 'accepted', answered_at = UTC_TIMESTAMP(3)
     WHERE id = ? AND callee_id = ? AND status = 'ringing'`,
    [callId, calleeId],
  );

  if (result.affectedRows !== 1) {
    const call = await getCallById(callId);
    if (!call) throw new AppError('This call no longer exists.', 'CALL_NOT_FOUND', 404);
    if (String(call.callee_id) !== String(calleeId)) {
      throw new AppError('You cannot answer this call.', 'FORBIDDEN', 403);
    }
    if (call.status === 'accepted' || call.status === 'ended') {
      throw new AppError('This call has already been answered.', 'CALL_ALREADY_ANSWERED', 409);
    }
    throw new AppError('This call is no longer ringing.', 'CALL_NOT_RINGING', 409);
  }

  return getCallById(callId);
}

/**
 * End a call on behalf of one participant. A caller hanging up while the phone
 * is ringing cancels the call; a callee hanging up declines it; either party
 * hanging up after answer ends it. If the row changed between read and write
 * (for example the callee answered at the same instant), the loop re-reads once.
 */
export async function endCallByUser(callId, userId, reason = 'hangup') {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const call = await getCallById(callId);
    if (!call) throw new AppError('This call no longer exists.', 'CALL_NOT_FOUND', 404);

    const isCaller = String(call.caller_id) === String(userId);
    const isCallee = String(call.callee_id) === String(userId);
    if (!isCaller && !isCallee) {
      throw new AppError('You are not part of this call.', 'FORBIDDEN', 403);
    }

    if (call.status === 'ringing') {
      const target = isCaller ? 'cancelled' : 'rejected';
      const [result] = await pool.execute(
        `UPDATE calls
         SET status = ?, ended_at = UTC_TIMESTAMP(3), end_reason = ?
         WHERE id = ? AND status = 'ringing'`,
        [target, reason, callId],
      );
      if (result.affectedRows === 1) {
        return {
          call: await getCallById(callId),
          changed: true,
          event: target === 'cancelled' ? 'call:cancelled' : 'call:rejected',
          actorId: String(userId),
        };
      }
      continue;
    }

    if (call.status === 'accepted') {
      const [result] = await pool.execute(
        `UPDATE calls
         SET status = 'ended',
             ended_at = UTC_TIMESTAMP(3),
             duration_seconds = TIMESTAMPDIFF(SECOND, answered_at, UTC_TIMESTAMP(3)),
             end_reason = ?
         WHERE id = ? AND status = 'accepted'`,
        [reason, callId],
      );
      if (result.affectedRows === 1) {
        return {
          call: await getCallById(callId),
          changed: true,
          event: 'call:ended',
          actorId: String(userId),
        };
      }
      continue;
    }

    return { call, changed: false, event: null };
  }

  return { call: await getCallById(callId), changed: false, event: null };
}

export async function timeoutCall(callId) {
  const [result] = await pool.execute(
    `UPDATE calls
     SET status = 'missed', ended_at = UTC_TIMESTAMP(3), end_reason = 'timeout'
     WHERE id = ? AND status = 'ringing'`,
    [callId],
  );
  if (result.affectedRows !== 1) return null;
  return getCallById(callId);
}

/** Calls cannot survive a server restart because signalling state is in memory. */
export async function markStaleCallsOnStartup() {
  const [result] = await pool.execute(
    `UPDATE calls
     SET status = 'failed',
         ended_at = UTC_TIMESTAMP(3),
         duration_seconds = CASE
           WHEN answered_at IS NULL THEN 0
           ELSE TIMESTAMPDIFF(SECOND, answered_at, UTC_TIMESTAMP(3))
         END,
         end_reason = 'server_restart'
     WHERE status IN ('ringing', 'accepted')`,
  );
  return result.affectedRows;
}

export async function listCallsForUser(userId, limit) {
  const parsedLimit = Number(limit);
  const safeLimit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(100, Math.trunc(parsedLimit)) : 50;
  const rows = await query(
    `SELECT c.id,
            c.status,
            c.started_at,
            c.answered_at,
            c.ended_at,
            c.end_reason,
            CASE WHEN c.caller_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction,
            CASE
              WHEN c.status = 'accepted'
                THEN TIMESTAMPDIFF(SECOND, c.answered_at, COALESCE(c.ended_at, UTC_TIMESTAMP(3)))
              ELSE c.duration_seconds
            END AS duration_seconds,
            u.id AS other_id,
            u.email AS other_email,
            u.name AS other_name
     FROM calls c
     JOIN users u ON u.id = IF(c.caller_id = ?, c.callee_id, c.caller_id)
     WHERE c.caller_id = ? OR c.callee_id = ?
     ORDER BY c.started_at DESC, c.id DESC
     LIMIT ${safeLimit}`,
    [userId, userId, userId, userId],
  );

  return rows.map((row) => ({
    id: row.id,
    direction: row.direction,
    status: row.status,
    startedAt: iso(row.started_at),
    answeredAt: iso(row.answered_at),
    endedAt: iso(row.ended_at),
    durationSeconds: Number(row.duration_seconds) || 0,
    endReason: row.end_reason || null,
    other: {
      id: String(row.other_id),
      email: row.other_email,
      name: row.other_name || null,
    },
  }));
}
