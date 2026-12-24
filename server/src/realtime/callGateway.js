import { Server } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { config } from '../config.js';
import { query } from '../db.js';
import { AppError } from '../lib/errors.js';
import { iso } from '../lib/serialize.js';
import { verifySessionToken } from '../lib/tokens.js';
import { parseEmail } from '../lib/validation.js';
import { userFromSessionToken } from '../middleware/auth.js';
import {
  acceptCall,
  createCall,
  endCallByUser,
  findVerifiedUserByEmail,
  getCallById,
  timeoutCall,
} from '../services/calls.js';

const userRoom = (userId) => `user:${userId}`;
const callRoom = (callId) => `call:${callId}`;
const timerKey = (callId, userId) => `${callId}:${userId}`;

function originAllowed(origin, host) {
  if (!origin) return true;
  if (config.allowedOrigins.includes(origin)) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function attachCallGateway(httpServer) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    serveClient: false,
    ...(config.allowedOrigins.length
      ? { cors: { origin: config.allowedOrigins, credentials: true } }
      : {}),
    allowRequest: (req, callback) => {
      const allowed = originAllowed(req.headers.origin, req.headers.host);
      callback(allowed ? null : 'Origin not allowed', allowed);
    },
  });

  /** @type {Map<string, Set<string>>} userId -> socket ids (for presence) */
  const userSockets = new Map();
  /** @type {Map<string, NodeJS.Timeout>} callId -> ring timeout */
  const ringTimers = new Map();
  /** @type {Map<string, NodeJS.Timeout>} `${callId}:${userId}` -> disconnect grace timeout */
  const disconnectTimers = new Map();

  function clearRingTimer(callId) {
    const timer = ringTimers.get(callId);
    if (timer) {
      clearTimeout(timer);
      ringTimers.delete(callId);
    }
  }

  function clearDisconnectTimer(callId, userId) {
    const key = timerKey(callId, userId);
    const timer = disconnectTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      disconnectTimers.delete(key);
    }
  }

  function clearCallTimers(callId) {
    clearRingTimer(callId);
    const prefix = `${callId}:`;
    for (const [key, timer] of disconnectTimers) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        disconnectTimers.delete(key);
      }
    }
  }

  function emitToUsers(call, event, payload = {}) {
    io.to(userRoom(call.caller_id))
      .to(userRoom(call.callee_id))
      .emit(event, { callId: call.id, ...payload });
  }

  /** Remove every socket from a finished call room and stop it sending signalling. */
  function releaseCallRoom(callId) {
    const room = callRoom(callId);
    const ids = io.sockets.adapter.rooms.get(room);
    if (!ids) return;
    for (const socketId of [...ids]) {
      const member = io.sockets.sockets.get(socketId);
      if (!member) continue;
      if (member.data.activeCallId === callId) member.data.activeCallId = null;
      member.leave(room);
    }
  }

  function finishAndNotify(call, event, extra = {}) {
    emitToUsers(call, event, extra);
    releaseCallRoom(call.id);
    clearCallTimers(call.id);
  }

  function broadcastOutcome(result) {
    const { call, changed, event } = result;
    if (!changed || !event || !call) return;

    if (event === 'call:ended') {
      finishAndNotify(call, 'call:ended', {
        durationSeconds: Number(call.duration_seconds) || 0,
        reason: call.end_reason || 'hangup',
      });
    } else {
      finishAndNotify(call, event, { reason: call.end_reason || event });
    }
  }

  function scheduleDisconnectEnd(callId, userId) {
    clearDisconnectTimer(callId, userId);
    const key = timerKey(callId, userId);
    const timer = setTimeout(async () => {
      disconnectTimers.delete(key);
      try {
        const result = await endCallByUser(callId, userId, 'disconnected');
        broadcastOutcome(result);
      } catch (error) {
        if (!(error instanceof AppError && error.code === 'CALL_NOT_FOUND')) {
          console.error(`[cove][call ${callId}] disconnect cleanup failed:`, error.message);
        }
      }
    }, config.calls.disconnectGraceSeconds * 1000);
    timer.unref?.();
    disconnectTimers.set(key, timer);
  }

  async function socketUserFromHandshake(socket) {
    const cookies = parseCookie(socket.handshake.headers.cookie || '');
    const token = cookies[config.cookieName];
    if (!token) return null;
    return userFromSessionToken(token);
  }

  io.use(async (socket, next) => {
    try {
      const user = await socketUserFromHandshake(socket);
      if (!user) return next(new Error('unauthorized'));
      socket.data.user = user;
      socket.data.activeCallId = null;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const userId = String(user.id);

    socket.join(userRoom(userId));

    let sockets = userSockets.get(userId);
    const wasOffline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set();
      userSockets.set(userId, sockets);
    }
    sockets.add(socket.id);

    socket.emit('presence:snapshot', { online: [...userSockets.keys()] });
    if (wasOffline) socket.broadcast.emit('presence:update', { userId, online: true });

    query('UPDATE users SET last_seen_at = UTC_TIMESTAMP(3) WHERE id = ?', [userId]).catch(() => {});

    /**
     * Wrap a socket handler so every acknowledgement has the same shape:
     * { ok: true, ... } or { ok: false, code, error }.
     */
    function handle(event, handler) {
      socket.on(event, async (payload, ack) => {
        const respond = typeof ack === 'function' ? ack : () => {};
        try {
          const result = await handler(payload && typeof payload === 'object' ? payload : {});
          respond(result ?? { ok: true });
        } catch (error) {
          if (error instanceof AppError) {
            respond({ ok: false, code: error.code, error: error.message });
            return;
          }
          console.error(`[cove][socket:${event}]`, error);
          respond({ ok: false, code: 'INTERNAL_ERROR', error: 'Something went wrong. Please try again.' });
        }
      });
    }

    function assertInCall(callId) {
      if (!callId || socket.data.activeCallId !== callId || !socket.rooms.has(callRoom(callId))) {
        throw new AppError('You are not connected to this call.', 'NOT_IN_CALL', 409);
      }
    }

    handle('call:initiate', async ({ email }) => {
      const calleeEmail = parseEmail(email);
      if (calleeEmail === user.email) {
        throw new AppError('You cannot call yourself.', 'SELF_CALL', 400);
      }

      const callee = await findVerifiedUserByEmail(calleeEmail);
      if (!callee) {
        throw new AppError(
          'No Cove account uses that email yet. Ask them to sign up first.',
          'USER_NOT_FOUND',
          404,
        );
      }

      const call = await createCall({ caller: user, callee });
      const room = callRoom(call.id);
      socket.join(room);
      socket.data.activeCallId = call.id;
      clearDisconnectTimer(call.id, userId);

      const timer = setTimeout(async () => {
        ringTimers.delete(call.id);
        try {
          const missed = await timeoutCall(call.id);
          if (missed) finishAndNotify(missed, 'call:timeout', { reason: 'timeout' });
        } catch (error) {
          console.error(`[cove][call ${call.id}] timeout failed:`, error.message);
        }
      }, config.calls.ringTimeoutSeconds * 1000);
      timer.unref?.();
      ringTimers.set(call.id, timer);

      io.to(userRoom(callee.id)).emit('call:incoming', {
        callId: call.id,
        from: { id: userId, email: user.email, name: user.name || null },
        createdAt: iso(call.started_at),
      });

      return {
        ok: true,
        call: {
          id: call.id,
          status: call.status,
          peer: { id: String(callee.id), email: callee.email, name: callee.name || null },
        },
      };
    });

    handle('call:accept', async ({ callId }) => {
      if (!callId) throw new AppError('Missing call id.', 'BAD_REQUEST', 400);
      const call = await acceptCall(callId, userId);

      clearRingTimer(callId);
      socket.join(callRoom(callId));
      socket.data.activeCallId = callId;
      clearDisconnectTimer(callId, userId);

      emitToUsers(call, 'call:accepted', { answeredAt: iso(call.answered_at) });

      return {
        ok: true,
        call: { id: call.id, status: call.status, answeredAt: iso(call.answered_at) },
      };
    });

    handle('call:rejoin', async ({ callId }) => {
      if (!callId) throw new AppError('Missing call id.', 'BAD_REQUEST', 400);
      const call = await getCallById(callId);
      if (!call) throw new AppError('This call no longer exists.', 'CALL_NOT_FOUND', 404);

      const isCaller = String(call.caller_id) === userId;
      const isCallee = String(call.callee_id) === userId;
      if (!isCaller && !isCallee) {
        throw new AppError('You are not part of this call.', 'FORBIDDEN', 403);
      }

      const canRejoin = call.status === 'accepted' || (call.status === 'ringing' && isCaller);
      if (!canRejoin) throw new AppError('This call has ended.', 'CALL_ENDED', 409);

      socket.join(callRoom(callId));
      socket.data.activeCallId = callId;
      clearDisconnectTimer(callId, userId);
      return { ok: true, status: call.status };
    });

    handle('call:hangup', async ({ callId }) => {
      if (!callId) throw new AppError('Missing call id.', 'BAD_REQUEST', 400);
      const result = await endCallByUser(callId, userId, 'hangup');
      broadcastOutcome(result);
      if (socket.data.activeCallId === callId) socket.data.activeCallId = null;
      return { ok: true, status: result.call?.status || null };
    });

    handle('webrtc:offer', async ({ callId, sdp }) => {
      assertInCall(callId);
      if (!sdp || sdp.type !== 'offer' || typeof sdp.sdp !== 'string' || sdp.sdp.length > 200_000) {
        throw new AppError('Invalid call offer.', 'BAD_SDP', 400);
      }
      socket.to(callRoom(callId)).emit('webrtc:offer', { callId, sdp: { type: 'offer', sdp: sdp.sdp } });
      return { ok: true };
    });

    handle('webrtc:answer', async ({ callId, sdp }) => {
      assertInCall(callId);
      if (!sdp || sdp.type !== 'answer' || typeof sdp.sdp !== 'string' || sdp.sdp.length > 200_000) {
        throw new AppError('Invalid call answer.', 'BAD_SDP', 400);
      }
      socket.to(callRoom(callId)).emit('webrtc:answer', { callId, sdp: { type: 'answer', sdp: sdp.sdp } });
      return { ok: true };
    });

    handle('webrtc:ice-candidate', async ({ callId, candidate }) => {
      assertInCall(callId);
      if (!candidate || typeof candidate.candidate !== 'string' || candidate.candidate.length > 4096) {
        throw new AppError('Invalid network candidate.', 'BAD_CANDIDATE', 400);
      }
      socket.to(callRoom(callId)).emit('webrtc:ice-candidate', {
        callId,
        candidate: {
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid ?? null,
          sdpMLineIndex: candidate.sdpMLineIndex ?? null,
          usernameFragment: candidate.usernameFragment ?? null,
        },
      });
      return { ok: true };
    });

    socket.on('disconnect', () => {
      const set = userSockets.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          userSockets.delete(userId);
          socket.broadcast.emit('presence:update', { userId, online: false });
        }
      }

      const callId = socket.data.activeCallId;
      if (!callId) return;

      // If another socket for this user has already rejoined the same call
      // (a reconnect that beat the old socket's disconnect event), keep it.
      const remaining = userSockets.get(userId) || new Set();
      const anotherSocketIsInCall = [...remaining].some((socketId) => {
        if (socketId === socket.id) return false;
        return io.sockets.sockets.get(socketId)?.data.activeCallId === callId;
      });
      if (!anotherSocketIsInCall) scheduleDisconnectEnd(callId, userId);
    });
  });

  return io;
}
