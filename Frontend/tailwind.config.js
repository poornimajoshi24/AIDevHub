/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#FFFFFF',
        surface: '#F4F6F3',
        ink: '#18201B',
        muted: '#5B655E',
        line: '#DFE4DE',
        accent: { DEFAULT: '#1E6B47', hover: '#17583A', soft: '#E6F1EA' },
        warn: { DEFAULT: '#A86412', soft: '#FBF1E2' },
        fail: { DEFAULT: '#B3261E', soft: '#FBE9E7' },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        // modular scale ~1.2
        xs: ['0.75rem', { lineHeight: '1.1rem' }],
        sm: ['0.875rem', { lineHeight: '1.35rem' }],
        base: ['1rem', { lineHeight: '1.6rem' }],
        lg: ['1.2rem', { lineHeight: '1.75rem' }],
        xl: ['1.44rem', { lineHeight: '1.9rem' }],
        '2xl': ['1.728rem', { lineHeight: '2.2rem' }],
        '3xl': ['2.4rem', { lineHeight: '2.8rem' }],
        '4xl': ['3.2rem', { lineHeight: '3.5rem' }],
      },
      borderRadius: { DEFAULT: '6px', md: '8px' },
      maxWidth: { prose: '68ch' },
    },
  },
  plugins: [],
};
