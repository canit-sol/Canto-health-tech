import React, { useState } from 'react';
import { CalendarCheck, Mail, MapPin, Phone } from 'lucide-react';
import { DSButton, DSCard } from '../design-system';

export interface HospitalLandingBranch {
  id: string;
  name: string;
  address_line1?: string | null;
  city?: string | null;
  phone?: string | null;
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
  city?: string | null;
  state?: string | null;
}

interface HospitalLandingTemplateProps {
  hospital: HospitalLandingData;
  branches: HospitalLandingBranch[];
  onBookAppointment: () => void;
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
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const quoteText = (hospital.quote || '').trim();
  const aboutText = (hospital.about || '').trim();
  const rawHeroUrl = (hospital.hero_image_url || '').trim();
  const hasHeroImage = Boolean(rawHeroUrl && rawHeroUrl.startsWith('https://') && !heroImgFailed);
  const layout = hospital.hero_layout === 'image_left' ? 'image_left' : 'image_right';

  const hasBranchesWithAddress = branches.some((b) => Boolean((b.address_line1 || b.city || '').trim()));
  const hasFooterData = Boolean(
    (hospital.contact_phone || '').trim() ||
    (hospital.contact_email || '').trim() ||
    hasBranchesWithAddress
  );

  const handleScrollToAbout = () => {
    const el = document.getElementById('hospital-about-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-cream text-ink font-sans flex flex-col">
      {/* Top Bar */}
      <header className="w-full border-b border-ink-divider bg-cream/95 sticky top-0 z-20 backdrop-blur-sm">
        <div className="max-w-[880px] mx-auto px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {hospital.logo_url && hospital.logo_url.startsWith('https://') && (
              <img
                src={hospital.logo_url}
                alt={`${hospital.name} logo`}
                className="w-8 h-8 rounded-lg object-cover border border-ink-divider shrink-0 bg-white"
              />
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
              Book Appointment
            </DSButton>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[880px] mx-auto px-4 sm:px-5 py-6 sm:py-8 space-y-6">
        {/* Hero Card */}
        <DSCard surface="white" padding="none" className="overflow-hidden rounded-[22px]">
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
                  className="w-full h-56 sm:h-64 md:h-full md:min-h-[280px] object-cover block"
                />
              </div>

              {/* Quote + Primary CTA pane */}
              <div
                className={`order-2 md:col-span-6 ${
                  layout === 'image_left' ? 'md:order-2' : 'md:order-1'
                } p-5 sm:p-7 flex flex-col justify-center gap-4`}
              >
                {hospital.city && (
                  <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                    {[hospital.city, hospital.state].filter(Boolean).join(', ')}
                  </p>
                )}

                {quoteText ? (
                  <h1 className="font-display font-semibold text-[22px] sm:text-[26px] leading-snug text-ink whitespace-pre-line break-words">
                    {quoteText}
                  </h1>
                ) : (
                  <h1 className="font-display font-semibold text-[22px] sm:text-[26px] leading-snug text-ink break-words">
                    {hospital.name}
                  </h1>
                )}

                <div className="pt-1 flex flex-wrap items-center gap-3">
                  <DSButton
                    variant="primary"
                    size="md"
                    onClick={onBookAppointment}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px]"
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
                <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                  {[hospital.city, hospital.state].filter(Boolean).join(', ')}
                </p>
              )}

              {quoteText ? (
                <h1 className="font-display font-semibold text-[24px] sm:text-[28px] leading-snug text-ink whitespace-pre-line break-words max-w-2xl">
                  {quoteText}
                </h1>
              ) : (
                <h1 className="font-display font-semibold text-[24px] sm:text-[28px] leading-snug text-ink break-words max-w-2xl">
                  {hospital.name}
                </h1>
              )}

              {quoteText && (
                <p className="text-sm text-ink-body font-medium">{hospital.name}</p>
              )}

              <div className="pt-2">
                <DSButton
                  variant="primary"
                  size="md"
                  onClick={onBookAppointment}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px]"
                >
                  Book Appointment
                </DSButton>
              </div>
            </div>
          )}
        </DSCard>

        {/* Optional About Section (hidden when empty) */}
        {aboutText && (
          <section
            id="hospital-about-section"
            aria-labelledby="about-heading"
            className="scroll-mt-20"
          >
            <DSCard surface="white" padding="md" className="rounded-[20px] space-y-2.5">
              <h2 id="about-heading" className="font-display font-semibold text-lg text-ink">
                About {hospital.name}
              </h2>
              <p className="text-sm text-ink-body leading-relaxed whitespace-pre-line break-words">
                {aboutText}
              </p>
            </DSCard>
          </section>
        )}
      </main>

      {/* Small Contact Footer (only rendered when data exists) */}
      {hasFooterData && (
        <footer className="w-full border-t border-ink-divider bg-white/70 mt-auto">
          <div className="max-w-[880px] mx-auto px-4 sm:px-5 py-5 space-y-3 text-xs text-ink-body">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {hospital.contact_phone && (
                <a
                  href={`tel:${hospital.contact_phone}`}
                  className="inline-flex items-center gap-1.5 text-ink hover:underline font-medium"
                >
                  <Phone className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                  <span>{hospital.contact_phone}</span>
                </a>
              )}
              {hospital.contact_email && (
                <a
                  href={`mailto:${hospital.contact_email}`}
                  className="inline-flex items-center gap-1.5 text-ink hover:underline font-medium"
                >
                  <Mail className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                  <span>{hospital.contact_email}</span>
                </a>
              )}
            </div>

            {hasBranchesWithAddress && (
              <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-ink-muted">
                {branches
                  .filter((b) => Boolean((b.address_line1 || b.city || '').trim()))
                  .map((b) => (
                    <div key={b.id} className="inline-flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong className="font-medium text-ink-body">{b.name}:</strong>{' '}
                        {[b.address_line1, b.city].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </footer>
      )}
    </div>
  );
};
