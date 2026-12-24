import { Video } from 'lucide-react';

export default function Logo({ light = false, compact = false }) {
  return (
    <div className={`brand ${light ? 'brand-light' : ''}`} aria-label="Cove">
      <span className="brand-mark" aria-hidden="true">
        <Video size={18} strokeWidth={2.4} />
      </span>
      {!compact && <span className="brand-word">Cove</span>}
    </div>
  );
}
