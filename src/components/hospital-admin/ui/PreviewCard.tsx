import React from 'react';
import {
  HospitalLandingBranch,
  HospitalLandingData,
  HospitalLandingTemplate,
} from '../../patient-flow/HospitalLandingTemplate';

export interface PreviewCardProps {
  hospital: HospitalLandingData;
  branches?: HospitalLandingBranch[];
  title?: string;
}

/**
 * Sticky live Landing Page Preview card.
 * Renders the real HospitalLandingTemplate hero scaled down with uploaded media
 * or the typographic hero — zero stock imagery.
 */
export const PreviewCard: React.FC<PreviewCardProps> = ({
  hospital,
  branches = [],
  title = 'Landing Page Preview',
}) => {
  return (
    <aside
      aria-label={title}
      className="bg-white border border-ink-divider rounded-[16px] shadow-card p-5 space-y-4 lg:sticky lg:top-[140px]"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-ink-divider/80">
        <h2 className="font-display font-semibold text-[18px] leading-snug text-ink">
          {title}
        </h2>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
          <span className="w-2 h-2 rounded-full bg-status-successInk" aria-hidden="true" />
          <span>Live</span>
        </span>
      </div>

      <HospitalLandingTemplate
        hospital={hospital}
        branches={branches}
        onBookAppointment={() => {}}
        previewMode
      />

      <p className="text-xs text-ink-muted leading-relaxed">
        Updates live as you edit your quote, logo, or hero banner image.
      </p>
    </aside>
  );
};
