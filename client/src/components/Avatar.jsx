import { avatarTone, getInitials } from '../lib/format.js';

export default function Avatar({ person, size = 'md', showStatus = false, online = false, className = '' }) {
  const tone = avatarTone(person?.email || '');
  return (
    <span
      className={`avatar avatar-${size} avatar-tone-${tone} ${className}`}
      aria-hidden="true"
    >
      <span className="avatar-initials">{getInitials(person)}</span>
      {showStatus && <span className={`avatar-status ${online ? 'is-online' : ''}`} />}
    </span>
  );
}
