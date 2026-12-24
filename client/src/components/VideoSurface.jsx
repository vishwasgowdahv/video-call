import { useEffect, useRef } from 'react';

export default function VideoSurface({ stream, muted = false, mirrored = false, className = '', label }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.srcObject !== stream) video.srcObject = stream || null;
    if (stream) {
      const playPromise = video.play();
      if (playPromise?.catch) playPromise.catch(() => {});
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      className={`video-surface ${mirrored ? 'is-mirrored' : ''} ${className}`}
      autoPlay
      playsInline
      muted={muted}
      aria-label={label}
    />
  );
}
