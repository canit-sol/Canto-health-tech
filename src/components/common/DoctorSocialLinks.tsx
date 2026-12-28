import React from 'react';
import { Globe } from 'lucide-react';

export interface DoctorSocialLinkData {
  linkedin_url?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  x_url?: string | null;
  youtube_url?: string | null;
  website_url?: string | null;
  social_links?: Record<string, string | undefined> | null;
}

export interface DoctorSocialFieldDef {
  key: 'linkedin_url' | 'instagram_url' | 'facebook_url' | 'x_url' | 'youtube_url' | 'website_url';
  slKey: string;
  label: string;
  placeholder: string;
}

export const DOCTOR_SOCIAL_FIELD_DEFS: DoctorSocialFieldDef[] = [
  {
    key: 'linkedin_url',
    slKey: 'linkedin',
    label: 'LinkedIn',
    placeholder: 'https://www.linkedin.com/in/dr-ananya-sharma',
  },
  {
    key: 'instagram_url',
    slKey: 'instagram',
    label: 'Instagram',
    placeholder: 'https://www.instagram.com/drananyasharma',
  },
  {
    key: 'facebook_url',
    slKey: 'facebook',
    label: 'Facebook',
    placeholder: 'https://www.facebook.com/drananyasharma',
  },
  {
    key: 'x_url',
    slKey: 'x',
    label: 'X (Twitter)',
    placeholder: 'https://x.com/drananyasharma',
  },
  {
    key: 'youtube_url',
    slKey: 'youtube',
    label: 'YouTube',
    placeholder: 'https://www.youtube.com/@drananyasharma',
  },
  {
    key: 'website_url',
    slKey: 'website',
    label: 'Website',
    placeholder: 'https://drananyasharma.in',
  },
];

export function validateHttpsSocialUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!trimmed.toLowerCase().startsWith('https://') || trimmed.length <= 8 || /[\s<>'"]/.test(trimmed)) {
    return 'Must start with https:// (or leave blank).';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return 'Must start with https:// (or leave blank).';
    }
  } catch {
    return 'Enter a valid https:// URL.';
  }
  return null;
}

export function getSafeHttpsHref(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || !trimmed.toLowerCase().startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

const LinkedInLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
  </svg>
);

const InstagramLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

const FacebookLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4z" />
  </svg>
);

const YouTubeLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const XLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  linkedin_url: LinkedInLogoIcon,
  instagram_url: InstagramLogoIcon,
  facebook_url: FacebookLogoIcon,
  x_url: XLogoIcon,
  youtube_url: YouTubeLogoIcon,
  website_url: Globe,
};

export interface DoctorSocialLinksProps {
  doctor?: DoctorSocialLinkData | null;
  className?: string;
}

export const DoctorSocialLinks: React.FC<DoctorSocialLinksProps> = ({
  doctor,
  className = '',
}) => {
  if (!doctor) return null;

  const sl = doctor.social_links || {};
  const items = DOCTOR_SOCIAL_FIELD_DEFS.map((def) => {
    const raw =
      doctor[def.key] ||
      sl[def.slKey] ||
      (def.slKey === 'x' ? sl.twitter : undefined);
    const href = getSafeHttpsHref(raw);
    if (!href) return null;
    const Icon = ICON_MAP[def.key] || Globe;
    return { ...def, href, Icon };
  }).filter((item): item is NonNullable<typeof item> => Boolean(item));

  if (items.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {items.map(({ key, label, href, Icon }) => (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${label} profile`}
          title={label}
          onClick={(e) => e.stopPropagation()}
          className="w-9 h-9 rounded-full border border-ink-border bg-white text-ink-icon hover:bg-accent hover:text-white hover:border-accent flex items-center justify-center transition-colors focus:outline-none focus:ring-2 focus:ring-accent/40 shrink-0"
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </a>
      ))}
    </div>
  );
};
