import React, { useState } from 'react';
import { CalendarCheck, ExternalLink, Globe, Mail, MapPin, Phone } from 'lucide-react';
import { DSButton, DSCard, DSPageContainer, DSSectionCard, DSSectionLabel } from '../design-system';

export interface HospitalLandingBranch {
  id: string;
  name: string;
  address_line1?: string | null;
  city?: string | null;
  phone?: string | null;
  image_url?: string | null;
  map_url?: string | null;
}

export interface HospitalLandingData {
  id: string;
  name: string;
  slug: string;
  logo_url?: string | null;
  quote?: string | null;
  tagline?: string | null;
  about?: string | null;
  hero_image_url?: string | null;
  hero_layout?: 'image_right' | 'image_left' | string | null;
  landing_template?: string | null;
  contact_phone?: string | null;
  contact_email?: string | null;
  social_links?: Record<string, string> | null;
  city?: string | null;
  state?: string | null;
}

const isSafeRenderImageUrl = (url: string) =>
  url.startsWith('https://') || url.startsWith('/api/catalyst/public/flow/media/');

const SOCIAL_LABELS: Array<{ key: string; label: string }> = [
  { key: 'website', label: 'Website' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'youtube', label: 'YouTube' },
];

interface HospitalLandingTemplateProps {
  hospital: HospitalLandingData;
  branches: HospitalLandingBranch[];
  onBookAppointment: () => void;
  previewMode?: boolean;
}

/**
 * Default data-driven hospital landing template:
 * - Top bar: logo/name left, About & Book Appointment right
 * - Rounded hero card: quote + image (configurable image_right/image_left; stacks image-first on mobile)
 *   or a typographic hero when no hero_image_url is set
 * - Optional About section below hero (hidden when empty)
 * - Compact contact footer showing only fields present in DB
 */
