/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Cormorant Garamond"', "Georgia", "serif"],
        sans: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      colors: {
        hl: {
          deep: "#091811",
          rail: "#0F2118",
          green: "#1B3828",
          "green-mid": "#2C4E3A",
          ivory: "#F5F1EB",
          "ivory-deep": "#EDE8DF",
          gold: "#C9952A",
          heather: "#6B4F8A",
          ink: "#1B2E22",
          secondary: "#5C6755",
          muted: "#8A8377",
          border: "#E3DED5",
          subtle: "#F0EBE3",
          success: "#2C6E49",
          warning: "#B45309",
          danger: "#B83227",
        },
      },
      boxShadow: {
        card: "0 1px 3px rgba(27,46,34,0.05), 0 4px 12px rgba(27,46,34,0.04)",
        drawer: "-8px 0 32px rgba(9,24,17,0.14)",
        modal: "0 16px 40px rgba(9,24,17,0.22)",
      },
    },
  },
  plugins: [],
};
