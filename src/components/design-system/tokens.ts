/**
 * CANTO Health Tech — Unified Navy & White Design System Tokens
 * - Cool neutral page background (#F7F9FC) and pure white cards (#FFFFFF)
 * - Clean slate hairline borders (#E3E8EF, strong #CBD3DF)
 * - Deep navy primary accent (#021245 / hover #0F2F7A) and soft highlight (#E8EEFB + navy text)
 * - Slate icons (#475569, navy #021245 when active)
 * - Status colors strictly reserved for statuses (success, warning, danger)
 * - Single font: DM Sans across every screen (headings weight 600, ~32px page title, ~20px card title)
 */

export const DESIGN_TOKENS = {
  colors: {
    canvas: {
      page: '#F7F9FC',
      surface: '#FFFFFF',
      subtle: '#F1F5F9',
    },
    accent: {
      primary: '#021245',       // 17.87:1 WCAG AAA with #FFFFFF text
      primaryHover: '#0F2F7A',  // 12.30:1 WCAG AAA with #FFFFFF text
      soft: '#E8EEFB',          // Soft highlight surface with #021245 navy text
      border: '#B8C8EC',        // Soft highlight border
    },
    ink: {
      primary: '#0B1220',       // Headings & high-contrast labels
      body: '#334155',          // Standard body copy
      muted: '#556274',         // Subtitles, helper text, metadata
      icon: '#475569',          // Default slate icon color (navy when active)
      border: '#E3E8EF',        // Standard borders & dividers
      borderStrong: '#CBD3DF',  // Stronger control borders
    },
    status: {
      success: { bg: '#DCFCE7', ink: '#166534', border: '#BBF7D0', solid: '#15803D' },
      warning: { bg: '#FEFCE8', ink: '#854D0E', border: '#FDE047', solid: '#CA8A04' },
      danger: { bg: '#FEF2F2', ink: '#991B1B', border: '#FECACA', solid: '#B91C1C' },
      info: { bg: '#E8EEFB', ink: '#021245', border: '#B8C8EC' },
    },
  },
  fonts: {
    sans: '"DM Sans", system-ui, -apple-system, sans-serif',
  },
  typeScale: {
    hero: 'clamp(1.75rem, 3vw, 2.125rem) / 1.14 · DM Sans 600 · -0.02em',
    h1: 'clamp(1.75rem, 2.2vw, 2rem) (28px–32px) / 1.18 · DM Sans 600 · -0.02em',
    h2: '1.25rem (20px) / 1.25 · DM Sans 600 · -0.015em',
    h3: '1.125rem (18px) / 1.3 · DM Sans 600 · -0.01em',
    bodyLg: '0.9375rem (15px) / 1.55 · DM Sans 400',
    body: '0.875rem (14px floor) / 1.55 · DM Sans 400',
    label: '0.875rem (14px) / 1.4 · DM Sans 600',
    caption: '0.8125rem (13px floor) / 1.45 · DM Sans 500',
    overline: '0.6875rem (11px) / 1.35 · DM Sans 600 · +0.08em uppercase',
  },
  spacing: {
    maxWidth: '1200px',
    cardPadding: '20px (1.25rem)',
    baseStep: '20px (1.25rem)',
    buttonHeight: '40px desktop / 44px mobile',
    tapTargetMin: '44px (mobile touch target)',
  },
  radii: {
    control: '12px',
    card: '16px',
    cardLarge: '20px',
    pill: '9999px',
  },
} as const;
