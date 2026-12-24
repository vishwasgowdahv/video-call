import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CameraOff, Loader2, Mic, Video, X } from 'lucide-react';
import VideoSurface from './VideoSurface.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll.js';
import { friendlyMediaError, getDevicePrefs, getMediaStream, saveDevicePrefs } from '../lib/media.js';

function stopTracks(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

export default function DeviceSettingsDialog({ open, onClose }) {
  const { toast } = useToast();
  const [prefs, setPrefs] = useState(getDevicePrefs);
  const [microphones, setMicrophones] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const streamRef = useRef(null);
  const requestIdRef = useRef(0);

  useLockBodyScroll(open);

  const stopPreview = useCallback(() => {
    requestIdRef.current += 1;
    stopTracks(streamRef.current);
    streamRef.current = null;
    setPreview(null);
  }, []);

  const loadPreview = useCallback(
    async (nextPrefs) => {
      stopPreview();
      const requestId = requestIdRef.current;
      setLoading(true);
      setError('');

      try {
        const stream = await getMediaStream(nextPrefs);
        if (requestId !== requestIdRef.current) {
          stopTracks(stream);
          return;
        }
        streamRef.current = stream;
        setPreview(stream);

        const devices = await navigator.mediaDevices.enumerateDevices();
        if (requestId !== requestIdRef.current) return;
        setMicrophones(devices.filter((device) => device.kind === 'audioinput'));
        setCameras(devices.filter((device) => device.kind === 'videoinput'));
      } catch (mediaError) {
        if (requestId === requestIdRef.current) setError(friendlyMediaError(mediaError));
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    },
    [stopPreview],
  );

  useEffect(() => {
    if (!open) return undefined;
    const initial = getDevicePrefs();
    setPrefs(initial);
    setMicrophones([]);
    setCameras([]);
    loadPreview(initial);
    return () => stopPreview();
  }, [open, loadPreview, stopPreview]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleChange = (key, value) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    saveDevicePrefs(next);
    loadPreview(next);
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card device-modal" role="dialog" aria-modal="true" aria-labelledby="device-title">
        <div className="modal-head">
          <div>
            <h2 id="device-title">Camera &amp; microphone</h2>
            <p>Choose what Cove uses before you start or answer a call.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close device settings">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="device-preview">
          {preview ? (
            <VideoSurface stream={preview} muted mirrored className="device-video" label="Camera preview" />
          ) : (
            <div className="device-preview-empty">
              {loading ? <Loader2 size={26} className="spin" aria-hidden="true" /> : <CameraOff size={26} aria-hidden="true" />}
              <span>{loading ? 'Starting preview…' : 'Preview unavailable'}</span>
            </div>
          )}
          {preview && <span className="device-preview-badge">Preview</span>}
        </div>

        {error && (
          <div className="inline-alert inline-alert-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="field-grid">
          <label className="field">
            <span className="field-label">
              <Mic size={15} aria-hidden="true" />
              Microphone
            </span>
            <select
              className="select"
              value={prefs.audioInputId}
              onChange={(event) => handleChange('audioInputId', event.target.value)}
              disabled={loading || microphones.length === 0}
            >
              <option value="">System default</option>
              {microphones.map((device, index) => (
                <option key={device.deviceId || `mic-${index}`} value={device.deviceId}>
                  {device.label || `Microphone ${index + 1}`}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">
              <Video size={15} aria-hidden="true" />
              Camera
            </span>
            <select
              className="select"
              value={prefs.videoInputId}
              onChange={(event) => handleChange('videoInputId', event.target.value)}
              disabled={loading || cameras.length === 0}
            >
              <option value="">System default</option>
              {cameras.map((device, index) => (
                <option key={device.deviceId || `cam-${index}`} value={device.deviceId}>
                  {device.label || `Camera ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => loadPreview(prefs)} disabled={loading}>
            Test again
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              saveDevicePrefs(prefs);
              toast('Camera and microphone saved.', 'success');
              onClose();
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
