import { useEffect } from 'react';

/** A soft two-note ringtone built with Web Audio, so no audio asset is needed. */
export function useRingtone(active) {
  useEffect(() => {
    if (!active) return undefined;

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    let context = null;
    let interval = null;

    try {
      if (AudioContextClass) context = new AudioContextClass();
    } catch {
      context = null;
    }

    const vibrate = (pattern) => {
      try {
        navigator.vibrate?.(pattern);
      } catch {
        // Vibration is best-effort.
      }
    };

    const beep = () => {
      if (!context) return;
      if (context.state === 'suspended') context.resume().catch(() => {});
      const start = context.currentTime + 0.02;
      const notes = [
        [0, 880],
        [0.24, 1046.5],
      ];

      for (const [offset, frequency] of notes) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, start + offset);
        gain.gain.setValueAtTime(0.0001, start + offset);
        gain.gain.exponentialRampToValueAtTime(0.14, start + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.2);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(start + offset);
        oscillator.stop(start + offset + 0.22);
      }

      vibrate([180, 120, 180]);
    };

    beep();
    interval = setInterval(beep, 1900);

    return () => {
      if (interval) clearInterval(interval);
      vibrate(0);
      if (context) context.close().catch(() => {});
    };
  }, [active]);
}
