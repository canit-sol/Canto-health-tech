import React, { useEffect, useState } from 'react';
import { ExternalLink, Minus, X } from 'lucide-react';
import { apiUrl } from '../../lib/apiConfig';

const RESERVED_IG_SEGMENTS = new Set([
  'p',
  'reel',
  'reels',
  'stories',
  'explore',
  'tv',
  'accounts',
  'direct',
]);

export function extractInstagramHandle(instagramUrl?: string | null): string | null {
  if (!instagramUrl) return null;
  const raw = String(instagramUrl).trim();
  if (!raw.toLowerCase().startsWith('https://')) return null;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'instagram.com' && host !== 'www.instagram.com' && host !== 'm.instagram.com') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (!cleanPath) return null;
    const firstSeg = cleanPath.split('/')[0].replace(/^@+/, '').trim();
    if (!firstSeg || RESERVED_IG_SEGMENTS.has(firstSeg.toLowerCase())) {
      return null;
    }
    return firstSeg;
  } catch {
    return null;
  }
}

export function getInstagramPipBio(instagramBio?: string | null, clinicalBio?: string | null): string | null {
  const explicit = (instagramBio || '').trim();
  if (explicit) return explicit;
  const fallback = (clinicalBio || '').trim();
  if (!fallback) return null;
  const firstLine = fallback.split(/\r?\n/)[0]?.trim() || '';
  if (!firstLine) return null;
  return firstLine.length > 150 ? `${firstLine.slice(0, 147)}...` : firstLine;
}

const InstagramBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

export interface DoctorInstagramPipProps {
  photo?: string | null;
  name: string;
  handle?: string | null;
  bio?: string | null;
  sessionKey?: string;
}

export const DoctorInstagramPip: React.FC<DoctorInstagramPipProps> = ({
  photo,
  name,
  handle,
  bio,
  sessionKey,
}) => {
  const cleanHandle = (handle || '').replace(/^@+/, '').trim();
  const storageKey = `canto_ig_pip_closed_${sessionKey || cleanHandle || 'default'}`;

  const [isClosed, setIsClosed] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !cleanHandle) return false;
    try {
      return window.sessionStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [isMinimised, setIsMinimised] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !cleanHandle) {
      setIsClosed(false);
      return;
    }
    try {
      setIsClosed(window.sessionStorage.getItem(storageKey) === '1');
    } catch {
      setIsClosed(false);
    }
  }, [storageKey, cleanHandle]);

  const handleClose = () => {
    setIsClosed(true);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(storageKey, '1');
      } catch {
        // Ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (!cleanHandle || isClosed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cleanHandle, isClosed, storageKey]);

  if (!cleanHandle || isClosed) return null;

  const initials = (name || 'DR')
    .replace(/^Dr\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const profileUrl = `https://instagram.com/${encodeURIComponent(cleanHandle)}`;
  const cleanBio = (bio || '').trim();

  if (isMinimised) {
    return (
      <div className="fixed bottom-4 right-4 z-40 font-sans">
        <button
          type="button"
          onClick={() => setIsMinimised(false)}
          aria-label={`Open Instagram profile card for @${cleanHandle}`}
          className="inline-flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full bg-white border border-ink-divider shadow-elevated hover:border-accent transition-all motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-accent"
        >
          {photo ? (
            <img
              src={apiUrl(photo)}
              alt={name}
              className="w-8 h-8 rounded-full object-cover border border-ink-divider shrink-0"
            />
          ) : (
            <span className="w-8 h-8 rounded-full bg-accent text-white text-sm font-semibold flex items-center justify-center shrink-0">
              {initials || 'IG'}
            </span>
          )}
          <span className="text-sm font-semibold text-ink">@{cleanHandle}</span>
          <InstagramBrandIcon className="w-4 h-4 text-accent shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label={`Instagram profile for ${name}`}
      className="fixed bottom-4 right-4 z-40 w-[300px] max-w-[calc(100vw-24px)] bg-white border border-ink-divider rounded-2xl shadow-elevated p-4 font-sans space-y-3 transition-transform duration-200 motion-safe:translate-y-0 motion-reduce:transition-none"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          {photo ? (
            <img
              src={apiUrl(photo)}
              alt={name}
              className="w-11 h-11 rounded-full object-cover border border-ink-divider shrink-0"
            />
          ) : (
            <div
              className="w-11 h-11 rounded-full bg-accent text-white text-sm font-semibold flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              {initials || 'IG'}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink truncate">{name}</div>
            <div className="inline-flex items-center gap-1 text-sm font-medium text-accent truncate">
              <InstagramBrandIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">@{cleanHandle}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsMinimised(true)}
            aria-label="Minimise Instagram card"
            title="Minimise"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-canvas transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <Minus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Instagram card"
            title="Close"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-canvas transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {cleanBio && (
        <p className="text-sm text-ink-body leading-relaxed line-clamp-3">
          {cleanBio}
        </p>
      )}

      <a
        href={profileUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`View @${cleanHandle} on Instagram (opens in new tab)`}
        className="w-full py-2.5 px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-accent"
      >
        <InstagramBrandIcon className="w-4 h-4 shrink-0" />
        <span>View on Instagram</span>
        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" aria-hidden="true" />
      </a>
    </aside>
  );
};
