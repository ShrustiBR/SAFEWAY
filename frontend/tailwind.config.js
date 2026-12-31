/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      colors: {
        bg: v('bg'), panel: v('panel'), panel2: v('panel2'), line: v('line'),
        ink: v('ink'), muted: v('muted'),
        accent: v('accent'), safe: v('safe'), moderate: v('moderate'), caution: v('caution'),
        danger: v('danger'), info: v('info'),
      },
      boxShadow: { card: '0 8px 30px -12px rgb(0 0 0 / 0.45)', glow: '0 0 0 6px rgb(255 23 68 / 0.18)' },
      keyframes: {
        pulsering: { '0%': { transform: 'scale(1)', opacity: '0.7' }, '100%': { transform: 'scale(1.6)', opacity: '0' } },
        rise: { '0%': { transform: 'translateY(8px)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
      },
      animation: { pulsering: 'pulsering 1.6s ease-out infinite', rise: 'rise .35s ease-out both' },
    },
  },
  plugins: [],
}
