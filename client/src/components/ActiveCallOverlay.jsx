import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Lock,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  PhoneOff,
  ScreenShareOff,
  Video,
  VideoOff,
} from 'lucide-react';
import Avatar from './Avatar.jsx';
import VideoSurface from './VideoSurface.jsx';
import { useCall } from '../context/CallContext.jsx';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll.js';
import { displayName, formatClock, secondaryLabel } from '../lib/format.js';

export default function ActiveCallOverlay() {
  const {
    session,
    previewStream,
    remoteStream,
    micEnabled,
    cameraEnabled,
    screenSharing,
    screenShareSupported,
    connectionState,
    callError,
    connectedAt,
    socketConnected,
    hasAudio,
    hasVideo,
    hangup,
    toggleMic,
    toggleCamera,
    toggleScreenShare,
  } = useCall();

  const containerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const active = Boolean(session);
  useLockBodyScroll(active);

  useEffect(() => {
    if (!session) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  if (!session) return null;

  const peer = session.peer;
  const peerName = displayName(peer);
  const duration = connectedAt ? Math.max(0, Math.floor((now - connectedAt) / 1000)) : 0;

  let statusLabel = 'Connecting…';
  let statusTone = 'is-connecting';
  if (session.status === 'ringing') {
    statusLabel = 'Ringing…';
  } else if (session.status === 'connected' || connectionState === 'connected') {
    statusLabel = 'Connected';
    statusTone = 'is-connected';
  } else if (connectionState === 'disconnected' || connectionState === 'failed' || !socketConnected) {
    statusLabel = 'Reconnecting…';
    statusTone = 'is-warning';
  }

  const showPreview = Boolean(previewStream) && (cameraEnabled || screenSharing);
  const controlsReady = session.status !== 'ringing';

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    containerRef.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="call-overlay active-call" ref={containerRef} role="dialog" aria-modal="true" aria-label={`Call with ${peerName}`}>
      <div className="call-stage">
        {remoteStream ? (
          <VideoSurface stream={remoteStream} className="remote-video" label={`${peerName}'s video`} />
        ) : (
          <div className="remote-placeholder">
            <Avatar person={peer} size="xl" />
            <p className="remote-placeholder-title">
              {session.status === 'ringing' ? `Calling ${peerName}…` : `Connecting to ${peerName}…`}
            </p>
            <p className="remote-placeholder-sub">
              {session.status === 'ringing' ? 'Their phone is ringing on Cove.' : 'Setting up a private connection.'}
            </p>
          </div>
        )}

        <div className="call-topbar">
          <div className="call-peer">
            <Avatar person={peer} size="sm" />
            <div className="call-peer-text">
              <p className="call-peer-name">{peerName}</p>
              <p className="call-peer-email">{secondaryLabel(peer) || peer.email}</p>
            </div>
          </div>

          <div className="call-status-group">
            <span className={`call-status ${statusTone}`}>
              <span className="status-dot" aria-hidden="true" />
              {statusLabel}
            </span>
            {session.status !== 'ringing' && (
              <span className="call-timer" aria-label="Call duration">
                {formatClock(duration)}
              </span>
            )}
            <span className="call-secure">
              <Lock size={12} aria-hidden="true" />
              Encrypted
            </span>
          </div>
        </div>

        {callError && (
          <div className="call-alert" role="alert">
            <AlertCircle size={17} aria-hidden="true" />
            <span>{callError}</span>
          </div>
        )}

        <div className="local-pip" aria-label="Your preview">
          {showPreview ? (
            <VideoSurface
              stream={previewStream}
              muted
              mirrored={!screenSharing}
              className="local-video"
              label="Your video"
            />
          ) : (
            <div className="local-off">
              <Avatar person={{ email: 'you@cove', name: 'You' }} size="sm" />
              <span>Camera off</span>
            </div>
          )}
          <span className="pip-label">{screenSharing ? 'You · Presenting' : 'You'}</span>
        </div>
      </div>

      <div className="call-controls" role="group" aria-label="Call controls">
        <button
          type="button"
          className={`call-control ${!micEnabled ? 'is-off' : ''}`}
          onClick={toggleMic}
          disabled={!hasAudio}
          aria-pressed={!micEnabled}
          aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
          title={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
        >
          <span className="control-icon">{micEnabled ? <Mic size={21} /> : <MicOff size={21} />}</span>
          <span className="control-label">{micEnabled ? 'Mute' : 'Unmute'}</span>
        </button>

        <button
          type="button"
          className={`call-control ${!cameraEnabled ? 'is-off' : ''}`}
          onClick={toggleCamera}
          disabled={!hasVideo || screenSharing}
          aria-pressed={!cameraEnabled}
          aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
          title={screenSharing ? 'Stop presenting to use your camera' : cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
        >
          <span className="control-icon">{cameraEnabled ? <Video size={21} /> : <VideoOff size={21} />}</span>
          <span className="control-label">{cameraEnabled ? 'Camera' : 'Camera off'}</span>
        </button>

        <button
          type="button"
          className={`call-control ${screenSharing ? 'is-active' : ''}`}
          onClick={toggleScreenShare}
          disabled={!screenShareSupported || !hasVideo || !controlsReady}
          aria-pressed={screenSharing}
          aria-label={screenSharing ? 'Stop sharing screen' : 'Share screen'}
          title={
            !screenShareSupported
              ? 'Screen sharing is not available in this browser'
              : screenSharing
                ? 'Stop sharing screen'
                : 'Share screen'
          }
        >
          <span className="control-icon">
            {screenSharing ? <ScreenShareOff size={21} /> : <MonitorUp size={21} />}
          </span>
          <span className="control-label">{screenSharing ? 'Stop share' : 'Share'}</span>
        </button>

        <button
          type="button"
          className="call-control call-control-optional"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
          title={isFullscreen ? 'Exit full screen' : 'Full screen'}
        >
          <span className="control-icon">{isFullscreen ? <Minimize size={21} /> : <Maximize size={21} />}</span>
          <span className="control-label">{isFullscreen ? 'Exit' : 'Full screen'}</span>
        </button>

        <button
          type="button"
          className="call-control call-control-end"
          onClick={hangup}
          aria-label="End call"
          title="End call"
        >
          <span className="control-icon">
            <PhoneOff size={22} />
          </span>
          <span className="control-label">End</span>
        </button>
      </div>
    </div>
  );
}
