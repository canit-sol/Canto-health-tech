/**
 * CANTO Health Tech — Unified Design System Tokens
 * Adapted from DESIGN.md for accessible clinical healthcare workflows:
 * - Warm cream canvas (#FAF7F2)
 * - WCAG AAA deep navy primary accent (#021245 / hover #0F2F7A, decorative #2F4FA8, soft tint #E6ECFA)
 * - Calming soft mint secondary surfaces (#E2F6EF / #C8EFE3)
 * - DM Sans across all headings (weight 600), body (14px floor), captions (13px floor), and controls (16px mobile)
 */

export const DESIGN_TOKENS = {
  colors: {
    canvas: {
      cream: '#FAF7F2',
      creamElevated: '#FDFCFA',
      white: '#FFFFFF',
      subtle: '#F5F1EA',
    },
    accent: {
      primary: '#021245',       // 17.87:1 WCAG AAA with #FFFFFF text; 16.72:1 on cream
      primaryHover: '#0F2F7A',  // 12.30:1 WCAG AAA with #FFFFFF text
      vivid: '#2F4FA8',         // Mid blue decorative borders & icons
      soft: '#E6ECFA',          // 15.10:1 WCAG AAA with #021245 text
      border: '#647FCF',        // 3.10:1+ WCAG 1.4.11 UI border contrast
    },
    mint: {
      surface: '#E2F6EF',       // 10.01:1 WCAG AAA with #134237 text
      raised: '#C8EFE3',        // 9.20:1 WCAG AAA with #134237 text
      border: '#9CDACA',
      ink: '#134237',
    },
    ink: {
      primary: '#1E2420',       // 14.79:1 on cream, 15.81:1 on white
      body: '#363D38',          // 10.8:1 on cream/white
      muted: '#575C58',         // 6.2:1+ on cream/white
      controlBorder: '#8C857B', // 3.41:1+ WCAG 1.4.11 UI border contrast
      divider: '#E6DFD5',
    },
    status: {
      success: { bg: '#DCFCE7', ink: '#166534', border: '#86EFAC' },
      warning: { bg: '#FEF9C3', ink: '#854D0E', border: '#FDE047' },
      danger: { bg: '#FEF2F2', ink: '#991B1B', border: '#FECACA', solid: '#B91C1C' },
      info: { bg: '#DBEAFE', ink: '#1E40AF', border: '#93C5FD' },
    },
  },
  fonts: {
    display: '"DM Sans", system-ui, -apple-system, sans-serif',
    sans: '"DM Sans", system-ui, -apple-system, sans-serif',
    mono: '"Geist Mono", ui-monospace, monospace',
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
    maxWidth: '1120px',
    cardPadding: '20px (1.25rem)',
    baseStep: '20px (1.25rem)',
    buttonHeight: '40px desktop / 44px mobile',
    tapTargetMin: '44px (mobile touch target)',
  },
  radii: {
    control: '12px',
    card: '20px',
    cardLarge: '24px',
    pill: '9999px',
  },
} as const;