export const HospitalLandingTemplate: React.FC<HospitalLandingTemplateProps> = ({
  hospital,
  branches,
  onBookAppointment,
  previewMode = false,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  React.useEffect(() => {
    setHeroImgFailed(false);
  }, [hospital.hero_image_url]);

  const quoteText = (hospital.quote || '').trim();
  const aboutText = (hospital.about || '').trim();
  const rawHeroUrl = (hospital.hero_image_url || '').trim();
  const rawLogoUrl = (hospital.logo_url || '').trim();
  const hasHeroImage = Boolean(rawHeroUrl && isSafeRenderImageUrl(rawHeroUrl) && !heroImgFailed);
  const hasLogoImage = Boolean(rawLogoUrl && isSafeRenderImageUrl(rawLogoUrl));
  const layout = hospital.hero_layout === 'image_left' ? 'image_left' : 'image_right';

  const activeSocialLinks = SOCIAL_LABELS.map((item) => ({
    ...item,
    url: (hospital.social_links?.[item.key] || '').trim(),
  })).filter((item) => item.url.startsWith('https://'));

  const hasBranchesWithAddress = branches.some((b) => Boolean((b.address_line1 || b.city || b.map_url || '').trim()));
  const hasFooterData = Boolean(
    (hospital.contact_phone || '').trim() ||
    (hospital.contact_email || '').trim() ||
    hasBranchesWithAddress ||
    activeSocialLinks.length > 0
  );

  const handleScrollToAbout = () => {
    const el = document.getElementById('hospital-about-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (previewMode) {
    return (
      <div className="bg-cream text-ink font-sans rounded-xl border border-ink-divider overflow-hidden">
        {/* Compact Preview Top Bar */}
        <div className="px-3.5 py-2.5 border-b border-ink-divider bg-cream-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {hasLogoImage ? (
              <img
                src={rawLogoUrl}
                alt={`${hospital.name} logo`}
                className="w-6 h-6 rounded-md object-cover border border-ink-divider shrink-0 bg-white"
              />
            ) : (
              <div
                className="w-6 h-6 rounded-md bg-accent-soft border border-accent-border/40 text-accent flex items-center justify-center font-display font-semibold text-[10px] shrink-0"
                aria-hidden="true"
              >
                {(hospital.name || 'H').trim().slice(0, 2).toUpperCase()}
              </div>
            )}
            <span className="font-display font-semibold text-xs text-ink truncate">
              {hospital.name || 'Hospital Name'}
            </span>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-accent text-white text-[10px] font-semibold shrink-0">
            Book Appointment
          </span>
        </div>

        {/* Real Hero Card Scaled Down */}
        <div className="p-3">
          <div className="bg-white border border-ink-divider rounded-[14px] overflow-hidden shadow-subtle">
            {hasHeroImage ? (
              <div className="grid grid-cols-12 items-stretch">
                <div className="col-span-7 p-4 flex flex-col justify-center gap-2 min-w-0">
                  {hospital.city && (
                    <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-ink-muted truncate">
                      {[hospital.city, hospital.state].filter(Boolean).join(', ')}
                    </span>
                  )}
                  <h3 className="font-display font-semibold text-base leading-snug text-ink break-words">
                    {hospital.name || 'Hospital Name'}
                  </h3>
                  {quoteText && (
                    <p className="text-xs text-ink-body leading-relaxed whitespace-pre-line break-words">
                      {quoteText}
                    </p>
                  )}
                  <div className="pt-1">
                    <span className="inline-flex items-center px-3 py-1.5 rounded-lg bg-accent text-white text-[11px] font-semibold">
                      Book Appointment
                    </span>
                  </div>
                </div>
                <div className="col-span-5 bg-cream-100 min-h-[150px]">
                  <img
                    src={rawHeroUrl}
                    alt={hospital.name || 'Hospital hero preview'}
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover block"
                  />
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-5 space-y-2.5 bg-gradient-to-br from-white via-cream-50 to-accent-soft/35">
                {hospital.city && (
                  <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-ink-muted block">
                    {[hospital.city, hospital.state].filter(Boolean).join(', ')}
                  </span>
                )}
                <h3 className="font-display font-semibold text-lg leading-snug text-ink break-words">
                  {hospital.name || 'Hospital Name'}
                </h3>
                {quoteText ? (
                  <p className="text-xs text-ink-body leading-relaxed whitespace-pre-line break-words">
                    {quoteText}
                  </p>
                ) : (
                  <p className="text-xs text-ink-muted italic">
                    Add a hero quote to preview your headline here.
                  </p>
                )}
                <div className="pt-1">
                  <span className="inline-flex items-center px-3 py-1.5 rounded-lg bg-accent text-white text-[11px] font-semibold">
                    Book Appointment
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream text-ink font-sans flex flex-col">
      {/* Top Bar */}
      <header className="w-full border-b border-ink-divider bg-cream-50/95 sticky top-0 z-20 backdrop-blur-md">
        <DSPageContainer className="h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {hasLogoImage ? (
              <img
                src={rawLogoUrl}
                alt={`${hospital.name} logo`}
                className="w-9 h-9 rounded-xl object-cover border border-ink-divider shrink-0 bg-white"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-xl bg-accent-soft border border-accent-border/40 text-accent flex items-center justify-center font-display font-semibold text-sm shrink-0"
                aria-hidden="true"
              >
                {(hospital.name || 'H').trim().slice(0, 2).toUpperCase()}
              </div>
            )}
            <span className="font-display font-semibold text-base sm:text-lg text-ink truncate">
              {hospital.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {aboutText && (
              <DSButton
                variant="ghost"
                size="sm"
                onClick={handleScrollToAbout}
                className="min-h-[40px] sm:min-h-[38px]"
              >
                About
              </DSButton>
            )}
            <DSButton
              variant="primary"
              size="sm"
              icon={<CalendarCheck className="w-4 h-4" aria-hidden="true" />}
              onClick={onBookAppointment}
              className="min-h-[40px] sm:min-h-[38px]"
            >
              <span>Book</span>
              <span className="hidden sm:inline"> Appointment</span>
            </DSButton>
          </div>
        </DSPageContainer>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full py-6 sm:py-8">
        <DSPageContainer className="space-y-6">
        {/* Hero Card */}
        <DSCard surface="white" padding="none" className="overflow-hidden">
          {hasHeroImage ? (
            <div className="flex flex-col md:grid md:grid-cols-12 items-stretch">
              {/* Image pane: always first on mobile (<md), left/right controlled on desktop */}
              <div
                className={`order-1 md:col-span-6 ${
                  layout === 'image_left' ? 'md:order-1' : 'md:order-2'
                } bg-cream-100`}
              >
                <img
                  src={rawHeroUrl}
                  alt={hospital.name}
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-56 sm:h-64 md:h-full md:min-h-[300px] object-cover block"
                />
              </div>

              {/* Quote + Primary CTA pane */}
              <div
                className={`order-2 md:col-span-6 ${
                  layout === 'image_left' ? 'md:order-2' : 'md:order-1'
                } p-6 sm:p-8 flex flex-col justify-center gap-4`}
              >
                {hospital.city && (
                  <DSSectionLabel>
                    {[hospital.city, hospital.state].filter(Boolean).join(', ')}
                  </DSSectionLabel>
                )}

                {quoteText ? (
                  <h1 className="font-display font-semibold text-ds-h1 leading-[1.18] text-ink whitespace-pre-line break-words">
                    {quoteText}
                  </h1>
                ) : (
                  <h1 className="font-display font-semibold text-ds-h1 leading-[1.18] text-ink break-words">
                    {hospital.name}
                  </h1>
                )}

                {quoteText && (
                  <p className="text-sm text-ink-muted font-medium">{hospital.name}</p>
                )}

                <div className="pt-1 flex flex-wrap items-center gap-3">
                  <DSButton
                    variant="primary"
                    size="md"
                    onClick={onBookAppointment}
                    className="w-full sm:w-auto"
                  >
                    Book Appointment
                  </DSButton>
                </div>
              </div>
            </div>
          ) : (
            /* Typographic Hero when no hero image exists */
            <div className="p-6 sm:p-9 space-y-4">
              {hospital.city && (
                <DSSectionLabel>
                  {[hospital.city, hospital.state].filter(Boolean).join(', ')}
                </DSSectionLabel>
              )}

              {quoteText ? (
                <h1 className="font-display font-semibold text-ds-h1 leading-[1.18] text-ink whitespace-pre-line break-words max-w-3xl">
                  {quoteText}
                </h1>
              ) : (
                <h1 className="font-display font-semibold text-ds-h1 leading-[1.18] text-ink break-words max-w-3xl">
                  {hospital.name}
                </h1>
              )}

              {quoteText && (
                <p className="text-sm text-ink-muted font-medium">{hospital.name}</p>
              )}

              <div className="pt-2">
                <DSButton
                  variant="primary"
                  size="md"
                  onClick={onBookAppointment}
                  className="w-full sm:w-auto"
                >
                  Book Appointment
                </DSButton>
              </div>
            </div>
          )}
        </DSCard>

        {/* Optional About Section (hidden when empty) */}
        {aboutText && (
          <div id="hospital-about-section" className="scroll-mt-20">
            <DSSectionCard
              sectionLabel="Hospital Overview"
              title={`About ${hospital.name}`}
            >
              <p className="text-sm text-ink-body leading-relaxed whitespace-pre-line break-words">
                {aboutText}
              </p>
            </DSSectionCard>
          </div>
        )}
        </DSPageContainer>
      </main>

      {/* Compact Contact Footer (only rendered when data exists) */}
      {hasFooterData && (
        <footer className="w-full border-t border-ink-divider bg-cream-50 mt-auto">
          <DSPageContainer className="py-5 space-y-3 text-sm text-ink-body">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {hospital.contact_phone && (
                <a
                  href={`tel:${hospital.contact_phone}`}
                  className="inline-flex items-center gap-1.5 text-ink hover:text-accent hover:underline font-medium"
                >
                  <Phone className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                  <span>{hospital.contact_phone}</span>
                </a>
              )}
              {hospital.contact_email && (
                <a
                  href={`mailto:${hospital.contact_email}`}
                  className="inline-flex items-center gap-1.5 text-ink hover:text-accent hover:underline font-medium"
                >
                  <Mail className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                  <span>{hospital.contact_email}</span>
                </a>
              )}
            </div>

            {hasBranchesWithAddress && (
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-ink-muted">
                {branches
                  .filter((b) => Boolean((b.address_line1 || b.city || b.map_url || '').trim()))
                  .map((b) => (
                    <div key={b.id} className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-ink-muted" aria-hidden="true" />
                      <span className="leading-snug">
                        <strong className="font-semibold text-ink">{b.name}:</strong>{' '}
                        {[b.address_line1, b.city].filter(Boolean).join(', ')}
                        {b.map_url && (
                          <a
                            href={b.map_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-accent font-semibold hover:underline ml-2"
                          >
                            <span>View on Map</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        )}
                      </span>
                    </div>
                  ))}
              </div>
            )}

            {activeSocialLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-4 pt-2.5 border-t border-ink-divider/70 text-[13px]">
                {activeSocialLinks.map((s) => (
                  <a
                    key={s.key}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-ink-body hover:text-accent font-medium hover:underline"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{s.label}</span>
                  </a>
                ))}
              </div>
            )}
          </DSPageContainer>
        </footer>
      )}
    </div>
  );
};
