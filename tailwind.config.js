/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        /* ── CANTO Navy & White Design System (DESIGN.md) ── */
        canvas: {
          DEFAULT: '#F7F9FC',
          subtle: '#F1F5F9',
          hover: '#EEF2F7',
        },
        surface: {
          DEFAULT: '#FFFFFF',
          white: '#FFFFFF',
          subtle: '#F7F9FC',
          muted: '#F1F5F9',
          border: '#E3E8EF',
        },
        accent: {
          DEFAULT: '#021245',   /* Primary navy — 17.87:1 AAA with white */
          hover: '#0F2F7A',     /* Hover navy — 12.30:1 AAA with white */
          vivid: '#1D4ED8',     /* Mid-navy decorative border/focus accent */
          soft: '#E8EEFB',      /* Soft highlight surface with #021245 navy text */
          border: '#B8C8EC',    /* Soft navy highlight border */
        },
        navy: {
          DEFAULT: '#021245',
          hover: '#0F2F7A',
          soft: '#E8EEFB',
          border: '#B8C8EC',
        },
        editorial: {
          navy: '#071B45',
          navyMid: '#102D62',
          ink: '#101828',
          muted: '#667085',
        },
        clinical: {
          DEFAULT: '#021245',
          dark: '#071B45',
          soft: '#E8EEFB',
          border: '#B8C8EC',
        },
        pastel: {
          rose: '#FDF2F4',
          sky: '#EFF6FF',
          violet: '#F5F3FF',
          sand: '#FFF7ED',
          sage: '#F0F9FF',
          indigo: '#EEF2FF',
        },
        ink: {
          DEFAULT: '#0B1220',   /* Primary headings & high-contrast ink */
          body: '#334155',      /* Standard body copy */
          muted: '#556274',     /* Subtitles, labels, helper copy */
          icon: '#475569',      /* Default slate icon ink */
          border: '#CBD3DF',    /* Strong border / control border */
          divider: '#E3E8EF',   /* Card & hairline divider border */
        },
        status: {
          successBg: '#DCFCE7',
          successBorder: '#BBF7D0',
          successInk: '#166534',
          successSolid: '#15803D',
          warningBg: '#FEFCE8',
          warningBorder: '#FDE047',
          warningInk: '#854D0E',
          warningSolid: '#CA8A04',
          dangerBg: '#FEF2F2',
          dangerBorder: '#FECACA',
          dangerInk: '#991B1B',
          dangerSolid: '#B91C1C',
          infoBg: '#E8EEFB',
          infoBorder: '#B8C8EC',
          infoInk: '#021245',
        },
      },
      fontFamily: {
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      fontSize: {
        /* Single typeface: DM Sans everywhere. Headings 600; page title ~32px; card title ~20px; body 14px floor */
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
        'ds-6': '1.25rem',  /* 20px */
        'ds-8': '1.5rem',   /* 24px */
        'ds-12': '2rem',    /* 32px */
      },
      maxWidth: {
        'ds-content': '1200px',
      },
      boxShadow: {
        'card': '0 1px 3px 0 rgba(11, 18, 32, 0.04), 0 6px 20px -4px rgba(11, 18, 32, 0.05)',
        'card-hover': '0 4px 12px -2px rgba(11, 18, 32, 0.08), 0 12px 28px -6px rgba(2, 18, 69, 0.10)',
        'subtle': '0 1px 2px 0 rgba(11, 18, 32, 0.04)',
        'elevated': '0 16px 40px -8px rgba(11, 18, 32, 0.12)',
      },
      borderRadius: {
        'sm': '6px',
        'DEFAULT': '10px',
        'md': '12px',
        'lg': '14px',
        'xl': '18px',
        '2xl': '24px',
        '3xl': '28px',
      },
    },
  },
  plugins: [],
};
