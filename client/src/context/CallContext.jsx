import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { io } from 'socket.io-client';
import { api } from '../lib/api.js';
import { displayName, formatClock, isValidEmail } from '../lib/format.js';
import { friendlyMediaError, getDevicePrefs, getMediaStream } from '../lib/media.js';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './ToastContext.jsx';

const CallContext = createContext(null);

const FALLBACK_ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302'] }];

function stopTracks(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

export function CallProvider({ children }) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [session, setSession] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [previewStream, setPreviewStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [connectionState, setConnectionState] = useState('new');
  const [startingCall, setStartingCall] = useState(false);
  const [acceptingCall, setAcceptingCall] = useState(false);
  const [callsVersion, setCallsVersion] = useState(0);
  const [onlineUserIds, setOnlineUserIds] = useState(() => new Set());
  const [callError, setCallError] = useState(null);
  const [connectedAt, setConnectedAt] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [callTimeoutSeconds, setCallTimeoutSeconds] = useState(35);

  const socketRef = useRef(null);
  const sessionRef = useRef(null);
  const incomingRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const previewStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const iceServersRef = useRef(FALLBACK_ICE_SERVERS);
  const connectedAtRef = useRef(null);
  const busyRef = useRef(false);
  const startingCallRef = useRef(false);
  const acceptingCallRef = useRef(false);
  const screenSharingRef = useRef(false);

  const setSessionBoth = useCallback((next) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const setIncomingBoth = useCallback((next) => {
    incomingRef.current = next;
    setIncomingCall(next);
  }, []);

  const cleanupCall = useCallback(() => {
    pendingCandidatesRef.current = [];

    if (pcRef.current) {
      const pc = pcRef.current;
      pcRef.current = null;
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // already closed
      }
    }

    const display = screenStreamRef.current;
    screenStreamRef.current = null;
    screenSharingRef.current = false;
    if (display) {
      for (const track of display.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }

    const stream = localStreamRef.current;
    localStreamRef.current = null;
    previewStreamRef.current = null;
    remoteStreamRef.current = null;
    stopTracks(stream);

    connectedAtRef.current = null;
    busyRef.current = false;
    startingCallRef.current = false;
    acceptingCallRef.current = false;

    setLocalStream(null);
    setPreviewStream(null);
    setRemoteStream(null);
    setMicEnabled(true);
    setCameraEnabled(true);
    setScreenSharing(false);
    setConnectionState('new');
    setStartingCall(false);
    setAcceptingCall(false);
    setCallError(null);
    setConnectedAt(null);
    setSessionBoth(null);
  }, [setSessionBoth]);

  const ensurePeer = useCallback(
    (callId) => {
      if (pcRef.current) return pcRef.current;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) pc.addTrack(track, stream);
      }

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const socket = socketRef.current;
        if (!socket?.connected) return;
        const candidate = event.candidate.toJSON ? event.candidate.toJSON() : event.candidate;
        socket.emit('webrtc:ice-candidate', { callId, candidate });
      };

      pc.ontrack = (event) => {
        let incoming = event.streams?.[0];
        if (!incoming) {
          incoming = remoteStreamRef.current || new MediaStream();
          incoming.addTrack(event.track);
        }
        remoteStreamRef.current = incoming;
        setRemoteStream(incoming);
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        setConnectionState(state);

        if (state === 'connected') {
          const current = sessionRef.current;
          if (current && current.id === callId) {
            if (current.status !== 'connected') setSessionBoth({ ...current, status: 'connected' });
            if (!connectedAtRef.current) {
              const now = Date.now();
              connectedAtRef.current = now;
              setConnectedAt(now);
            }
          }
        } else if (state === 'failed') {
          setCallError('The connection dropped. Check your network, then hang up and try again.');
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [setSessionBoth],
  );

  const emitAck = useCallback(
    (event, payload) =>
      new Promise((resolve, reject) => {
        const socket = socketRef.current;
        if (!socket?.connected) {
          reject(new Error('Not connected to the call service. Please try again.'));
          return;
        }
        socket.timeout(10_000).emit(event, payload, (timeoutError, response) => {
          if (timeoutError) {
            reject(new Error('The call service did not respond. Please try again.'));
            return;
          }
          resolve(response);
        });
      }),
    [],
  );

  // ---------------------------------------------------------------------------
  // Socket lifecycle + signalling
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!user?.id) {
      socketRef.current = null;
      setOnlineUserIds(new Set());
      setSocketConnected(false);
      return undefined;
    }

    let cancelled = false;

    api('/api/config')
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data?.iceServers) && data.iceServers.length) {
          iceServersRef.current = data.iceServers;
        }
        if (Number.isFinite(data?.callRingTimeoutSeconds)) {
          setCallTimeoutSeconds(data.callRingTimeoutSeconds);
        }
      })
      .catch(() => {
        // Fall back to the public STUN server already in iceServersRef.
      });

    const socket = io({
      withCredentials: true,
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 700,
      reconnectionDelayMax: 5000,
      timeout: 10_000,
    });
    socketRef.current = socket;

    const flushPendingCandidates = async (pc) => {
      const pending = pendingCandidatesRef.current;
      pendingCandidatesRef.current = [];
      for (const candidate of pending) {
        try {
          await pc.addIceCandidate(candidate);
        } catch (error) {
          console.warn('Could not add a queued ICE candidate:', error.message);
        }
      }
    };

    socket.on('connect', () => {
      setSocketConnected(true);
      const current = sessionRef.current;
      const needsRejoin =
        current &&
        (current.status === 'connecting' ||
          current.status === 'connected' ||
          (current.direction === 'outgoing' && current.status === 'ringing'));

      if (!needsRejoin) return;

      socket.emit('call:rejoin', { callId: current.id }, (response) => {
        if (response?.ok) return;
        if (sessionRef.current?.id === current.id) {
          cleanupCall();
          setCallsVersion((value) => value + 1);
          toast('The call was disconnected. Please try again.', 'error');
        }
      });
    });

    socket.on('connect_error', (error) => {
      setSocketConnected(false);
      if (error?.message === 'unauthorized') {
        window.dispatchEvent(new Event('cove:unauthorized'));
      }
    });

    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('presence:snapshot', (payload) => {
      setOnlineUserIds(new Set(Array.isArray(payload?.online) ? payload.online.map(String) : []));
    });

    socket.on('presence:update', (payload) => {
      if (!payload?.userId) return;
      const id = String(payload.userId);
      setOnlineUserIds((previous) => {
        const next = new Set(previous);
        if (payload.online) next.add(id);
        else next.delete(id);
        return next;
      });
    });

    socket.on('call:incoming', (payload) => {
      if (!payload?.callId) return;
      if (sessionRef.current || incomingRef.current || busyRef.current) {
        socket.emit('call:hangup', { callId: payload.callId });
        return;
      }
      setIncomingBoth(payload);
    });

    socket.on('call:accepted', ({ callId } = {}) => {
      if (!callId) return;

      if (incomingRef.current?.callId === callId) {
        setIncomingBoth(null);
        acceptingCallRef.current = false;
        busyRef.current = false;
        setAcceptingCall(false);
      }

      const current = sessionRef.current;
      if (!current || current.id !== callId) return;
      if (current.direction !== 'outgoing' || current.status !== 'ringing') return;

      setSessionBoth({ ...current, status: 'connecting' });
      if (!connectedAtRef.current) {
        const now = Date.now();
        connectedAtRef.current = now;
        setConnectedAt(now);
      }

      (async () => {
        try {
          const pc = ensurePeer(callId);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (sessionRef.current?.id !== callId) return;
          socket.emit('webrtc:offer', {
            callId,
            sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
          });
        } catch (error) {
          console.error('Could not create the call offer:', error);
          if (sessionRef.current?.id === callId) {
            socket.emit('call:hangup', { callId });
            cleanupCall();
            setCallsVersion((value) => value + 1);
            toast('Could not start the call. Please try again.', 'error');
          }
        }
      })();
    });

    socket.on('call:rejected', ({ callId } = {}) => {
      if (!callId) return;
      setCallsVersion((value) => value + 1);

      if (incomingRef.current?.callId === callId) {
        setIncomingBoth(null);
        acceptingCallRef.current = false;
        busyRef.current = false;
        setAcceptingCall(false);
      }

      const current = sessionRef.current;
      if (current?.id !== callId) return;

      cleanupCall();
      if (current.direction === 'outgoing') toast('Call declined', 'default');
    });

    socket.on('call:cancelled', ({ callId } = {}) => {
      if (!callId) return;
      setCallsVersion((value) => value + 1);

      const incoming = incomingRef.current?.callId === callId ? incomingRef.current : null;
      if (incoming) {
        setIncomingBoth(null);
        acceptingCallRef.current = false;
        busyRef.current = false;
        setAcceptingCall(false);
        toast(`Missed call from ${displayName(incoming.from)}`, 'info');
      }

      const current = sessionRef.current;
      if (current?.id !== callId) return;

      const wasOutgoing = current.direction === 'outgoing';
      cleanupCall();
      if (wasOutgoing) toast('Call cancelled', 'default');
    });

    socket.on('call:timeout', ({ callId } = {}) => {
      if (!callId) return;
      setCallsVersion((value) => value + 1);

      const incoming = incomingRef.current?.callId === callId ? incomingRef.current : null;
      if (incoming) {
        setIncomingBoth(null);
        acceptingCallRef.current = false;
        busyRef.current = false;
        setAcceptingCall(false);
        toast(`Missed call from ${displayName(incoming.from)}`, 'info');
      }

      const current = sessionRef.current;
      if (current?.id !== callId) return;

      cleanupCall();
      toast('No answer. They might be away.', 'default');
    });

    socket.on('call:ended', ({ callId, durationSeconds } = {}) => {
      if (!callId) return;
      setCallsVersion((value) => value + 1);

      if (incomingRef.current?.callId === callId) {
        setIncomingBoth(null);
        acceptingCallRef.current = false;
        busyRef.current = false;
        setAcceptingCall(false);
      }

      const current = sessionRef.current;
      if (current?.id !== callId) return;

      cleanupCall();
      const duration = Number(durationSeconds) || 0;
      toast(duration > 0 ? `Call ended · ${formatClock(duration)}` : 'Call ended', 'default');
    });

    socket.on('webrtc:offer', async ({ callId, sdp } = {}) => {
      const current = sessionRef.current;
      if (!current || current.id !== callId || current.direction !== 'incoming' || !sdp?.sdp) return;

      try {
        const pc = ensurePeer(callId);
        await pc.setRemoteDescription({ type: 'offer', sdp: sdp.sdp });
        await flushPendingCandidates(pc);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        if (sessionRef.current?.id !== callId) return;
        socket.emit('webrtc:answer', {
          callId,
          sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
        });
      } catch (error) {
        console.error('Could not answer the call offer:', error);
        if (sessionRef.current?.id === callId) {
          socket.emit('call:hangup', { callId });
          cleanupCall();
          setCallsVersion((value) => value + 1);
          toast('Could not connect the call. Please try again.', 'error');
        }
      }
    });

    socket.on('webrtc:answer', async ({ callId, sdp } = {}) => {
      const current = sessionRef.current;
      const pc = pcRef.current;
      if (!current || current.id !== callId || !pc || !sdp?.sdp) return;
      if (pc.signalingState !== 'have-local-offer') return;

      try {
        await pc.setRemoteDescription({ type: 'answer', sdp: sdp.sdp });
        await flushPendingCandidates(pc);
      } catch (error) {
        console.error('Could not apply the call answer:', error);
        setCallError('Could not finish connecting the call. Please hang up and try again.');
      }
    });

    socket.on('webrtc:ice-candidate', async ({ callId, candidate } = {}) => {
      const current = sessionRef.current;
      if (!current || current.id !== callId || !candidate) return;

      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingCandidatesRef.current.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        console.warn('Could not add a network candidate:', error.message);
      }
    });

    return () => {
      cancelled = true;
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
      setSocketConnected(false);
      setOnlineUserIds(new Set());
      cleanupCall();
      setIncomingBoth(null);
    };
  }, [user?.id, cleanupCall, ensurePeer, setIncomingBoth, setSessionBoth, toast]);

  // ---------------------------------------------------------------------------
  // Actions exposed to the UI
  // ---------------------------------------------------------------------------
  const startCall = useCallback(
    async (rawEmail) => {
      const email = String(rawEmail || '').trim().toLowerCase();
      if (!isValidEmail(email)) {
        toast('Enter a valid email address to start a call.', 'error');
        return false;
      }
      if (sessionRef.current || incomingRef.current) {
        toast('Finish the current call before starting another.', 'info');
        return false;
      }
      if (busyRef.current || startingCallRef.current) return false;
      if (!socketRef.current?.connected) {
        toast('Still connecting to the call service. Try again in a second.', 'error');
        return false;
      }

      busyRef.current = true;
      startingCallRef.current = true;
      setStartingCall(true);
      setCallError(null);

      let stream;
      try {
        stream = await getMediaStream(getDevicePrefs());
      } catch (error) {
        busyRef.current = false;
        startingCallRef.current = false;
        setStartingCall(false);
        toast(friendlyMediaError(error), 'error');
        return false;
      }

      localStreamRef.current = stream;
      previewStreamRef.current = stream;
      screenSharingRef.current = false;
      setLocalStream(stream);
      setPreviewStream(stream);
      setMicEnabled(true);
      setCameraEnabled(true);
      setScreenSharing(false);

      try {
        const response = await emitAck('call:initiate', { email });
        if (!response?.ok) throw new Error(response?.error || 'Could not start the call.');

        setSessionBoth({
          id: response.call.id,
          peer: response.call.peer,
          direction: 'outgoing',
          status: 'ringing',
        });
        setCallsVersion((value) => value + 1);
        busyRef.current = false;
        startingCallRef.current = false;
        setStartingCall(false);
        return true;
      } catch (error) {
        if (localStreamRef.current === stream) {
          stopTracks(stream);
          localStreamRef.current = null;
          previewStreamRef.current = null;
          setLocalStream(null);
          setPreviewStream(null);
        }
        busyRef.current = false;
        startingCallRef.current = false;
        setStartingCall(false);
        toast(error.message || 'Could not start the call. Please try again.', 'error');
        return false;
      }
    },
    [emitAck, setSessionBoth, toast],
  );

  const acceptCall = useCallback(async () => {
    const call = incomingRef.current;
    if (!call || acceptingCallRef.current) return;

    acceptingCallRef.current = true;
    busyRef.current = true;
    setAcceptingCall(true);
    setCallError(null);

    let stream;
    try {
      stream = await getMediaStream(getDevicePrefs());
    } catch (error) {
      acceptingCallRef.current = false;
      busyRef.current = false;
      setAcceptingCall(false);
      toast(friendlyMediaError(error), 'error');
      return;
    }

    localStreamRef.current = stream;
    previewStreamRef.current = stream;
    screenSharingRef.current = false;
    setLocalStream(stream);
    setPreviewStream(stream);
    setMicEnabled(true);
    setCameraEnabled(true);
    setScreenSharing(false);

    setIncomingBoth(null);
    setSessionBoth({
      id: call.callId,
      peer: call.from,
      direction: 'incoming',
      status: 'connecting',
    });
    const now = Date.now();
    connectedAtRef.current = now;
    setConnectedAt(now);

    try {
      ensurePeer(call.callId);
      const response = await emitAck('call:accept', { callId: call.callId });
      if (!response?.ok) throw new Error(response?.error || 'Could not answer the call.');
      acceptingCallRef.current = false;
      busyRef.current = false;
      setAcceptingCall(false);
    } catch (error) {
      acceptingCallRef.current = false;
      busyRef.current = false;
      setAcceptingCall(false);
      if (sessionRef.current?.id === call.callId) {
        const socket = socketRef.current;
        if (socket?.connected) socket.emit('call:hangup', { callId: call.callId });
        cleanupCall();
        setCallsVersion((value) => value + 1);
        toast(error.message || 'Could not answer the call. Please try again.', 'error');
      }
    }
  }, [cleanupCall, emitAck, ensurePeer, setIncomingBoth, setSessionBoth, toast]);

  const hangup = useCallback(() => {
    const current = sessionRef.current;
    const incoming = incomingRef.current;
    const callId = current?.id || incoming?.callId;
    if (!callId) return;

    const wasIncomingRinging = !current && Boolean(incoming);
    const wasOutgoingRinging = current?.status === 'ringing';

    cleanupCall();
    if (incoming) setIncomingBoth(null);

    const socket = socketRef.current;
    if (socket?.connected) socket.emit('call:hangup', { callId });

    setCallsVersion((value) => value + 1);

    if (wasIncomingRinging) toast('Call declined', 'default');
    else if (wasOutgoingRinging) toast('Call cancelled', 'default');
    else toast('Call ended', 'default');
  }, [cleanupCall, setIncomingBoth, toast]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream?.getAudioTracks().length) return;
    setMicEnabled((previous) => {
      const next = !previous;
      for (const track of localStreamRef.current?.getAudioTracks() || []) track.enabled = next;
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    if (screenSharingRef.current) return;
    const stream = localStreamRef.current;
    if (!stream?.getVideoTracks().length) return;
    setCameraEnabled((previous) => {
      const next = !previous;
      for (const track of localStreamRef.current?.getVideoTracks() || []) track.enabled = next;
      return next;
    });
  }, []);

  const stopScreenShare = useCallback(() => {
    const display = screenStreamRef.current;
    if (!display) return;

    screenStreamRef.current = null;
    screenSharingRef.current = false;

    const pc = pcRef.current;
    const stream = localStreamRef.current;
    const cameraTrack = stream?.getVideoTracks()[0] || null;
    const sender = pc?.getSenders().find((item) => item.track?.kind === 'video');

    if (pc && sender && cameraTrack) {
      sender.replaceTrack(cameraTrack).catch((error) => {
        console.warn('Could not switch back to the camera:', error.message);
      });
    }

    for (const track of display.getTracks()) {
      track.onended = null;
      track.stop();
    }

    if (stream) {
      previewStreamRef.current = stream;
      setPreviewStream(stream);
    }
    setScreenSharing(false);
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (screenStreamRef.current) {
      stopScreenShare();
      return;
    }

    const pc = pcRef.current;
    const stream = localStreamRef.current;
    if (!pc || !stream) return;

    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast('Screen sharing is not available in this browser.', 'info');
      return;
    }

    const cameraTrack = stream.getVideoTracks()[0];
    if (!cameraTrack) {
      toast('Screen sharing is not available for this call.', 'info');
      return;
    }

    let display;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    } catch (error) {
      if (error?.name !== 'NotAllowedError' && error?.name !== 'AbortError') {
        toast('Could not start screen sharing. Please try again.', 'error');
      }
      return;
    }

    const screenTrack = display.getVideoTracks()[0];
    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
    if (!screenTrack || !sender || pcRef.current !== pc || sessionRef.current?.id == null) {
      stopTracks(display);
      return;
    }

    try {
      await sender.replaceTrack(screenTrack);
    } catch (error) {
      console.warn('Could not share the screen:', error.message);
      stopTracks(display);
      toast('Could not share your screen. Please try again.', 'error');
      return;
    }

    screenStreamRef.current = display;
    screenSharingRef.current = true;
    setScreenSharing(true);
    setCallError(null);

    screenTrack.onended = () => stopScreenShare();

    const preview = new MediaStream([screenTrack, ...stream.getAudioTracks()]);
    previewStreamRef.current = preview;
    setPreviewStream(preview);
  }, [stopScreenShare, toast]);

  const hasAudio = Boolean(localStream?.getAudioTracks().length);
  const hasVideo = Boolean(localStream?.getVideoTracks().length);
  const screenShareSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);

  const value = useMemo(
    () => ({
      session,
      incomingCall,
      localStream,
      previewStream,
      remoteStream,
      micEnabled,
      cameraEnabled,
      screenSharing,
      screenShareSupported,
      connectionState,
      startingCall,
      acceptingCall,
      callsVersion,
      onlineUserIds,
      callError,
      connectedAt,
      socketConnected,
      callTimeoutSeconds,
      hasAudio,
      hasVideo,
      startCall,
      acceptCall,
      hangup,
      toggleMic,
      toggleCamera,
      toggleScreenShare,
    }),
    [
      session,
      incomingCall,
      localStream,
      previewStream,
      remoteStream,
      micEnabled,
      cameraEnabled,
      screenSharing,
      screenShareSupported,
      connectionState,
      startingCall,
      acceptingCall,
      callsVersion,
      onlineUserIds,
      callError,
      connectedAt,
      socketConnected,
      callTimeoutSeconds,
      hasAudio,
      hasVideo,
      startCall,
      acceptCall,
      hangup,
      toggleMic,
      toggleCamera,
      toggleScreenShare,
    ],
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall() {
  const context = useContext(CallContext);
  if (!context) throw new Error('useCall must be used inside CallProvider');
  return context;
}
