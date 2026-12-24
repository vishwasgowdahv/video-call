import { useEffect } from 'react';
import { Loader2, PhoneOff, Video } from 'lucide-react';
import Avatar from './Avatar.jsx';
import { useCall } from '../context/CallContext.jsx';
import { useRingtone } from '../hooks/useRingtone.js';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll.js';
import { displayName } from '../lib/format.js';

export default function IncomingCallOverlay() {
  const { incomingCall, acceptingCall, acceptCall, hangup } = useCall();
  const active = Boolean(incomingCall);

  useRingtone(active);
  useLockBodyScroll(active);

  useEffect(() => {
    if (!incomingCall) return undefined;
    const previousTitle = document.title;
    document.title = `Incoming call · ${displayName(incomingCall.from)}`;
    return () => {
      document.title = previousTitle;
    };
  }, [incomingCall]);

  if (!incomingCall) return null;

  const caller = incomingCall.from;

  return (
    <div className="call-overlay incoming-overlay" role="dialog" aria-modal="true" aria-labelledby="incoming-title">
      <div className="incoming-glow" aria-hidden="true" />
      <div className="incoming-card">
        <div className="incoming-avatar">
          <span className="pulse-ring pulse-ring-one" aria-hidden="true" />
          <span className="pulse-ring pulse-ring-two" aria-hidden="true" />
          <Avatar person={caller} size="xl" />
        </div>

        <p className="eyebrow incoming-eyebrow">
          <span className="live-dot" aria-hidden="true" />
          Incoming video call
        </p>
        <h2 id="incoming-title" className="incoming-name">
          {displayName(caller)}
        </h2>
        <p className="incoming-email">{caller.email}</p>

        <div className="incoming-actions">
          <button
            type="button"
            className="round-action round-action-danger"
            onClick={hangup}
            aria-label="Decline call"
          >
            <span className="round-action-icon">
              <PhoneOff size={24} aria-hidden="true" />
            </span>
            <span className="round-action-label">Decline</span>
          </button>

          <button
            type="button"
            className="round-action round-action-success"
            onClick={acceptCall}
            disabled={acceptingCall}
            aria-label="Accept call"
          >
            <span className="round-action-icon">
              {acceptingCall ? (
                <Loader2 size={24} className="spin" aria-hidden="true" />
              ) : (
                <Video size={24} aria-hidden="true" />
              )}
            </span>
            <span className="round-action-label">{acceptingCall ? 'Connecting…' : 'Accept'}</span>
          </button>
        </div>

        <p className="incoming-hint">Your camera and microphone turn on only after you accept.</p>
      </div>
    </div>
  );
}
