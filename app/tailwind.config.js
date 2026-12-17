/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        efb: {
          bg: '#0B0F19',
          card: '#111827',
          elevated: '#182235',
          border: '#1F2937',
          cyan: '#38BDF8',
          amber: '#F59E0B',
          radar: '#10B981',
          danger: '#EF4444',
        },
        cx: {
          jade: '#006564',
          jadeLight: '#008987',
          jadeDark: '#004B4A',
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'SF Mono', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
