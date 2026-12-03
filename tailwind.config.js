/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          950: '#0a0b0f',
          900: '#101218',
          850: '#151821',
          800: '#1b1f2b',
          700: '#262b3b'
        },
        accent: {
          500: '#6366f1',
          400: '#818cf8',
          cyan: '#22d3ee'
        }
      }
    }
  },
  plugins: []
}
