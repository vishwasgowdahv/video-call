import { useEffect, useRef, useState } from 'react';

export default function OtpInput({ value = '', onChange, disabled = false }) {
  const [digits, setDigits] = useState(() => Array(6).fill(''));
  const refs = useRef([]);

  useEffect(() => {
    const chars = String(value || '').slice(0, 6).split('');
    const next = Array.from({ length: 6 }, (_, index) => chars[index] || '');
    setDigits((previous) => (previous.join('') === next.join('') ? previous : next));
  }, [value]);

  useEffect(() => {
    if (!disabled) refs.current[0]?.focus();
  }, [disabled]);

  const emit = (next) => onChange(next.join(''));

  const handleChange = (index, rawValue) => {
    const clean = rawValue.replace(/\D/g, '');

    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      emit(next);
      return;
    }

    if (clean.length > 1) {
      const chars = clean.slice(0, 6).split('');
      const next = Array.from({ length: 6 }, (_, position) => chars[position] || '');
      setDigits(next);
      emit(next);
      refs.current[Math.min(clean.length, 6) - 1]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    emit(next);
    if (index < 5) refs.current[index + 1]?.focus();
  };

  const handleKeyDown = (event, index) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      refs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      refs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault();
      refs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (event) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    const next = Array.from({ length: 6 }, (_, index) => pasted[index] || '');
    setDigits(next);
    emit(next);
    refs.current[Math.min(pasted.length, 6) - 1]?.focus();
  };

  return (
    <div className="otp-input" onPaste={handlePaste} role="group" aria-label="6-digit verification code">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element;
          }}
          className="otp-digit"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${index + 1} of 6`}
          value={digit}
          disabled={disabled}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(event, index)}
          onFocus={(event) => event.target.select()}
        />
      ))}
    </div>
  );
}
