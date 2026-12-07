/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        /* ── Healthcare Design System (adapted from DESIGN.md) ── */
        cream: {
          DEFAULT: '#FAF7F2',
          50: '#FDFCFA',
          100: '#FAF7F2',
          200: '#F2ECE2',
          300: '#E5DDD0',
        },
        accent: {
          DEFAULT: '#021245',                    /* #021245 — 17.87:1 AAA contrast with white text */
          hover: '#0F2F7A',                      /* #0F2F7A — 12.30:1 AAA contrast with white text */
          vivid: '#2F4FA8',                      /* #2F4FA8 — decorative borders/icons (7.01:1 cream, 7.49:1 white) */
          soft: '#E6ECFA',                       /* #E6ECFA — soft navy tint (15.10:1 AAA with #021245 text) */
          border: '#647FCF',                     /* #647FCF — 3.10:1+ UI border across cream, white & soft tint */
        },
        mint: {
          50: '#F2FBF8',
          100: '#E2F6EF',                        /* #E2F6EF — calming soft mint secondary surface */
          200: '#C8EFE3',                        /* #C8EFE3 — raised/active mint surface */
          300: '#9CDACA',                        /* #9CDACA */
          700: '#1D5E4F',
          900: '#134237',                        /* #134237 — 10.01:1 AA/AAA ink on soft mint */
        },
        ink: {
          DEFAULT: '#1E2420',                    /* #1E2420 — 14.79:1 on cream, 15.81:1 on white */
          body: '#363D38',                       /* #363D38 — 10.8:1 on cream/white */
          muted: '#575C58',                      /* #575C58 — 6.2:1+ on cream/white */
          border: '#8C857B',                     /* #8C857B — 3.41:1+ non-text UI border */
          divider: '#E6DFD5',                    /* #E6DFD5 — card/section hairline */
          /* Legacy aliases kept for incremental screen migration */
          heading: '#0C1F1D',
        },
        status: {
          successBg: '#DCFCE7',
          successInk: '#166534',                 /* 6.49:1 */
          warningBg: '#FEF9C3',
          warningInk: '#854D0E',                 /* 6.38:1 */
          dangerBg: '#FEF2F2',
          dangerInk: '#991B1B',                  /* 7.60:1 */
          dangerSolid: '#B91C1C',                /* 6.47:1 with white */
          infoBg: '#DBEAFE',
          infoInk: '#1E40AF',
        },

        /* ── Mapped legacy aliases -> Unified Healthcare Design System tokens ── */
        brand: {
          teal: '#021245',
          tealHover: '#0F2F7A',
          tint: '#E6ECFA',
          softTint: '#FAF7F2',
        },
        surface: {
          white: '#FFFFFF',
          subtle: '#FAF7F2',
          border: '#E6DFD5',
        },
        canto: {
          white: "#FFFFFF",
          surface: "#FAF7F2",
          teal: "#021245",
          "teal-hover": "#0F2F7A",
          "deep-teal": "#021245",
          "soft-teal": "#E6ECFA",
          primary: "#1E2420",
          secondary: "#575C58",
          border: "#E6DFD5",
          "border-subtle": "#EFE9E0",
          danger: "#B91C1C",
          warning: "#B45309",
          success: "#166534",
        }
      },
      fontFamily: {
        display: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        /* Type scale: DM Sans everywhere, 600 headings, 28-32px page title, 18-20px card title, 14px body floor */
        'ds-hero': ['clamp(1.75rem, 3vw, 2.125rem)', { lineHeight: '1.14', letterSpacing: '-0.02em', fontWeight: '600' }],
        'ds-h1': ['clamp(1.75rem, 2.2vw, 2rem)', { lineHeight: '1.18', letterSpacing: '-0.02em', fontWeight: '600' }],
        'ds-h2': ['1.25rem', { lineHeight: '1.25', letterSpacing: '-0.015em', fontWeight: '600' }],
        'ds-h3': ['1.125rem', { lineHeight: '1.3', letterSpacing: '-0.01em', fontWeight: '600' }],
        'ds-body-lg': ['0.9375rem', { lineHeight: '1.55', fontWeight: '400' }],
        'ds-body': ['0.875rem', { lineHeight: '1.55', fontWeight: '400' }],
        'ds-label': ['0.875rem', { lineHeight: '1.4', fontWeight: '600' }],
        'ds-caption': ['0.8125rem', { lineHeight: '1.45', fontWeight: '500' }],
        'ds-overline': ['0.6875rem', { lineHeight: '1.35', letterSpacing: '0.08em', fontWeight: '600' }],
      },
      spacing: {
        'ds-1': '0.25rem',  /* 4px */
        'ds-2': '0.5rem',   /* 8px */
        'ds-3': '0.75rem',  /* 12px */
        'ds-4': '1rem',     /* 16px */
        'ds-6': '1.25rem',  /* 20px — card padding step */
        'ds-8': '1.5rem',   /* 24px */
        'ds-12': '2rem',    /* 32px */
      },
      maxWidth: {
        'ds-content': '1120px',
      },
      boxShadow: {
        'card': '0 1px 3px 0 rgba(30, 36, 32, 0.04), 0 6px 20px -4px rgba(30, 36, 32, 0.05)',
        'card-hover': '0 4px 12px -2px rgba(30, 36, 32, 0.08), 0 12px 28px -6px rgba(2, 18, 69, 0.10)',
        'subtle': '0 1px 2px 0 rgba(30, 36, 32, 0.04)',
        'elevated': '0 16px 40px -8px rgba(30, 36, 32, 0.12)',
      },
      borderRadius: {
        'sm': '6px',
        'DEFAULT': '10px',
        'md': '12px',
        'lg': '14px',
        'xl': '18px',
        '2xl': '24px',
        '3xl': '28px',
      }
    },
  },
  plugins: [],
}
