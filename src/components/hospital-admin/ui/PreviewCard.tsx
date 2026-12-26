import React, { useEffect, useRef, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import {
  HospitalLandingBranch,
  HospitalLandingData,
  HospitalLandingDoctor,
  HospitalLandingSpeciality,
  HospitalLandingTemplate,
} from '../../patient-flow/HospitalLandingTemplate';

export interface PreviewCardProps {
  hospital: HospitalLandingData;
  branches?: HospitalLandingBranch[];
  specialities?: HospitalLandingSpeciality[];
  doctors?: HospitalLandingDoctor[];
  title?: string;
}

const NOOP = () => {};

/**
 * Sticky live Landing Page Preview card.
 * Renders the real HospitalLandingTemplate scaled inside a CSS-transformed
 * viewport container with a Desktop / Mobile toggle.
 */
export const PreviewCard: React.FC<PreviewCardProps> = React.memo(({
  hospital,
  branches = [],
  specialities = [],
  doctors = [],
  title = 'Landing Page Preview',
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const measureRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(380);
  const [innerHeight, setInnerHeight] = useState<number>(0);

  const virtualWidth = viewport === 'desktop' ? 1280 : 375;

  // Measure the outer wrapper (outside overflow-y-auto) so scrollbar toggling
  // can never feed back into clientWidth -> scale -> scaledHeight loops.
  useEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next > 0) {
        setContainerWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ResizeObserver automatically tracks DOM height changes without recreating
  // the observer when draft prop objects change.
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const updateHeight = () => {
      const next = Math.ceil(el.scrollHeight);
      if (next > 0) {
        setInnerHeight((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };
    updateHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewport]);

  // Subtract a stable gutter so the vertical scrollbar never overlaps or shifts content.
  const effectiveWidth = Math.max(120, containerWidth - 16);
  const scale = Math.min(1, effectiveWidth / virtualWidth);
  const scaledHeight = innerHeight > 0 ? Math.ceil(innerHeight * scale) : 380;

  return (
    <aside
      aria-label={title}
      className="bg-white border border-ink-divider rounded-[16px] shadow-card p-5 space-y-4 lg:sticky lg:top-[140px]"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-ink-divider/80">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-semibold text-[18px] leading-snug text-ink truncate">
            {title}
          </h2>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted shrink-0">
            <span className="w-2 h-2 rounded-full bg-status-successInk" aria-hidden="true" />
            <span>Live</span>
          </span>
        </div>

        <div
          role="group"
          aria-label="Preview viewport"
          className="inline-flex items-center rounded-lg border border-ink-border bg-canvas p-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            aria-pressed={viewport === 'desktop'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewport === 'desktop'
                ? 'bg-accent text-white shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            aria-pressed={viewport === 'mobile'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewport === 'mobile'
                ? 'bg-accent text-white shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Mobile</span>
          </button>
        </div>
      </div>

      <div ref={measureRef} className="w-full">
        <div
          className="w-full rounded-xl border border-ink-divider bg-canvas overflow-y-scroll overflow-x-hidden max-h-[580px]"
        >
          <div
            style={{
              width: Math.ceil(virtualWidth * scale),
              height: scaledHeight,
              overflow: 'hidden',
            }}
          >
            <div
              ref={innerRef}
              className="pointer-events-none select-none"
              style={{
                width: virtualWidth,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
            >
              <HospitalLandingTemplate
                hospital={hospital}
                branches={branches}
                specialities={specialities}
                doctors={doctors}
                onBookAppointment={NOOP}
                previewMode
                previewViewport={viewport}
              />
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs text-ink-muted leading-relaxed">
        Updates live from your current draft before saving.
      </p>
    </aside>
  );
});

PreviewCard.displayName = 'PreviewCard';
