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
    return parsed.hostname.replace(/^www\./i, '') + (parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return url.replace(/^https?:\/\//i, '');
  }
}

function formatCount(n: number): string {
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

  const displayName = (doctor.instagram_display_name || '').trim() || doctorName || null;
  const igBio = (doctor.instagram_bio || '').trim() || null;
  const hasFollowers =
    doctor.instagram_followers_count !== null &&
    doctor.instagram_followers_count !== undefined &&
    !Number.isNaN(Number(doctor.instagram_followers_count));
  const hasFollowing =
    doctor.instagram_following_count !== null &&
    doctor.instagram_following_count !== undefined &&
    !Number.isNaN(Number(doctor.instagram_following_count));

  const initials = (displayName || doctorName || 'DR')
    .replace(/^Dr\.?\s+/i, '')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  type PipCard = {
    key: string;
    platform: string;
    handle: string;
    href: string;
    cta: string;
    displayName?: string | null;
    bio?: string | null;
    showCounts?: boolean;
    icon: React.ReactNode;
  };

  const pipCards: PipCard[] = [];

  if (igUrl) {
    pipCards.push({
      key: 'instagram',
      platform: 'Instagram',
      handle: igUsername ? `@${igUsername}` : 'Instagram',
      href: igUrl,
      cta: 'View on Instagram',
      displayName,
      bio: igBio,
      showCounts: hasFollowers || hasFollowing,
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
    const fbHandle = extractHandleFromUrl(fbUrl);
    pipCards.push({
      key: 'facebook',
      platform: 'Facebook',
      handle: fbHandle ? `@${fbHandle}` : 'Facebook Page',
      href: fbUrl,
      cta: 'View on Facebook',
      displayName: doctorName || null,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
        </svg>
      ),
    });
  }

  if (xUrl) {
    const xHandle = extractHandleFromUrl(xUrl);
    pipCards.push({
      key: 'x',
      platform: 'X (Twitter)',
      handle: xHandle ? `@${xHandle}` : 'X Profile',
      href: xUrl,
      cta: 'View on X',
      displayName: doctorName || null,
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      ),
    });
  }

  const extraLinks: Array<{ key: string; label: string; sub: string; href: string; icon: React.ReactNode }> = [];
  if (websiteUrl) {
    extraLinks.push({
      key: 'website',
      label: 'Website',
      sub: formatWebsiteLabel(websiteUrl),
      href: websiteUrl,
      icon: <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />,
    });
  }
  if (linkedinUrl) {
    extraLinks.push({
      key: 'linkedin',
      label: 'LinkedIn',
      sub: 'Professional Profile',
      href: linkedinUrl,
      icon: <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
    });
  }
  if (youtubeUrl) {
    extraLinks.push({
      key: 'youtube',
      label: 'YouTube',
      sub: 'Channel',
      href: youtubeUrl,
      icon: <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
    });
  }

  if (pipCards.length === 0 && extraLinks.length === 0) return null;

  const gridCols =
    pipCards.length === 1
      ? 'grid-cols-1 max-w-md'
      : pipCards.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <section
      aria-label="Social Media Profile"
      className={`bg-white border border-ink-divider rounded-2xl p-5 sm:p-6 shadow-xs space-y-4 ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-ink-muted">
          Connect &amp; Social Profiles
        </h2>
      </div>

      {/* Individual Picture-in-Picture style preview cards (Instagram / Facebook / X) */}
      {pipCards.length > 0 && (
        <div className={`grid ${gridCols} gap-3.5`}>
          {pipCards.map((card) => (
            <div
              key={card.key}
              className="rounded-2xl border border-ink-divider bg-canvas/70 overflow-hidden flex flex-col justify-between shadow-subtle hover:border-accent/40 transition-colors"
            >
              <div>
                {/* Compact platform chrome bar */}
                <div className="px-3.5 py-2 bg-white border-b border-ink-divider/80 flex items-center justify-between gap-2 text-xs font-semibold text-ink">
                  <span className="inline-flex items-center gap-1.5 text-accent">
                    {card.icon}
                    <span>{card.platform}</span>
                  </span>
                  <span className="text-ink-muted font-medium truncate">{card.handle}</span>
                </div>

                {/* Profile preview body */}
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {avatarUrl ? (
                      <img
                        src={apiUrl(avatarUrl)}
                        alt={card.displayName || card.platform}
                        className="w-11 h-11 rounded-full object-cover border border-ink-divider bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-accent-soft border border-accent-border text-accent font-semibold text-sm flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                    )}
                    <div className="min-w-0">
                      {card.displayName && (
                        <p className="text-sm font-semibold text-ink truncate leading-tight">
                          {card.displayName}
                        </p>
                      )}
                      <a
                        href={card.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-accent hover:underline truncate block mt-0.5"
                      >
                        {card.handle}
                      </a>
                    </div>
                  </div>

                  {card.showCounts && (
                    <div className="flex items-center gap-4 text-xs text-ink-body pt-0.5">
                      {hasFollowers && (
                        <span>
                          <strong className="font-semibold text-ink tabular-nums">
                            {formatCount(Number(doctor.instagram_followers_count))}
                          </strong>{' '}
                          followers
                        </span>
                      )}
                      {hasFollowing && (
                        <span>
                          <strong className="font-semibold text-ink tabular-nums">
                            {formatCount(Number(doctor.instagram_following_count))}
                          </strong>{' '}
                          following
                        </span>
                      )}
                    </div>
                  )}

                  {card.bio && (
                    <p className="text-xs text-ink-body leading-relaxed whitespace-pre-line break-words">
                      {card.bio}
                    </p>
                  )}
                </div>
              </div>

              <div className="px-4 pb-4 pt-1">
                <a
                  href={card.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
                >
                  <span>{card.cta}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Extra links (Website / LinkedIn / YouTube) */}
      {extraLinks.length > 0 && (
        <div className="flex flex-wrap gap-2.5 pt-1">
          {extraLinks.map((item) => (
            <a
              key={item.key}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-ink-divider bg-white hover:border-accent/40 hover:bg-canvas text-xs font-semibold text-ink transition-colors"
            >
              <span className="text-accent">{item.icon}</span>
              <span>{item.label}:</span>
              <span className="font-medium text-ink-muted">{item.sub}</span>
              <ExternalLink className="w-3 h-3 text-ink-muted" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </section>
  );
};
