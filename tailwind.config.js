/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          teal: '#0F6B5E',
          tealHover: '#0D5B50',
          tint: '#E6F4F1',
          softTint: '#F0FDFA',
        },
        surface: {
          white: '#FFFFFF',
          subtle: '#F7F9F8',
          border: '#E5ECEA',
        },
        ink: {
          heading: '#0C1F1D',
          body: '#4B5E5B',
          muted: '#5C706D',
        },
        canto: {
          white: "#FFFFFF",
          surface: "#F7FAF9",
          teal: "#0D817C",
          "teal-hover": "#0b6e6a",
          "deep-teal": "#126B68",
          "soft-teal": "#E6F3F1",
          primary: "#193638",
          secondary: "#667A7B",
          border: "#E5ECEB",
          "border-subtle": "#EEF3F2",
          danger: "#DC2626",
          warning: "#D97706",
          success: "#0D817C",
        }
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', '"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        'subtle': '0 1px 2px 0 rgba(25, 54, 56, 0.04)',
        'elevated': '0 4px 16px -2px rgba(25, 54, 56, 0.06)',
      },
      borderRadius: {
        'sm': '4px',
        'DEFAULT': '6px',
        'md': '8px',
        'lg': '10px',
        'xl': '12px',
      }
    },
  },
  plugins: [],
}
