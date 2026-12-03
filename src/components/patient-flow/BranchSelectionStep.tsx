import React from 'react';
import { Building2, ChevronRight, MapPin, Phone } from 'lucide-react';
import { DSBadge, DSCard } from '../design-system';

export interface PatientFlowBranchItem {
  id: string;
  name: string;
  slug: string;
  code: string;
  address_line1: string;
  city: string;
  phone: string;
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
      <div className="space-y-2">
        <h2
          id="branch-step-heading"
          className="font-display text-ds-h1 text-ink break-words"
        >
          Select a Hospital Branch
        </h2>
        <p className="text-base text-ink-body max-w-2xl">
          Choose a campus to view available clinical departments and book an in-person consultation.
        </p>
      </div>

      {branches.length === 0 ? (
        <DSCard surface="white" padding="lg" className="max-w-xl mx-auto text-center my-6">
          <div
            className="w-16 h-16 bg-mint-100 border border-mint-300 rounded-2xl flex items-center justify-center mx-auto mb-5 text-mint-900"
            aria-hidden="true"
          >
            <Building2 className="w-8 h-8" />
          </div>

          <div className="mb-3">
            <DSBadge variant="warning">Schedule Setup in Progress</DSBadge>
          </div>

          <h3 className="font-display text-ds-h1 text-ink mb-3 break-words">
            Booking Not Available Yet
          </h3>

          <p className="text-base text-ink-body leading-relaxed mb-6">
            {hospitalName} is currently setting up its clinical locations and clinician schedules. Online appointment booking will open here shortly.
          </p>

          <div className="space-y-3">
            {hospitalPhone && (
              <a
                href={`tel:${hospitalPhone}`}
                className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] px-5 py-3 rounded-xl bg-accent hover:bg-accent-hover text-white font-sans font-semibold text-sm transition-colors shadow-subtle"
              >
                <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Call {hospitalPhone}</span>
              </a>
            )}
          </div>
        </DSCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {branches.map((b) => (
            <DSCard
              key={b.id}
              surface="white"
              padding="lg"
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
              className="flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div
                    className="w-12 h-12 bg-mint-100 border border-mint-300 rounded-xl flex items-center justify-center text-mint-900 group-hover:bg-accent group-hover:border-accent group-hover:text-white transition-colors shrink-0"
                    aria-hidden="true"
                  >
                    <Building2 className="w-6 h-6" />
                  </div>
                  {b.city && <DSBadge variant="neutral">{b.city}</DSBadge>}
                </div>

                <h3 className="font-display text-ds-h2 text-ink group-hover:text-accent transition-colors break-words">
                  {b.name}
                </h3>

                {b.address_line1 && (
                  <p className="text-base text-ink-body flex items-start gap-2 mt-3">
                    <MapPin className="w-5 h-5 text-ink-muted shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{b.address_line1}</span>
                  </p>
                )}

                {b.phone && (
                  <p className="text-base text-ink-body flex items-center gap-2 mt-2">
                    <Phone className="w-5 h-5 text-ink-muted shrink-0" aria-hidden="true" />
                    <span>{b.phone}</span>
                  </p>
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-ink-divider flex items-center justify-between gap-3">
                <span className="text-sm sm:text-base text-ink-muted font-medium">
                  {b.doctor_count} Active Specialist{b.doctor_count === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-base font-semibold text-accent-hover group-hover:translate-x-1 transition-transform whitespace-nowrap shrink-0">
                  Select Campus
                  <ChevronRight className="w-5 h-5" aria-hidden="true" />
                </span>
              </div>
            </DSCard>
          ))}
        </div>
      )}
    </section>
  );
};
