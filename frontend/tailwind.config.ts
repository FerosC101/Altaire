import type { Config } from "tailwindcss";

/**
 * ALTAIR design tokens - "Journal print".
 *
 * Navy ink (#1B233B) for text and rules, red (#D14736) only for the primary
 * action and the recommended/selected item, yellow (#E7BB14) only as a
 * highlighter fill (never text), off-white paper (#F7F6F4) behind white panels
 * with a 1px grey stroke (#A1A0A0). Square 2px corners, no shadows, no
 * gradients: rules and typography carry the structure.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          50: "var(--ink-50)",
          100: "var(--ink-100)",
          200: "var(--ink-200)",
          300: "var(--ink-300)",
          400: "var(--ink-400)",
          500: "var(--ink-500)",
          600: "var(--ink-600)",
          700: "var(--ink-700)",
          800: "var(--ink-800)",
          900: "var(--ink-900)",
        },
        surface: "var(--surface)",
        elevated: "var(--elevated)",
        sunken: "var(--sunken)",
        line: "var(--line)",
        "line-soft": "var(--line-soft)",
        highlight: "var(--highlight)",
        accent: {
          DEFAULT: "var(--accent)",
          soft: "var(--accent-soft)",
          ink: "var(--accent-ink)",
        },
        positive: "var(--positive)",
        caution: "var(--caution)",
        critical: "var(--critical)",
        neutral: "var(--neutral-status)",
      },
      fontFamily: {
        serif: ["var(--font-serif)"],
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.04em" }],
      },
      borderRadius: { sm: "2px", DEFAULT: "2px", md: "2px", lg: "2px", xl: "2px" },
      boxShadow: {
        card: "none",
        raised: "none",
      },
      keyframes: {
        pulseSoft: { "0%,100%": { opacity: "1" }, "50%": { opacity: "0.45" } },
        slideIn: { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "none" } },
        sweep: { from: { transform: "translateX(-100%)" }, to: { transform: "translateX(300%)" } },
      },
      animation: {
        "pulse-soft": "pulseSoft 1.6s ease-in-out infinite",
        "slide-in": "slideIn 0.24s ease-out",
        sweep: "sweep 1.4s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
