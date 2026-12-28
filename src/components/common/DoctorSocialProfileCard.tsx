import React from 'react';
import { ExternalLink, Globe, Link2 } from 'lucide-react';
import { apiUrl } from '../../lib/apiConfig';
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

function formatWebsiteLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '') + (parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return url.replace(/^https?:\/\//i, '');
  }
}

function formatCompactCount(n: number): string {
  return n.toLocaleString('en-IN');
}

export const DoctorSocialProfileCard: React.FC<DoctorSocialProfileCardProps> = ({
  doctor,
  doctorName,
  avatarUrl,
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
  const websiteUrl = resolveHref('website_url');
  const linkedinUrl = resolveHref('linkedin_url');
  const youtubeUrl = resolveHref('youtube_url');

  const displayName = (doctor.instagram_display_name || '').trim() || null;
  const igBio = (doctor.instagram_bio || '').trim() || null;
  const hasFollowers =
    doctor.instagram_followers_count !== null &&
    doctor.instagram_followers_count !== undefined &&
    !Number.isNaN(Number(doctor.instagram_followers_count));
  const hasFollowing =
    doctor.instagram_following_count !== null &&
    doctor.instagram_following_count !== undefined &&
    !Number.isNaN(Number(doctor.instagram_following_count));

  const hasInstagramBlock = Boolean(igUsername || igUrl || displayName || igBio || hasFollowers || hasFollowing);
  const hasAnySocial = Boolean(hasInstagramBlock || fbUrl || xUrl || websiteUrl || linkedinUrl || youtubeUrl);

  if (!hasAnySocial) return null;

  const socialCards: Array<{
    key: string;
    label: string;
    sublabel: string;
    href: string;
    icon: React.ReactNode;
  }> = [];

  if (igUrl) {
    socialCards.push({
      key: 'instagram',
      label: 'Instagram',
      sublabel: igUsername ? `@${igUsername}` : 'View Profile',
      href: igUrl,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      ),
    });
  }

  if (fbUrl) {
    socialCards.push({
      key: 'facebook',
      label: 'Facebook',
      sublabel: 'View Page',
      href: fbUrl,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
        </svg>
      ),
    });
  }

  if (xUrl) {
    socialCards.push({
      key: 'x',
      label: 'X (Twitter)',
      sublabel: 'View Profile',
      href: xUrl,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      ),
    });
  }

  if (websiteUrl) {
    socialCards.push({
      key: 'website',
      label: 'Website',
      sublabel: formatWebsiteLabel(websiteUrl),
      href: websiteUrl,
      icon: <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />,
    });
  }

  if (linkedinUrl) {
    socialCards.push({
      key: 'linkedin',
      label: 'LinkedIn',
      sublabel: 'View Profile',
      href: linkedinUrl,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
        </svg>
      ),
    });
  }

  if (youtubeUrl) {
    socialCards.push({
      key: 'youtube',
      label: 'YouTube',
      sublabel: 'Watch Channel',
      href: youtubeUrl,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      ),
    });
  }

  return (
    <section
      aria-label="Social Media Profile"
      className={`bg-white border border-ink-divider rounded-2xl p-5 sm:p-6 shadow-xs space-y-4 ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.08em] text-ink-muted">
          Social Media Profile
        </h2>
      </div>

      {/* Instagram-style Bio Header (shown when Instagram handle/bio/display name/counts exist) */}
      {hasInstagramBlock && (
        <div className="p-4 sm:p-5 rounded-xl bg-canvas border border-ink-divider flex flex-col sm:flex-row sm:items-start gap-4">
          {avatarUrl ? (
            <img
              src={apiUrl(avatarUrl)}
              alt={displayName || doctorName || 'Doctor profile'}
              className="w-14 h-14 rounded-full object-cover border border-ink-divider bg-white shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-accent-soft border border-accent-border text-accent font-semibold text-base flex items-center justify-center shrink-0">
              {(displayName || doctorName || 'DR').slice(0, 2).toUpperCase()}
            </div>
          )}

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {igUsername && igUrl ? (
                <a
                  href={igUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-base font-semibold text-ink hover:text-accent hover:underline inline-flex items-center gap-1.5"
                >
                  <span>@{igUsername}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                </a>
              ) : igUrl ? (
                <a
                  href={igUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-base font-semibold text-ink hover:text-accent hover:underline inline-flex items-center gap-1.5"
                >
                  <span>Instagram Profile</span>
                  <ExternalLink className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                </a>
              ) : null}
            </div>

            {(hasFollowers || hasFollowing) && (
              <div className="flex flex-wrap items-center gap-4 text-sm text-ink-body">
                {hasFollowers && (
                  <span>
                    <strong className="font-semibold text-ink tabular-nums">
                      {formatCompactCount(Number(doctor.instagram_followers_count))}
                    </strong>{' '}
                    followers
                  </span>
                )}
                {hasFollowing && (
                  <span>
                    <strong className="font-semibold text-ink tabular-nums">
                      {formatCompactCount(Number(doctor.instagram_following_count))}
                    </strong>{' '}
                    following
                  </span>
                )}
              </div>
            )}

            {displayName && (
              <p className="text-sm font-semibold text-ink">{displayName}</p>
            )}

            {igBio && (
              <p className="text-sm text-ink-body leading-relaxed whitespace-pre-line break-words">
                {igBio}
              </p>
            )}

            {websiteUrl && (
              <div className="pt-0.5">
                <a
                  href={websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline break-all"
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{formatWebsiteLabel(websiteUrl)}</span>
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Clickable Social Profile Cards (Instagram / Facebook / X / Website / etc.) */}
      {socialCards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {socialCards.map((card) => (
            <a
              key={card.key}
              href={card.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-ink-divider bg-white hover:border-accent/40 hover:bg-canvas transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent border border-accent-border/60 flex items-center justify-center shrink-0 group-hover:bg-accent group-hover:text-white transition-colors">
                  {card.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink leading-tight">{card.label}</p>
                  <p className="text-xs text-ink-muted truncate mt-0.5">{card.sublabel}</p>
                </div>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-ink-muted group-hover:text-accent shrink-0" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </section>
  );
};
