/**
 * ============================================================================
 * TEMPORARY DESIGN SYSTEM PREVIEW (/design-system)
 * REMOVE THIS FILE AND THE /design-system ROUTE BEFORE PRODUCTION DEPLOYMENT.
 * ============================================================================
 */
import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Search,
  CheckCircle2,
  ArrowRight,
  Stethoscope,
  Trash2,
  Phone,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import {
  DESIGN_TOKENS,
  DSButton,
  DSInput,
  DSTextarea,
  DSSelect,
  DSCard,
  DSCardHeader,
  DSCardTitle,
  DSCardDescription,
  DSBadge,
  DSEmptyState,
  DSSkeleton,
  DSSkeletonCard,
  DSSkeletonSlotGrid,
  DSSkeletonTable,
} from './index';

interface FontStatus {
  dmSansLoaded: boolean;
  details: string[];
}

export const DesignSystemShowcase: React.FC = () => {
  const [fontStatus, setFontStatus] = useState<FontStatus>({
    dmSansLoaded: false,
    details: [],
  });
  const [selectedCard, setSelectedCard] = useState<'a' | 'b'>('a');
  const [sampleName, setSampleName] = useState('');
  const [sampleSelect, setSampleSelect] = useState('cardiology');

  useEffect(() => {
    let mounted = true;
    const checkFonts = async () => {
      try {
        await document.fonts.ready;
        const dmSansLoaded = document.fonts.check('14px "DM Sans"');
        const loadedList = Array.from(document.fonts)
          .filter((f) => f.status === 'loaded')
          .map((f) => `${f.family} (${f.weight}, ${f.style})`);
        if (mounted) {
          setFontStatus({
            dmSansLoaded,
            details: Array.from(new Set(loadedList)),
          });
        }
      } catch {
        // Fallback check ignored in unsupported test environments
      }
    };
    checkFonts();
    return () => {
      mounted = false;
    };
  }, []);

  const colorSwatches = [
    { name: 'Page Canvas', hex: DESIGN_TOKENS.colors.canvas.page, token: 'bg-canvas', textClass: 'text-ink', note: 'Page background' },
    { name: 'White Card', hex: DESIGN_TOKENS.colors.canvas.surface, token: 'bg-white', textClass: 'text-ink', note: 'Primary elevated card' },
    { name: 'Neutral Subtle', hex: DESIGN_TOKENS.colors.canvas.subtle, token: 'bg-canvas-subtle', textClass: 'text-ink', note: 'Placeholders & muted chips' },
    { name: 'Navy Primary (AAA)', hex: DESIGN_TOKENS.colors.accent.primary, token: 'bg-accent', textClass: 'text-white', note: '17.87:1 w/ white text' },
    { name: 'Navy Hover (AAA)', hex: DESIGN_TOKENS.colors.accent.primaryHover, token: 'bg-accent-hover', textClass: 'text-white', note: '12.30:1 w/ white text' },
    { name: 'Soft Highlight', hex: DESIGN_TOKENS.colors.accent.soft, token: 'bg-accent-soft', textClass: 'text-accent', note: 'Active pills & navy text' },
    { name: 'Primary Ink', hex: DESIGN_TOKENS.colors.ink.primary, token: 'bg-ink', textClass: 'text-white', note: 'Headings & titles' },
    { name: 'Body Ink', hex: DESIGN_TOKENS.colors.ink.body, token: 'bg-ink-body', textClass: 'text-white', note: 'Standard body copy' },
    { name: 'Muted Ink', hex: DESIGN_TOKENS.colors.ink.muted, token: 'bg-ink-muted', textClass: 'text-white', note: 'Subtitles & labels' },
    { name: 'Slate Icon Ink', hex: DESIGN_TOKENS.colors.ink.icon, token: 'bg-ink-icon', textClass: 'text-white', note: 'Default icons (navy when active)' },
    { name: 'Border Divider', hex: DESIGN_TOKENS.colors.ink.border, token: 'bg-ink-divider', textClass: 'text-ink', note: 'Card borders & dividers' },
    { name: 'Border Strong', hex: DESIGN_TOKENS.colors.ink.borderStrong, token: 'bg-ink-border', textClass: 'text-ink', note: 'Control borders' },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink font-sans pb-20">
      {/* TEMPORARY PREVIEW BANNER — REMOVE BEFORE PRODUCTION */}
      <div className="bg-accent-soft border-b border-accent-border px-4 py-2.5">
        <div className="max-w-[880px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-accent font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              TEMPORARY DEV PREVIEW (<code className="tabular-nums text-[13px]">/design-system</code>) — Remove before production
            </span>
          </div>
          <DSBadge variant="accent">WCAG AAA Contrast Verified</DSBadge>
        </div>
      </div>

      <div className="max-w-[880px] mx-auto px-4 sm:px-6 pt-8 space-y-8">
        {/* Header & Font Verification */}
        <header className="space-y-3">
          <DSBadge variant="accent">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            CANTO Healthcare Design System
          </DSBadge>
          <h1 className="font-semibold text-ds-hero text-ink">
            Navy &amp; White Design System
          </h1>
          <p className="text-sm text-ink-body max-w-2xl">
            Adapted from <code className="tabular-nums text-[13px] bg-canvas-subtle px-1.5 py-0.5 rounded">DESIGN.md</code> for clinical accessibility:
            14px body floor, 13px captions, 16px mobile inputs, 44px mobile tap targets, and DM Sans (600 headings).
          </p>

          {/* Live Webfont Status */}
          <DSCard surface="mint" padding="sm" className="mt-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-semibold text-accent text-sm">Live Webfont Check:</span>
                <DSBadge variant={fontStatus.dmSansLoaded ? 'success' : 'warning'}>
                  DM Sans: {fontStatus.dmSansLoaded ? 'Loaded' : 'Checking / Fallback'}
                </DSBadge>
              </div>
              {fontStatus.details.length > 0 && (
                <span className="text-[13px] text-accent tabular-nums">
                  {fontStatus.details.join(' · ')}
                </span>
              )}
            </div>
          </DSCard>
        </header>

        {/* 1. Colour Palette */}
        <section aria-labelledby="palette-heading" className="space-y-5">
          <div>
            <h2 id="palette-heading" className="text-ds-h2 text-ink">
              1. Colour Palette
            </h2>
            <p className="text-base text-ink-body mt-1">
              All text and interactive surface combinations pass WCAG AA (&ge; 4.5:1 text, &ge; 3:1 control borders).
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {colorSwatches.map((swatch) => (
              <div
                key={swatch.name}
                className="rounded-2xl overflow-hidden border border-ink-divider bg-white shadow-card"
              >
                <div
                  className={`h-24 p-4 flex items-end justify-between ${swatch.token} ${swatch.textClass}`}
                >
                  <span className="tabular-nums text-sm font-semibold">{swatch.hex}</span>
                </div>
                <div className="p-4 space-y-1">
                  <div className="font-semibold text-ink text-base">{swatch.name}</div>
                  <div className="text-sm tabular-nums text-ink-muted">{swatch.token}</div>
                  <div className="text-sm text-ink-body">{swatch.note}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Type Scale */}
        <section aria-labelledby="type-heading" className="space-y-4">
          <div>
            <h2 id="type-heading" className="font-semibold text-ds-h2 text-ink">
              2. Typography Scale
            </h2>
            <p className="text-sm text-ink-body mt-1">
              <strong>DM Sans</strong> is used across the entire system: headings at weight <strong>600</strong>, body copy at 14px minimum, and captions at 13px minimum.
            </p>
          </div>
          <DSCard surface="white" padding="md" className="space-y-4">
            <div className="pb-5 border-b border-ink-divider">
              <span className="text-sm tabular-nums text-ink-muted block mb-1">
                text-ds-hero · {DESIGN_TOKENS.typeScale.hero}
              </span>
              <p className="text-ds-hero text-ink">
                Book your specialist visit in seconds
              </p>
            </div>
            <div className="pb-5 border-b border-ink-divider">
              <span className="text-sm tabular-nums text-ink-muted block mb-1">
                text-ds-h1 · {DESIGN_TOKENS.typeScale.h1}
              </span>
              <p className="text-ds-h1 text-ink">
                Cardiology &amp; Heart Care Department
              </p>
            </div>
            <div className="pb-5 border-b border-ink-divider">
              <span className="text-sm tabular-nums text-ink-muted block mb-1">
                text-ds-h2 · {DESIGN_TOKENS.typeScale.h2}
              </span>
              <p className="text-ds-h2 text-ink">
                Choose an available time slot
              </p>
            </div>
            <div className="pb-5 border-b border-ink-divider">
              <span className="text-sm tabular-nums text-ink-muted block mb-1">
                text-ds-h3 · {DESIGN_TOKENS.typeScale.h3}
              </span>
              <p className="text-ds-h3 text-ink">
                Confirmed In-Person Consultation
              </p>
            </div>
            <div className="pb-5 border-b border-ink-divider">
              <span className="text-sm tabular-nums text-ink-muted block mb-1">
                text-ds-body-lg · {DESIGN_TOKENS.typeScale.bodyLg}
              </span>
              <p className="text-ds-body-lg text-ink-body">
                No patient login required. Receive your digital queue token immediately upon booking.
              </p>
            </div>
            <div className="pb-5 border-b border-ink-divider">
              <span className="text-sm tabular-nums text-ink-muted block mb-1">
                text-ds-body (minimum body size) · {DESIGN_TOKENS.typeScale.body}
              </span>
              <p className="text-ds-body text-ink-body">
                Appointments are synchronized live with the clinician&apos;s branch schedule and exclude hospital holidays or approved leaves.
              </p>
            </div>
            <div className="flex flex-wrap gap-8">
              <div>
                <span className="text-sm tabular-nums text-ink-muted block mb-1">
                  text-ds-label · {DESIGN_TOKENS.typeScale.label}
                </span>
                <p className="text-ds-label text-ink">Patient Phone Number *</p>
              </div>
              <div>
                <span className="text-sm tabular-nums text-ink-muted block mb-1">
                  text-ds-caption · {DESIGN_TOKENS.typeScale.caption}
                </span>
                <p className="text-ds-caption text-ink-muted">Metadata &amp; helper caption text (14px)</p>
              </div>
            </div>
          </DSCard>
        </section>

        {/* 3. Buttons */}
        <section aria-labelledby="buttons-heading" className="space-y-4">
          <div>
            <h2 id="buttons-heading" className="font-semibold text-ds-h2 text-ink">
              3. Buttons (All Variants &amp; Sizes)
            </h2>
            <p className="text-sm text-ink-body mt-1">
              Compact targets (<code className="tabular-nums text-[13px]">md</code> = 40px desktop / 44px mobile) with high-contrast 3px focus rings.
            </p>
          </div>
          <DSCard surface="white" padding="md" className="space-y-6">
            <div className="space-y-2.5">
              <h3 className="font-semibold text-ds-h3 text-ink">Variants</h3>
              <div className="flex flex-wrap items-center gap-3">
                <DSButton variant="primary" icon={<Calendar className="w-4 h-4" />}>
                  Primary Navy
                </DSButton>
                <DSButton variant="secondary" icon={<ArrowRight className="w-4 h-4" />} iconPosition="right">
                  Secondary White
                </DSButton>
                <DSButton variant="mint" icon={<Stethoscope className="w-4 h-4" />}>
                  Soft Mint
                </DSButton>
                <DSButton variant="ghost">Ghost Action</DSButton>
                <DSButton variant="danger" icon={<Trash2 className="w-4 h-4" />}>
                  Danger
                </DSButton>
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t border-ink-divider">
              <h3 className="font-semibold text-ds-h3 text-ink">Sizes &amp; States</h3>
              <div className="flex flex-wrap items-center gap-3">
                <DSButton size="sm" variant="primary">Small (36px)</DSButton>
                <DSButton size="md" variant="primary">Medium Default (40px / 44px mobile)</DSButton>
                <DSButton size="lg" variant="primary" icon={<CheckCircle2 className="w-4 h-4" />}>
                  Large Patient CTA (42px)
                </DSButton>
                <DSButton size="md" variant="primary" isLoading>
                  Booking...
                </DSButton>
                <DSButton size="md" variant="secondary" disabled>
                  Disabled
                </DSButton>
              </div>
            </div>
          </DSCard>
        </section>

        {/* 4. Inputs, Select & Textarea */}
        <section aria-labelledby="inputs-heading" className="space-y-4">
          <div>
            <h2 id="inputs-heading" className="font-semibold text-ds-h2 text-ink">
              4. Form Controls &amp; Error States
            </h2>
            <p className="text-sm text-ink-body mt-1">
              16px floor on mobile (prevents iOS zoom), accessible labels, and non-color-only error indicators.
            </p>
          </div>
          <DSCard surface="white" padding="md">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <DSInput
                label="Patient Full Name"
                placeholder="Enter full name"
                required
                value={sampleName}
                onChange={(e) => setSampleName(e.target.value)}
                helperText="Used for your OPD queue token."
              />

              <DSInput
                label="Mobile Number (Error State)"
                leftIcon={<Phone className="w-5 h-5" />}
                defaultValue="9876"
                required
                error="Please enter a valid 10-digit mobile number."
              />

              <DSInput
                label="Search Clinician"
                type="search"
                leftIcon={<Search className="w-5 h-5" />}
                placeholder="Search by doctor or speciality..."
              />

              <DSSelect
                label="Preferred Department"
                value={sampleSelect}
                onChange={(e) => setSampleSelect(e.target.value)}
              >
                <option value="cardiology">Cardiology</option>
                <option value="dermatology">Dermatology</option>
                <option value="pediatrics">Pediatrics</option>
              </DSSelect>

              <DSTextarea
                label="Reason for Visit (Optional)"
                placeholder="Briefly describe symptoms or questions..."
                containerClassName="md:col-span-2"
                helperText="Shared confidentially with your consulting clinician."
              />

              <DSInput
                label="Disabled Facility Code"
                value="HOSP-READONLY"
                disabled
              />
            </div>
          </DSCard>
        </section>

        {/* 5. Cards & Badges */}
        <section aria-labelledby="cards-heading" className="space-y-4">
          <div>
            <h2 id="cards-heading" className="font-semibold text-ds-h2 text-ink">
              5. Cards &amp; Badges
            </h2>
            <p className="text-sm text-ink-body mt-1">
              Rounded 20px cards with 20px padding over the warm cream canvas with soft mint secondary surfaces.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <DSCard
              surface="white"
              interactive
              selected={selectedCard === 'a'}
              onClick={() => setSelectedCard('a')}
            >
              <DSCardHeader>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <DSBadge variant="mint">Soft Mint</DSBadge>
                  {selectedCard === 'a' && <DSBadge variant="accent">Selected</DSBadge>}
                </div>
                <DSCardTitle>Interactive White Card</DSCardTitle>
                <DSCardDescription>
                  Click to toggle selected border highlight. Uses compact 20px padding.
                </DSCardDescription>
              </DSCardHeader>
            </DSCard>

            <DSCard
              surface="mint"
              interactive
              selected={selectedCard === 'b'}
              onClick={() => setSelectedCard('b')}
            >
              <DSCardHeader>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <DSBadge variant="success">Available Today</DSBadge>
                </div>
                <DSCardTitle className="text-accent">Soft Mint Surface Card</DSCardTitle>
                <DSCardDescription className="text-accent">
                  Calming secondary surface for summary panels, doctor callouts, and confirmations.
                </DSCardDescription>
              </DSCardHeader>
            </DSCard>

            <DSCard surface="accent-soft">
              <DSCardHeader>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <DSBadge variant="accent">Notice</DSBadge>
                </div>
                <DSCardTitle className="text-accent">Accent Soft Card</DSCardTitle>
                <DSCardDescription className="text-accent">
                  Soft highlight surface (`bg-accent-soft`) with deep navy ink (`text-accent`) for selected states and highlights.
                </DSCardDescription>
              </DSCardHeader>
            </DSCard>
          </div>

          <DSCard surface="white" padding="md">
            <h3 className="text-ds-h3 text-ink mb-4">Status Badges (WCAG AA)</h3>
            <div className="flex flex-wrap gap-3">
              <DSBadge variant="mint">Mint Category</DSBadge>
              <DSBadge variant="accent">Navy Accent</DSBadge>
              <DSBadge variant="success">Confirmed</DSBadge>
              <DSBadge variant="warning">Pending / Leave</DSBadge>
              <DSBadge variant="danger">Cancelled / Unavailable</DSBadge>
              <DSBadge variant="info">In Consultation</DSBadge>
              <DSBadge variant="neutral">Completed</DSBadge>
            </div>
          </DSCard>
        </section>

        {/* 6. Empty State */}
        <section aria-labelledby="empty-heading" className="space-y-5">
          <div>
            <h2 id="empty-heading" className="text-ds-h2 text-ink">
              6. Empty States
            </h2>
            <p className="text-base text-ink-body mt-1">
              Used whenever a hospital, branch, or doctor has zero records—never replaced with demo data.
            </p>
          </div>
          <DSEmptyState
            icon={<Calendar className="w-8 h-8" />}
            title="No Available Slots on This Date"
            description="All appointments for this clinician are booked or outside clinic hours. Choose another date to view upcoming openings."
            actionLabel="Check Tomorrow's Slots"
            onAction={() => {}}
          />
        </section>

        {/* 7. Loading Skeletons */}
        <section aria-labelledby="skeleton-heading" className="space-y-5">
          <div>
            <h2 id="skeleton-heading" className="text-ds-h2 text-ink">
              7. Loading Skeletons
            </h2>
            <p className="text-base text-ink-body mt-1">
              Warm cream-stone animated shimmer respecting <code className="tabular-nums text-sm">prefers-reduced-motion</code>.
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <DSSkeletonCard lines={3} />
            <div className="space-y-6">
              <DSCard surface="white" padding="md">
                <DSSkeleton className="h-6 w-44 mb-4" />
                <DSSkeletonSlotGrid count={8} />
              </DSCard>
              <DSSkeletonTable rows={2} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
