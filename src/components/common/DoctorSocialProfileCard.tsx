import React from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import {
  DOCTOR_SOCIAL_FIELD_DEFS,
  DoctorSocialLinkData,
  getSafeHttpsHref,
} from './DoctorSocialLinks';

export interface DoctorSocialProfileData extends DoctorSocialLinkData {
  instagram_username?: string | null;
  instagram_handle?: string | null;
  instagram_display_name?: string | null;
  instagram_followers_count?: number | null;
  instagram_following_count?: number | null;
  instagram_bio?: string | null;
}

interface DoctorSocialProfileCardProps {
  doctor: DoctorSocialProfileData;
  doctorName?: string;
  avatarUrl?: string | null;
  className?: string;
}

function cleanHandle(raw?: string | null): string | null {
  const s = String(raw || '').trim().replace(/^@+/, '');
  return s || null;
}

function extractHandleFromUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    if (!seg) return null;
    return seg.replace(/^@+/, '');
  } catch {
    return null;
  }
}

function formatWebsiteLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return url.replace(/^https?:\/\//i, '');
  }
}

function formatCount(n: number): string {
  return n.toLocaleString('en-IN');
}

function getShortDoctorTitle(name?: string): string {
  const cleaned = String(name || '').trim();
  if (!cleaned) return 'Doctor';
  const parts = cleaned.split(/\s+/);
  if (parts[0].toLowerCase().startsWith('dr') && parts.length >= 2) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0];
}

export const DoctorSocialProfileCard: React.FC<DoctorSocialProfileCardProps> = ({
  doctor,
  doctorName,
  className = '',
}) => {
  const resolveHref = (
    key: 'linkedin_url' | 'instagram_url' | 'facebook_url' | 'x_url' | 'youtube_url' | 'website_url'
  ): string | null => {
    const def = DOCTOR_SOCIAL_FIELD_DEFS.find((d) => d.key === key);
    const sl = doctor.social_links || {};
    const raw =
      doctor[key] ||
      (def ? sl[def.slKey] : undefined) ||
      (key === 'x_url' ? sl.twitter : undefined);
    return getSafeHttpsHref(raw);
  };

  const igUsername = cleanHandle(doctor.instagram_username || doctor.instagram_handle);
  const igUrl =
    resolveHref('instagram_url') ||
    (igUsername ? `https://www.instagram.com/${encodeURIComponent(igUsername)}` : null);
  const fbUrl = resolveHref('facebook_url');
  const xUrl = resolveHref('x_url');
  const linkedinUrl = resolveHref('linkedin_url');
  const youtubeUrl = resolveHref('youtube_url');
  const websiteUrl = resolveHref('website_url');

  const hasFollowers =
    doctor.instagram_followers_count !== null &&
    doctor.instagram_followers_count !== undefined &&
    !Number.isNaN(Number(doctor.instagram_followers_count));
  const hasFollowing =
    doctor.instagram_following_count !== null &&
    doctor.instagram_following_count !== undefined &&
    !Number.isNaN(Number(doctor.instagram_following_count));

  const igMeta = hasFollowers
    ? `${formatCount(Number(doctor.instagram_followers_count))} followers`
    : hasFollowing
    ? `${formatCount(Number(doctor.instagram_following_count))} following`
    : null;

  const tiles: Array<{
    key: string;
    title: string;
    meta?: string | null;
    href: string;
    icon: React.ReactNode;
  }> = [];

  if (igUrl) {
    tiles.push({
      key: 'instagram',
      title: igUsername ? `@${igUsername}` : doctor.instagram_display_name || 'Instagram',
      meta: igMeta,
      href: igUrl,
      icon: (
        <span className="w-8 h-8 rounded-lg bg-pastel-rose border border-ink-divider/70 text-ink flex items-center justify-center shrink-0">
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
            <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
          </svg>
        </span>
      ),
    });
  }

  if (fbUrl) {
    const fbHandle = extractHandleFromUrl(fbUrl);
    tiles.push({
      key: 'facebook',
      title: fbHandle ? fbHandle : 'Facebook',
      meta: 'Facebook',
      href: fbUrl,
      icon: (
        <span className="w-8 h-8 rounded-lg bg-pastel-sky border border-accent-border/60 text-accent flex items-center justify-center shrink-0">
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
          </svg>
        </span>
      ),
    });
  }

  if (xUrl) {
    const xHandle = extractHandleFromUrl(xUrl);
    tiles.push({
      key: 'x',
      title: xHandle ? `@${xHandle}` : 'X (Twitter)',
      meta: 'X (Twitter)',
      href: xUrl,
      icon: (
        <span className="w-8 h-8 rounded-lg bg-canvas-subtle border border-ink-border text-ink flex items-center justify-center shrink-0">
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
        </span>
      ),
    });
  }

  if (linkedinUrl) {
    const liHandle = extractHandleFromUrl(linkedinUrl);
    tiles.push({
      key: 'linkedin',
      title: liHandle ? liHandle : 'LinkedIn',
      meta: 'LinkedIn',
      href: linkedinUrl,
      icon: (
        <span className="w-8 h-8 rounded-lg bg-accent-soft border border-accent-border text-accent flex items-center justify-center shrink-0">
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
          </svg>
        </span>
      ),
    });
  }

  if (youtubeUrl) {
    const ytHandle = extractHandleFromUrl(youtubeUrl);
    tiles.push({
      key: 'youtube',
      title: ytHandle ? ytHandle : 'YouTube',
      meta: 'YouTube',
      href: youtubeUrl,
      icon: (
        <span className="w-8 h-8 rounded-lg bg-pastel-rose border border-ink-divider/70 text-status-dangerInk flex items-center justify-center shrink-0">
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
          </svg>
        </span>
      ),
    });
  }

  if (websiteUrl) {
    tiles.push({
      key: 'website',
      title: formatWebsiteLabel(websiteUrl),
      meta: 'Website',
      href: websiteUrl,
      icon: (
        <span className="w-8 h-8 rounded-lg bg-pastel-indigo border border-accent-border/60 text-accent flex items-center justify-center shrink-0">
          <Globe className="w-4 h-4" aria-hidden="true" />
        </span>
      ),
    });
  }

  if (tiles.length === 0) return null;

  return (
    <section
      aria-label={`Connect with ${getShortDoctorTitle(doctorName)}`}
      className={`bg-white border border-ink-divider rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 shadow-xs ${className}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-3.5 lg:gap-5">
        <div className="shrink-0 lg:pr-5 lg:border-r lg:border-ink-divider">
          <h2 className="text-sm font-semibold text-ink whitespace-nowrap">
            Connect with {getShortDoctorTitle(doctorName)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          {tiles.map((tile) => (
            <a
              key={tile.key}
              href={tile.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border border-ink-divider bg-canvas/50 hover:bg-white hover:border-accent/40 hover:shadow-subtle transition-all min-w-0 max-w-full"
            >
              {tile.icon}
              <div className="min-w-0 leading-tight">
                <p className="text-[13px] font-semibold text-ink truncate max-w-[160px]">
                  {tile.title}
                </p>
                {tile.meta && (
                  <p className="text-[11px] text-ink-muted truncate mt-0.5">{tile.meta}</p>
                )}
              </div>
              <ExternalLink
                className="w-3.5 h-3.5 text-ink-muted group-hover:text-accent shrink-0 ml-1"
                aria-hidden="true"
              />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
};
