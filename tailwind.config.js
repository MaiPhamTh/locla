/** @type {import('tailwindcss').Config} */

// Theme colours are CSS variables holding "R G B" channels (see src/index.css), so utilities such as
// `bg-surface/85` keep working. Brand colours below (lixi, gold, jade, peach, plum) are fixed on purpose:
// they colour buttons, the envelope artwork and other fills that look the same in light and dark.
const themed = (name) => `rgb(var(--${name}) / <alpha-value>)`

export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Be Vietnam Pro"', 'sans-serif'],
        body: ['"Be Vietnam Pro"', 'sans-serif'],
      },
      colors: {
        // Theme-aware (change with light/dark).
        page: themed('page'),
        surface: themed('surface'),
        'surface-muted': themed('surface-muted'),
        'surface-strong': themed('surface-strong'),
        fg: themed('fg'),
        'fg-muted': themed('fg-muted'),
        accent: themed('accent'),
        success: themed('success'),
        'success-soft': themed('success-soft'),
        'warn-soft': themed('warn-soft'),
        'danger-soft': themed('danger-soft'),
        // Fixed brand colours.
        plum: '#3B0F18',
        lixi: { 400: '#F2555B', 500: '#DE2F39', 600: '#C5222E', 700: '#9E1822' },
        gold: { 100: '#FFF1BF', 200: '#FFE17A', 300: '#FFCF3E', 400: '#F7B500' },
        peach: { 100: '#FFE3E6', 300: '#FF9FAE' },
        jade: { 100: '#D5F5EE', 500: '#14A58F', 600: '#0E8573', 700: '#0A6B5C' },
      },
      boxShadow: {
        pop: '0 10px 0 -2px rgba(158, 24, 34, 0.18), 0 18px 40px -12px rgba(158, 24, 34, 0.35)',
        card: 'var(--shadow-card)',
      },
      keyframes: {
        bob: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
      },
      animation: {
        bob: 'bob 3.2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
