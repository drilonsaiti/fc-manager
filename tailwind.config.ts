import type { Config } from "tailwindcss";

/**
 * One palette for the whole product. It is the landing page's: a pitch at night, chalk lines,
 * and the referee's yellow for the one thing to do next. Change a colour here and it changes everywhere.
 * Every text colour has at least 5:1 contrast on every background.
 */
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ground: "#08120c",   // page
        panel: "#0f2017",    // cards, lists, dialogs
        raised: "#182d21",   // fields, secondary buttons
        line: "rgba(239, 234, 220, 0.12)",
        chalk: "#f3efe3",    // main text
        soft: "#bcc7bd",     // secondary text
        muted: "#93a197",    // labels, hints
        card: "#ffd84d",     // main action, "you are here"
        ink: "#0d1510",      // text on yellow, green, orange and chalk
        yes: "#4fd07f",      // available, win, saved
        maybe: "#ff9f4a",    // maybe, warning
        no: "#ff7a6b",       // unavailable, loss, delete, error
        paper: "#efeadc",    // the light public pages
        "paper-soft": "#565f57",
      },
      fontFamily: {
        sans: ["Onest", "system-ui", "sans-serif"],
        display: ["Oswald", "'Arial Narrow'", "Impact", "sans-serif"],
      },
      animation: {
        "slide-up": "slideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)",
        "fade-in": "fadeIn 0.15s ease-out",
      },
      keyframes: {
        slideUp: { "0%": { transform: "translateY(12px)", opacity: "0" }, "100%": { transform: "translateY(0)", opacity: "1" } },
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
      },
    },
  },
  plugins: [],
};
export default config;
