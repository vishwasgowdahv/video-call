export function displayName(person) {
  if (!person) return 'Someone';
  const name = String(person.name || '').trim();
  if (name) return name;
  const local = String(person.email || 'someone').split('@')[0];
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function secondaryLabel(person) {
  if (!person) return '';
  return person.name ? person.email : '';
}

export function getInitials(person) {
  const name = String(person?.name || '').trim();
  if (name) {
    const words = name.split(/\s+/).filter(Boolean);
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  }
  return String(person?.email || '?').charAt(0).toUpperCase();
}

export function avatarTone(email = '') {
  let hash = 0;
  for (let i = 0; i < email.length; i += 1) {
    hash = (hash * 31 + email.charCodeAt(i)) >>> 0;
  }
  return hash % 6;
}

export function firstName(user) {
  const name = String(user?.name || '').trim();
  if (name) return name.split(/\s+/)[0];
  return displayName(user);
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Good night';
}

export function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatCallTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  const now = new Date();
  const dayDiff = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (dayDiff === 0) return `Today, ${time}`;
  if (dayDiff === 1) return `Yesterday, ${time}`;

  const sameYear = date.getFullYear() === now.getFullYear();
  const day = date.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `${day}, ${time}`;
}

export function callStatusMeta(call) {
  switch (call?.status) {
    case 'ringing':
      return { label: 'Ringing', tone: 'info' };
    case 'accepted':
      return { label: 'In progress', tone: 'success' };
    case 'ended':
      return { label: 'Completed', tone: 'success' };
    case 'rejected':
      return { label: 'Declined', tone: 'danger' };
    case 'missed':
      return call.direction === 'outgoing'
        ? { label: 'No answer', tone: 'warning' }
        : { label: 'Missed', tone: 'warning' };
    case 'cancelled':
      return call.direction === 'incoming'
        ? { label: 'Missed', tone: 'warning' }
        : { label: 'Cancelled', tone: 'muted' };
    case 'failed':
      return { label: 'Failed', tone: 'danger' };
    default:
      return { label: 'Call', tone: 'muted' };
  }
}

export function formatDurationForHistory(call) {
  if (call?.status === 'ended' || call?.status === 'accepted') {
    return formatClock(call.durationSeconds);
  }
  return '—';
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}
