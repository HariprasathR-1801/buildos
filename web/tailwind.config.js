/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx}",
    "./components/**/*.{js,jsx}",
    "./lib/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "var(--font-tamil)", "system-ui", "sans-serif"],
      },
      colors: {
        brand: {
          navy: "#0F172A",
          slate: "#1E293B",
          amber: "#F59E0B",
          amberHover: "#D97706",
          surface: "#F8FAFC",
        },
      },
    },
  },
  plugins: [],
};
