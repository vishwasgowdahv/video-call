export function iso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function serializeUser(row) {
  return {
    id: String(row.id),
    email: row.email,
    name: row.name || null,
    emailVerifiedAt: iso(row.email_verified_at),
    createdAt: iso(row.created_at),
  };
}

export function serializeCall(row) {
  return {
    id: row.id,
    callerId: String(row.caller_id),
    calleeId: String(row.callee_id),
    callerEmail: row.caller_email,
    calleeEmail: row.callee_email,
    status: row.status,
    startedAt: iso(row.started_at),
    answeredAt: iso(row.answered_at),
    endedAt: iso(row.ended_at),
    durationSeconds: Number(row.duration_seconds) || 0,
    endReason: row.end_reason || null,
  };
}

export function serializeContact(row) {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    email: row.email,
    name: row.name || null,
    createdAt: iso(row.created_at),
  };
}
