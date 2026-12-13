/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Be Vietnam Pro"', 'sans-serif'],
        body: ['"Be Vietnam Pro"', 'sans-serif'],
      },
      colors: {
        cream: { 50: '#FFFBF2', 100: '#FFF4DE', 200: '#FFE8BD' },
        ink: { DEFAULT: '#3B0F18', soft: '#7A4A52' },
        lixi: { 400: '#F2555B', 500: '#E0313B', 600: '#C5222E', 700: '#9E1822' },
        gold: { 100: '#FFF1BF', 200: '#FFE17A', 300: '#FFCF3E', 400: '#F7B500' },
        peach: { 100: '#FFE3E6', 300: '#FF9FAE' },
        jade: { 100: '#D5F5EE', 500: '#14A58F', 600: '#0E8573', 700: '#0A6B5C' },
      },
      boxShadow: {
        pop: '0 10px 0 -2px rgba(158, 24, 34, 0.18), 0 18px 40px -12px rgba(158, 24, 34, 0.35)',
        card: '0 1px 0 rgba(255,255,255,0.8) inset, 0 12px 32px -16px rgba(122, 74, 82, 0.35)',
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
