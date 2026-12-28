import React from 'react';
import { Clock, Mail, Phone } from 'lucide-react';
import { DSCard, DSSectionLabel } from '../design-system';
import { apiUrl } from '../../lib/apiConfig';

interface HospitalComingSoonProps {
  hospitalName?: string | null;
  logoUrl?: string | null;
  city?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
}

const isSafeLogoUrl = (url?: string | null) =>
  Boolean(url && (url.startsWith('https://') || url.startsWith('/api/catalyst/public/flow/media/')));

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
    <div className="min-h-screen bg-canvas text-ink font-sans flex items-center justify-center p-4 sm:p-6">
      <DSCard surface="white" padding="lg" className="w-full max-w-[480px] text-center space-y-5">
        {isSafeLogoUrl(logoUrl) ? (
          <img
            src={apiUrl(logoUrl!)}
            alt={hospitalName || 'Hospital logo'}
            className="w-12 h-12 rounded-xl object-cover border border-ink-divider mx-auto bg-white"
          />
        ) : (
          <div
            className="w-12 h-12 rounded-xl bg-accent-soft border border-accent-border/40 flex items-center justify-center mx-auto text-accent"
            aria-hidden="true"
          >
            <Clock className="w-5 h-5" />
          </div>
        )}

        <div className="space-y-2">
          {hospitalName && (
            <DSSectionLabel>
              {hospitalName}{city ? ` · ${city}` : ''}
            </DSSectionLabel>
          )}
          <h1 className="font-semibold text-ds-h1 text-ink tracking-[-0.02em]">
            Coming Soon
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            This hospital page is currently being prepared. Online appointment booking will open here shortly.
          </p>
        </div>

        {(contactPhone || contactEmail) && (
          <div className="pt-4 border-t border-ink-divider flex flex-col sm:flex-row items-center justify-center gap-3 text-sm text-ink-body">
            {contactPhone && (
              <a href={`tel:${contactPhone}`} className="inline-flex items-center gap-1.5 hover:text-accent hover:underline font-medium">
                <Phone className="w-4 h-4 text-ink-muted" aria-hidden="true" />
                <span>{contactPhone}</span>
              </a>
            )}
            {contactEmail && (
              <a href={`mailto:${contactEmail}`} className="inline-flex items-center gap-1.5 hover:text-accent hover:underline font-medium">
                <Mail className="w-4 h-4 text-ink-muted" aria-hidden="true" />
                <span>{contactEmail}</span>
              </a>
            )}
          </div>
        )}
      </DSCard>
    </div>
  );
};
