import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Video,
} from 'lucide-react';
import Logo from '../components/Logo.jsx';
import OtpInput from '../components/OtpInput.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import Avatar from '../components/Avatar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { formatClock, isValidEmail } from '../lib/format.js';

export default function AuthPage() {
  const { login } = useAuth();

  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [otp, setOtp] = useState('');
  const [busyAction, setBusyAction] = useState(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [expiresAt, setExpiresAt] = useState(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const busy = busyAction !== null;

  useEffect(() => {
    if (step !== 'otp') return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [step]);

  const resendLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expiryLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : null;
  const expired = expiryLeft !== null && expiryLeft <= 0;

  const requestOtp = async (action) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      setError('Enter a valid email address, like you@example.com.');
      return;
    }

    setError('');
    setInfo('');
    setBusyAction(action);

    try {
      const data = await api('/api/auth/request-otp', {
        method: 'POST',
        body: { email: cleanEmail, name: name.trim() || undefined },
      });
      setEmail(cleanEmail);
      setDevOtp(data.devOtp || '');
      setOtp('');
      setExpiresAt(Date.now() + (Number(data.expiresInSeconds) || 600) * 1000);
      setResendAt(Date.now() + (Number(data.resendAfterSeconds) || 60) * 1000);
      setNow(Date.now());
      setStep('otp');
    } catch (requestError) {
      if (requestError.code === 'OTP_COOLDOWN' && requestError.data?.retryAfterSeconds) {
        setResendAt(Date.now() + Number(requestError.data.retryAfterSeconds) * 1000);
        setNow(Date.now());
        setStep('otp');
        setInfo('A code was already sent to this address. You can request another one when the timer ends.');
      } else {
        setError(requestError.message || 'Could not send the code. Please try again.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestSubmit = (event) => {
    event.preventDefault();
    requestOtp('request');
  };

  const handleVerify = async (event) => {
    event.preventDefault();
    if (otp.length !== 6) {
      setError('Enter all 6 digits from your email.');
      return;
    }

    setError('');
    setInfo('');
    setBusyAction('verify');

    try {
      const data = await api('/api/auth/verify-otp', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), otp, name: name.trim() || undefined },
      });
      login(data.user);
    } catch (verifyError) {
      setError(verifyError.message || 'Could not verify that code. Please try again.');
      if (verifyError.code === 'OTP_EXPIRED') setExpiresAt(0);
    } finally {
      setBusyAction(null);
    }
  };

  const handleResend = () => {
    if (resendLeft > 0 || busy) return;
    requestOtp('resend');
  };

  const changeEmail = () => {
    setStep('email');
    setOtp('');
    setError('');
    setInfo('');
    setDevOtp('');
    setExpiresAt(null);
    setResendAt(0);
  };

  return (
    <div className="auth-page">
      <section className="auth-showcase" aria-label="About Cove">
        <div className="showcase-top">
          <Logo light />
          <span className="showcase-pill">
            <ShieldCheck size={14} aria-hidden="true" />
            Private by design
          </span>
        </div>

        <div className="showcase-copy">
          <p className="eyebrow eyebrow-light">Video calls, without the fuss</p>
          <h1>Good conversations start with a simple hello.</h1>
          <p className="showcase-sub">
            Sign in with your email, call anyone you know, and pick up right where you left off.
          </p>
        </div>

        <div className="showcase-call" aria-hidden="true">
          <div className="showcase-call-top">
            <span className="showcase-live">
              <span className="live-dot" />
              Live call
            </span>
            <span className="showcase-time">04:18</span>
          </div>
          <div className="showcase-tiles">
            <div className="showcase-tile tile-a">
              <Avatar person={{ name: 'Maya Kapoor', email: 'maya@example.com' }} size="xl" />
              <span>Maya</span>
            </div>
            <div className="showcase-tile tile-b">
              <Avatar person={{ name: 'Arjun Rao', email: 'arjun@example.com' }} size="lg" />
              <span>You</span>
            </div>
          </div>
          <div className="showcase-controls">
            <span />
            <span />
            <span />
            <span className="is-danger" />
          </div>
        </div>

        <ul className="showcase-points">
          <li>
            <CheckCircle2 size={17} aria-hidden="true" />
            Call any verified email in one click
          </li>
          <li>
            <Lock size={17} aria-hidden="true" />
            Encrypted peer-to-peer video
          </li>
          <li>
            <Clock size={17} aria-hidden="true" />
            Recent calls and known emails, always in reach
          </li>
        </ul>
      </section>

      <section className="auth-panel">
        <div className="auth-mobile-brand">
          <Logo />
          <ThemeToggle />
        </div>

        <div className="auth-card">
          {step === 'email' ? (
            <>
              <div className="auth-head">
                <span className="auth-icon">
                  <Video size={20} aria-hidden="true" />
                </span>
                <p className="eyebrow">Welcome to Cove</p>
                <h2>Sign in with your email</h2>
                <p className="auth-lead">We’ll send a 6-digit code. No passwords to remember.</p>
              </div>

              <form className="auth-form" onSubmit={handleRequestSubmit} noValidate>
                <label className="field">
                  <span className="field-label">Email address</span>
                  <span className="input-with-icon">
                    <Mail size={17} aria-hidden="true" />
                    <input
                      className="input"
                      type="email"
                      name="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      aria-invalid={Boolean(error)}
                      autoFocus
                      required
                    />
                  </span>
                </label>

                <label className="field">
                  <span className="field-label">
                    Your name <span className="optional">optional</span>
                  </span>
                  <span className="input-with-icon">
                    <User size={17} aria-hidden="true" />
                    <input
                      className="input"
                      type="text"
                      name="name"
                      autoComplete="name"
                      placeholder="How should we greet you?"
                      maxLength={80}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </span>
                </label>

                {error && (
                  <div className="inline-alert inline-alert-error" role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
                  {busyAction === 'request' ? (
                    <Loader2 size={18} className="spin" aria-hidden="true" />
                  ) : (
                    <Mail size={18} aria-hidden="true" />
                  )}
                  {busyAction === 'request' ? 'Sending code…' : 'Continue with email'}
                  {!busy && <ArrowRight size={18} aria-hidden="true" className="btn-trailing" />}
                </button>
              </form>

              <p className="auth-terms">
                We only use your email to verify your account and let people you know reach you on Cove.
              </p>
            </>
          ) : (
            <>
              <button type="button" className="back-link" onClick={changeEmail} disabled={busy}>
                <ChevronLeft size={16} aria-hidden="true" />
                {email}
              </button>

              <div className="auth-head">
                <span className="auth-icon">
                  <KeyRound size={20} aria-hidden="true" />
                </span>
                <p className="eyebrow">Check your inbox</p>
                <h2>Enter your 6-digit code</h2>
                <p className="auth-lead">
                  We sent a code to <strong>{email}</strong>.
                  {expiryLeft !== null && !expired && <> It expires in {formatClock(expiryLeft)}.</>}
                  {expired && <> That code has expired — resend it below.</>}
                </p>
              </div>

              <form className="auth-form" onSubmit={handleVerify} noValidate>
                <OtpInput value={otp} onChange={setOtp} disabled={busy} />

                {devOtp && (
                  <div className="dev-otp" role="status">
                    <div>
                      <p className="dev-otp-title">Local development mode</p>
                      <p className="dev-otp-text">
                        Email isn’t configured, so your code is <strong>{devOtp}</strong>.
                      </p>
                    </div>
                    <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOtp(devOtp)}>
                      Autofill
                    </button>
                  </div>
                )}

                {info && !error && <p className="form-note">{info}</p>}

                {error && (
                  <div className="inline-alert inline-alert-error" role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-primary btn-lg btn-block"
                  disabled={busy || otp.length !== 6}
                >
                  {busyAction === 'verify' ? (
                    <Loader2 size={18} className="spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck size={18} aria-hidden="true" />
                  )}
                  {busyAction === 'verify' ? 'Verifying…' : 'Verify and continue'}
                  {!busy && <ArrowRight size={18} aria-hidden="true" className="btn-trailing" />}
                </button>

                <div className="otp-resend">
                  <span>Didn’t get it?</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={handleResend}
                    disabled={busy || resendLeft > 0}
                  >
                    {busyAction === 'resend'
                      ? 'Sending…'
                      : resendLeft > 0
                        ? `Resend in ${resendLeft}s`
                        : 'Resend code'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        <div className="auth-footer">
          <span>© {new Date().getFullYear()} Cove</span>
          <span>Private video calls</span>
        </div>
      </section>
    </div>
  );
}
