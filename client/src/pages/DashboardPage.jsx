import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import Avatar from '../components/Avatar.jsx';
import DeviceSettingsDialog from '../components/DeviceSettingsDialog.jsx';
import Logo from '../components/Logo.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useCall } from '../context/CallContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import {
  callStatusMeta,
  displayName,
  firstName,
  formatCallTime,
  formatDurationForHistory,
  greeting,
  isValidEmail,
} from '../lib/format.js';

function sortContacts(list) {
  return [...list].sort((a, b) => {
    const left = (a.name || a.email).toLowerCase();
    const right = (b.name || b.email).toLowerCase();
    return left.localeCompare(right) || a.email.localeCompare(b.email);
  });
}

function EmptyState({ icon: Icon, title, text }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={22} aria-hidden="true" />
      </span>
      <p className="empty-title">{title}</p>
      <p className="empty-text">{text}</p>
    </div>
  );
}

function RowSkeleton({ rows = 3, avatar = true }) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div className="skeleton-row" key={index}>
          {avatar && <span className="skeleton skeleton-avatar" />}
          <div className="skeleton-lines">
            <span className="skeleton skeleton-line skeleton-line-long" />
            <span className="skeleton skeleton-line skeleton-line-short" />
          </div>
          <span className="skeleton skeleton-pill" />
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const { user, logout } = useAuth();
  const { startCall, startingCall, callsVersion, onlineUserIds, socketConnected } = useCall();
  const { toast } = useToast();

  const [calls, setCalls] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const hasLoadedRef = useRef(false);

  const [callEmail, setCallEmail] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [adding, setAdding] = useState(false);
  const [contactError, setContactError] = useState('');
  const [removingId, setRemovingId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const firstLoad = !hasLoadedRef.current;
    if (firstLoad) setLoading(true);
    else setRefreshing(true);

    Promise.all([
      api('/api/calls', { signal: controller.signal }),
      api('/api/contacts', { signal: controller.signal }),
    ])
      .then(([callsData, contactsData]) => {
        setCalls(callsData.calls || []);
        setContacts(sortContacts(contactsData.contacts || []));
        setLoadError('');
      })
      .catch((error) => {
        if (error?.name === 'AbortError' || error?.status === 401) return;
        setLoadError(error.message || 'Could not load your dashboard. Please try again.');
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        hasLoadedRef.current = true;
        setLoading(false);
        setRefreshing(false);
      });

    return () => controller.abort();
  }, [user.id, callsVersion, reloadKey]);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const handleCall = useCallback(
    async (rawEmail) => {
      const target = String(rawEmail || '').trim();
      if (!target) {
        toast('Enter an email address to call.', 'error');
        return;
      }
      const started = await startCall(target);
      if (started) {
        setCallEmail('');
        setAddOpen(false);
      }
    },
    [startCall, toast],
  );

  const handleCallSubmit = (event) => {
    event.preventDefault();
    handleCall(callEmail);
  };

  const handleAddContact = async (event) => {
    event.preventDefault();
    setContactError('');

    const email = newContactEmail.trim().toLowerCase();
    if (!isValidEmail(email)) {
      setContactError('Enter a valid email address, like friend@example.com.');
      return;
    }
    if (email === user.email) {
      setContactError('That’s your own email address.');
      return;
    }

    setAdding(true);
    try {
      const data = await api('/api/contacts', {
        method: 'POST',
        body: { email, name: newContactName.trim() || undefined },
      });
      setContacts((previous) =>
        sortContacts([...previous.filter((contact) => contact.email !== data.contact.email), data.contact]),
      );
      setNewContactEmail('');
      setNewContactName('');
      setContactError('');
      setAddOpen(false);
      toast('Added to your known emails.', 'success');
    } catch (error) {
      setContactError(error.message || 'Could not add that email. Please try again.');
    } finally {
      setAdding(false);
    }
  };

  const handleRemoveContact = async (contact) => {
    setRemovingId(contact.id);
    try {
      await api(`/api/contacts/${contact.id}`, { method: 'DELETE' });
      setContacts((previous) => previous.filter((item) => item.id !== contact.id));
      toast('Removed from known emails.', 'default');
    } catch (error) {
      if (error?.status !== 401) toast(error.message || 'Could not remove that email.', 'error');
    } finally {
      setRemovingId(null);
    }
  };

  const currentUserOnline = socketConnected;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Logo />

          <div className="topbar-actions">
            <span
              className={`connection-pill ${currentUserOnline ? 'is-online' : ''}`}
              title={currentUserOnline ? 'Connected to the call service' : 'Connecting to the call service'}
            >
              <span className="status-dot" aria-hidden="true" />
              {currentUserOnline ? 'Ready' : 'Connecting…'}
            </span>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="Camera and microphone settings"
              title="Camera & microphone"
            >
              <Settings size={18} aria-hidden="true" />
            </button>
            <ThemeToggle />

            <div className="user-chip">
              <Avatar person={user} size="sm" />
              <div className="user-chip-text">
                <span className="user-chip-name">{displayName(user)}</span>
                <span className="user-chip-email">{user.email}</span>
              </div>
            </div>

            <button type="button" className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out">
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="dashboard">
        <section className="welcome">
          <div>
            <p className="eyebrow">
              {greeting()}, {firstName(user)}
            </p>
            <h1>Who would you like to talk to?</h1>
            <p className="welcome-sub">Start a video call by email, or pick someone from your known emails.</p>
          </div>
          <div className="welcome-badges">
            <span className="badge badge-success">
              <ShieldCheck size={14} aria-hidden="true" />
              Email verified
            </span>
            <span className="badge badge-muted">
              <Lock size={13} aria-hidden="true" />
              Peer-to-peer video
            </span>
          </div>
        </section>

        {loadError && (
          <div className="inline-alert inline-alert-error dashboard-alert" role="alert">
            <AlertCircle size={17} aria-hidden="true" />
            <span>{loadError}</span>
            <button type="button" className="link-btn" onClick={refresh}>
              Try again
            </button>
          </div>
        )}

        <div className="dashboard-grid">
          <div className="dash-main">
            <section className="card start-card">
              <div className="start-card-head">
                <div>
                  <h2>Start a video call</h2>
                  <p>Enter the email your friend signed up with. We’ll ring them on Cove.</p>
                </div>
                <span className="start-card-icon" aria-hidden="true">
                  <Video size={20} />
                </span>
              </div>

              <form className="call-form" onSubmit={handleCallSubmit} noValidate>
                <label className="sr-only" htmlFor="call-email">
                  Email address to call
                </label>
                <div className="call-input-wrap">
                  <Mail size={18} aria-hidden="true" />
                  <input
                    id="call-email"
                    className="input call-input"
                    type="email"
                    name="callEmail"
                    inputMode="email"
                    autoComplete="off"
                    placeholder="friend@example.com"
                    value={callEmail}
                    onChange={(event) => setCallEmail(event.target.value)}
                    disabled={startingCall}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary btn-lg call-submit"
                  disabled={startingCall || !callEmail.trim()}
                >
                  {startingCall ? (
                    <Loader2 size={18} className="spin" aria-hidden="true" />
                  ) : (
                    <Video size={18} aria-hidden="true" />
                  )}
                  {startingCall ? 'Opening camera…' : 'Start call'}
                </button>
              </form>

              <p className="start-hint">
                <ShieldCheck size={14} aria-hidden="true" />
                Your camera and microphone turn on only after you press Start call.
              </p>
            </section>

            <section className="card calls-card">
              <div className="card-head">
                <div>
                  <h2>Recent calls</h2>
                  <p>{calls.length ? 'Your latest calls, newest first.' : 'Your call history will show up here.'}</p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={refresh}
                  disabled={refreshing || loading}
                  aria-label="Refresh recent calls"
                  title="Refresh"
                >
                  <RefreshCw size={17} className={refreshing ? 'spin' : ''} aria-hidden="true" />
                </button>
              </div>

              {loading ? (
                <RowSkeleton rows={3} />
              ) : calls.length === 0 ? (
                <EmptyState
                  icon={Phone}
                  title="No calls yet"
                  text="Once you call someone or answer a call, it will appear here with its status and duration."
                />
              ) : (
                <ul className="call-list">
                  <li className="call-row call-row-head" aria-hidden="true">
                    <span>Contact</span>
                    <span>Direction</span>
                    <span>Status</span>
                    <span>When</span>
                    <span>Duration</span>
                    <span />
                  </li>
                  {calls.map((call) => {
                    const meta = callStatusMeta(call);
                    const DirectionIcon = call.direction === 'outgoing' ? PhoneOutgoing : PhoneIncoming;
                    return (
                      <li className="call-row" key={call.id}>
                        <div className="call-contact">
                          <Avatar person={call.other} size="sm" />
                          <div className="call-contact-text">
                            <p className="call-contact-name">{displayName(call.other)}</p>
                            <p className="call-contact-email">{call.other.email}</p>
                          </div>
                        </div>

                        <div className="call-direction">
                          <DirectionIcon size={15} aria-hidden="true" />
                          <span>{call.direction === 'outgoing' ? 'Outgoing' : 'Incoming'}</span>
                        </div>

                        <div className="call-status-cell">
                          <span className={`badge badge-${meta.tone}`}>{meta.label}</span>
                        </div>

                        <div className="call-when">{formatCallTime(call.startedAt)}</div>
                        <div className="call-duration">{formatDurationForHistory(call)}</div>

                        <div className="call-action">
                          <button
                            type="button"
                            className="icon-btn icon-btn-primary"
                            onClick={() => handleCall(call.other.email)}
                            disabled={startingCall}
                            aria-label={`Call ${call.other.email}`}
                            title={`Call ${displayName(call.other)}`}
                          >
                            <Video size={17} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <aside className="dash-side">
            <section className="card contacts-card">
              <div className="card-head">
                <div>
                  <h2>Known emails</h2>
                  <p>
                    {contacts.length
                      ? `${contacts.length} ${contacts.length === 1 ? 'person' : 'people'} you can call`
                      : 'People you call will appear here.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setAddOpen((value) => !value);
                    setContactError('');
                  }}
                  aria-expanded={addOpen}
                >
                  <UserPlus size={16} aria-hidden="true" />
                  Add
                </button>
              </div>

              {addOpen && (
                <form className="add-contact-form" onSubmit={handleAddContact} noValidate>
                  <label className="field">
                    <span className="field-label">Email address</span>
                    <input
                      className="input"
                      type="email"
                      inputMode="email"
                      placeholder="friend@example.com"
                      value={newContactEmail}
                      onChange={(event) => setNewContactEmail(event.target.value)}
                      disabled={adding}
                      autoFocus
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">
                      Name <span className="optional">optional</span>
                    </span>
                    <input
                      className="input"
                      type="text"
                      placeholder="e.g. Priya"
                      maxLength={80}
                      value={newContactName}
                      onChange={(event) => setNewContactName(event.target.value)}
                      disabled={adding}
                    />
                  </label>

                  {contactError && (
                    <div className="inline-alert inline-alert-error" role="alert">
                      <AlertCircle size={15} aria-hidden="true" />
                      <span>{contactError}</span>
                    </div>
                  )}

                  <div className="add-contact-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setAddOpen(false);
                        setContactError('');
                      }}
                      disabled={adding}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={adding || !newContactEmail.trim()}>
                      {adding && <Loader2 size={15} className="spin" aria-hidden="true" />}
                      {adding ? 'Adding…' : 'Add email'}
                    </button>
                  </div>
                </form>
              )}

              {loading ? (
                <RowSkeleton rows={3} />
              ) : contacts.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No known emails yet"
                  text="Call someone or add an email here. They’ll show up for one-click calls."
                />
              ) : (
                <ul className="contact-list">
                  {contacts.map((contact) => {
                    const online = Boolean(contact.userId) && onlineUserIds.has(String(contact.userId));
                    const statusText = !contact.userId ? 'Not on Cove yet' : online ? 'Online' : 'Offline';
                    return (
                      <li className={`contact-row ${!contact.userId ? 'is-unavailable' : ''}`} key={contact.id}>
                        <Avatar person={contact} size="md" showStatus online={online} />
                        <div className="contact-info">
                          <p className="contact-name">{displayName(contact)}</p>
                          <p className="contact-email">{contact.email}</p>
                          <p className={`contact-status ${online ? 'is-online' : ''}`}>
                            <span className="status-dot" aria-hidden="true" />
                            {statusText}
                          </p>
                        </div>
                        <div className="contact-actions">
                          <button
                            type="button"
                            className="icon-btn icon-btn-primary"
                            onClick={() => handleCall(contact.email)}
                            disabled={!contact.userId || startingCall}
                            aria-label={`Call ${contact.email}`}
                            title={contact.userId ? 'Start a video call' : 'They need a Cove account first'}
                          >
                            <Video size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-ghost"
                            onClick={() => handleRemoveContact(contact)}
                            disabled={removingId === contact.id}
                            aria-label={`Remove ${contact.email} from known emails`}
                            title="Remove from known emails"
                          >
                            {removingId === contact.id ? (
                              <Loader2 size={16} className="spin" aria-hidden="true" />
                            ) : (
                              <X size={17} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>
        </div>
      </main>

      <footer className="app-footer">
        <span>Cove {__BUILD_STAMP__}</span>
        <span>Made for catching up</span>
      </footer>

      <DeviceSettingsDialog open={settingsOpen} onClose={closeSettings} />
    </div>
  );
}
