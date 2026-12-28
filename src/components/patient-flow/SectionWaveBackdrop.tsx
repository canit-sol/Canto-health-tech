import React from 'react';

export type SectionWaveVariant = 'specialities' | 'doctors' | 'branches' | 'patient-info';

interface SectionWaveBackdropProps {
  variant: SectionWaveVariant;
}

/**
 * Static, lightweight SVG flowing wave backdrop for public hospital landing sections.
 * Uses CSS custom properties from index.css (pale ice-blue, white, and muted teal-mist)
 * with low-opacity overlapping curves so foreground cards and text stay crisp and readable.
 */
export const SectionWaveBackdrop: React.FC<SectionWaveBackdropProps> = ({ variant }) => {
  const gradIdA = `canto-wave-a-${variant}`;
  const gradIdB = `canto-wave-b-${variant}`;

  if (variant === 'specialities') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 overflow-hidden"
      >
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 1440 360"
          preserveAspectRatio="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id={gradIdA} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--wave-ice)" stopOpacity="0.65" />
              <stop offset="55%" stopColor="var(--wave-teal-soft)" stopOpacity="0.5" />
              <stop offset="100%" stopColor="var(--wave-white)" stopOpacity="0.1" />
            </linearGradient>
            <linearGradient id={gradIdB} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--wave-mist)" stopOpacity="0.55" />
              <stop offset="100%" stopColor="var(--wave-canvas)" stopOpacity="0.7" />
            </linearGradient>
          </defs>
          <path
            d="M0,48 C280,12 520,118 880,78 C1140,48 1300,18 1440,56 L1440,360 L0,360 Z"
            fill={`url(#${gradIdA})`}
          />
          <path
            d="M0,256 C320,204 640,312 990,252 C1210,214 1340,228 1440,248 L1440,360 L0,360 Z"
            fill={`url(#${gradIdB})`}
          />
        </svg>
      </div>
    );
  }

  if (variant === 'doctors') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 overflow-hidden"
      >
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 1440 420"
          preserveAspectRatio="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id={gradIdA} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--wave-mist)" stopOpacity="0.7" />
              <stop offset="50%" stopColor="var(--wave-ice)" stopOpacity="0.55" />
              <stop offset="100%" stopColor="var(--wave-teal-soft)" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient id={gradIdB} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--wave-white)" stopOpacity="0.55" />
              <stop offset="60%" stopColor="var(--wave-teal-soft)" stopOpacity="0.38" />
              <stop offset="100%" stopColor="var(--wave-white)" stopOpacity="0.72" />
            </linearGradient>
          </defs>
          <path
            d="M0,0 L1440,0 L1440,220 C1220,164 960,260 660,210 C380,164 160,196 0,148 Z"
            fill={`url(#${gradIdA})`}
          />
          <path
            d="M0,295 C280,242 540,340 880,286 C1140,244 1310,264 1440,292 L1440,420 L0,420 Z"
            fill={`url(#${gradIdB})`}
          />
        </svg>
      </div>
    );
  }

  if (variant === 'branches') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 overflow-hidden"
      >
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 1440 380"
          preserveAspectRatio="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id={gradIdA} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--wave-canvas)" stopOpacity="0.75" />
              <stop offset="55%" stopColor="var(--wave-ice)" stopOpacity="0.55" />
              <stop offset="100%" stopColor="var(--wave-teal-soft)" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient id={gradIdB} x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--wave-mist)" stopOpacity="0.6" />
              <stop offset="100%" stopColor="var(--wave-ice)" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          <path
            d="M0,0 L1440,0 L1440,118 C1180,174 890,74 560,126 C310,166 130,136 0,94 Z"
            fill={`url(#${gradIdA})`}
          />
          <path
            d="M0,264 C320,214 680,316 1020,256 C1220,220 1350,236 1440,260 L1440,380 L0,380 Z"
            fill={`url(#${gradIdB})`}
          />
        </svg>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden"
    >
      <svg
        className="absolute inset-0 w-full h-full"
        viewBox="0 0 1440 360"
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={gradIdA} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--wave-teal-soft)" stopOpacity="0.55" />
            <stop offset="60%" stopColor="var(--wave-ice)" stopOpacity="0.6" />
            <stop offset="100%" stopColor="var(--wave-white)" stopOpacity="0.4" />
          </linearGradient>
          <linearGradient id={gradIdB} x1="100%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="var(--wave-mist)" stopOpacity="0.6" />
            <stop offset="100%" stopColor="var(--wave-canvas)" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <path
          d="M0,44 C300,98 620,10 960,64 C1190,100 1340,68 1440,38 L1440,360 L0,360 Z"
          fill={`url(#${gradIdA})`}
        />
        <path
          d="M0,252 C360,298 710,198 1060,254 C1240,282 1360,266 1440,242 L1440,360 L0,360 Z"
          fill={`url(#${gradIdB})`}
        />
      </svg>
    </div>
  );
};
