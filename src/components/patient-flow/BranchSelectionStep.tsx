import React from 'react';
import { Building2, ChevronRight, ExternalLink, MapPin, Phone } from 'lucide-react';
import { DSBadge, DSCard, DSPageHeader } from '../design-system';
import { apiUrl } from '../../lib/apiConfig';

export interface PatientFlowBranchItem {
  id: string;
  name: string;
  slug: string;
  code: string;
  address_line1: string;
  city: string;
  phone: string;
  image_url?: string | null;
  map_url?: string | null;
  doctor_count: number;
  speciality_count: number;
}

interface BranchSelectionStepProps {
  hospitalName?: string;
  hospitalPhone?: string;
  branches: PatientFlowBranchItem[];
  onSelectBranch: (branchSlug: string) => void;
}

/** Shared Step 1 Branch Selection view used by HospitalPatientFlow. */
export const BranchSelectionStep: React.FC<BranchSelectionStepProps> = ({
  hospitalName,
  hospitalPhone,
  branches,
  onSelectBranch,
}) => {
  return (
    <section aria-labelledby="branch-step-heading" className="space-y-6">
      <DSPageHeader
        eyebrow="Step 1 of 4 · Branch"
        title="Select a Hospital Branch"
        subtitle="Choose a branch to view available clinical specialities and book an in-person consultation."
      />

      {branches.length === 0 ? (
        <DSCard surface="white" padding="lg" className="max-w-xl mx-auto text-center my-6">
          <div
            className="w-14 h-14 bg-accent-soft border border-accent-border rounded-2xl flex items-center justify-center mx-auto mb-4 text-accent"
            aria-hidden="true"
          >
            <Building2 className="w-7 h-7" />
          </div>

          <div className="mb-3">
            <DSBadge variant="warning" size="sm">Schedule Setup in Progress</DSBadge>
          </div>

          <h2 className="font-semibold text-ds-h2 text-ink mb-2 break-words">
            Booking Not Available Yet
          </h2>

          <p className="text-sm text-ink-muted leading-relaxed mb-6">
            {hospitalName} is currently setting up its branch locations and clinician schedules. Online appointment booking will open here shortly.
          </p>

          {hospitalPhone && (
            <a
              href={`tel:${hospitalPhone}`}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white font-sans font-semibold text-sm transition-colors shadow-subtle"
            >
              <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Call {hospitalPhone}</span>
            </a>
          )}
        </DSCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {branches.map((b) => (
            <DSCard
              key={b.id}
              surface="white"
              padding="md"
              interactive
              role="button"
              tabIndex={0}
              onClick={() => onSelectBranch(b.slug)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectBranch(b.slug);
                }
              }}
              className="flex flex-col justify-between group overflow-hidden"
            >
              <div>
                {b.image_url && (
                  <div className="mb-4 -mx-5 -mt-5 h-44 bg-canvas overflow-hidden border-b border-ink-divider">
                    <img
                      src={apiUrl(b.image_url)}
                      alt={b.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="flex items-start justify-between gap-3 mb-3.5">
                  <div
                    className="w-11 h-11 bg-accent-soft border border-accent-border rounded-xl flex items-center justify-center text-accent group-hover:bg-accent group-hover:border-accent group-hover:text-white transition-colors shrink-0"
                    aria-hidden="true"
                  >
                    <Building2 className="w-5 h-5" />
                  </div>
                  {b.city && <DSBadge variant="neutral" size="sm">{b.city}</DSBadge>}
                </div>

                <h2 className="font-semibold text-ds-h2 text-ink group-hover:text-accent transition-colors break-words">
                  {b.name}
                </h2>

                <div className="mt-3 space-y-2 text-sm text-ink-body">
                  {b.address_line1 && (
                    <p className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-ink-muted shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{b.address_line1}</span>
                    </p>
                  )}

                  {b.map_url && (
                    <a
                      href={b.map_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>View on Map</span>
                    </a>
                  )}

                  {b.phone && (
                    <p className="flex items-center gap-2 text-ink-muted">
                      <Phone className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                      <span>{b.phone}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-ink-divider flex items-center justify-between gap-3">
                <span className="text-[13px] text-ink-muted font-medium">
                  {b.doctor_count} Active Specialist{b.doctor_count === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-accent group-hover:translate-x-0.5 transition-transform whitespace-nowrap shrink-0">
                  Select Branch
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
            </DSCard>
          ))}
        </div>
      )}
    </section>
  );
};
