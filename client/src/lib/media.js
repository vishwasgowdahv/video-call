const PREFS_KEY = 'cove.devicePrefs.v1';

export function getDevicePrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      audioInputId: typeof parsed.audioInputId === 'string' ? parsed.audioInputId : '',
      videoInputId: typeof parsed.videoInputId === 'string' ? parsed.videoInputId : '',
    };
  } catch {
    return { audioInputId: '', videoInputId: '' };
  }
}

export function saveDevicePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be unavailable in private browsing; defaults still work.
  }
}

function ensureMediaSupport() {
  if (!navigator.mediaDevices?.getUserMedia) {
    const error = new Error('Camera and microphone need HTTPS or localhost in this browser.');
    error.name = 'SecurityError';
    throw error;
  }
}

export function videoConstraints(deviceId = '') {
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30 },
  };
}

export function audioConstraints(deviceId = '') {
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
}

/**
 * Get camera + microphone. If a saved device has disappeared, fall back to the
 * system defaults once instead of leaving the user stuck.
 */
export async function getMediaStream(prefs = getDevicePrefs()) {
  ensureMediaSupport();
  const hasSavedDevice = Boolean(prefs.audioInputId || prefs.videoInputId);

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints(prefs.audioInputId),
      video: videoConstraints(prefs.videoInputId),
    });
  } catch (error) {
    if (hasSavedDevice && (error.name === 'OverconstrainedError' || error.name === 'NotFoundError')) {
      return navigator.mediaDevices.getUserMedia({
        audio: audioConstraints(''),
        video: videoConstraints(''),
      });
    }
    throw error;
  }
}

export function friendlyMediaError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera and microphone access was blocked. Allow access in your browser’s site settings, then try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'We couldn’t find a camera or microphone on this device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera or microphone is being used by another app. Close it and try again.';
    case 'OverconstrainedError':
      return 'The selected camera or microphone is no longer available. Pick another device in settings.';
    case 'SecurityError':
      return 'Camera and microphone need HTTPS (or localhost). Open the app over a secure connection and try again.';
    default:
      return error?.message || 'Camera and microphone could not be started. Please try again.';
  }
}
