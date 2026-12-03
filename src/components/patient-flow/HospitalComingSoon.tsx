import React from 'react';
import { Clock, Mail, Phone } from 'lucide-react';
import { DSCard } from '../design-system';

interface HospitalComingSoonProps {
  hospitalName?: string | null;
  logoUrl?: string | null;
  city?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
}

/**
 * Clean unpublished placeholder displayed across all public hospital URLs
 * when is_published = false, containing no directory or cross-hospital links.
 */
export const HospitalComingSoon: React.FC<HospitalComingSoonProps> = ({
  hospitalName,
  logoUrl,
  city,
  contactPhone,
  contactEmail,
}) => {
  return (
    <div className="min-h-screen bg-cream text-ink font-sans flex items-center justify-center p-4 sm:p-6">
      <DSCard surface="white" padding="lg" className="w-full max-w-[460px] text-center space-y-4 rounded-[22px]">
        {logoUrl && logoUrl.startsWith('https://') ? (
          <img
            src={logoUrl}
            alt={hospitalName || 'Hospital logo'}
            className="w-12 h-12 rounded-xl object-cover border border-ink-divider mx-auto"
          />
        ) : (
          <div
            className="w-12 h-12 rounded-xl bg-cream-100 border border-ink-divider flex items-center justify-center mx-auto text-ink"
            aria-hidden="true"
          >
            <Clock className="w-5 h-5" />
          </div>
        )}

        <div className="space-y-1.5">
          {hospitalName && (
            <p className="text-sm font-medium text-ink-muted">
              {hospitalName}{city ? ` · ${city}` : ''}
            </p>
          )}
          <h1 className="font-display font-semibold text-ds-h2 text-ink">
            Coming soon
          </h1>
          <p className="text-sm text-ink-body leading-relaxed">
            This hospital page is currently being prepared. Online appointment booking will be available here shortly.
          </p>
        </div>

        {(contactPhone || contactEmail) && (
          <div className="pt-3 border-t border-ink-divider flex flex-col items-center gap-1.5 text-xs text-ink-body">
            {contactPhone && (
              <a href={`tel:${contactPhone}`} className="inline-flex items-center gap-1.5 hover:underline">
                <Phone className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                <span>{contactPhone}</span>
              </a>
            )}
            {contactEmail && (
              <a href={`mailto:${contactEmail}`} className="inline-flex items-center gap-1.5 hover:underline">
                <Mail className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                <span>{contactEmail}</span>
              </a>
            )}
          </div>
        )}
      </DSCard>
    </div>
  );
};
