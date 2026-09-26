import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./features/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-display)"],
        ui: ["var(--font-ui)"],
        mono: ["var(--font-mono)"]
      },
      colors: {
        orange: {
          50: "var(--tk-orange-50)",
          // Same story as danger-100: the CSS var was already defined in
          // globals.css, just never mapped, so `border-orange-100` and
          // `hover:bg-orange-100` were silently no-ops.
          100: "var(--tk-orange-100)",
          500: "var(--tk-orange-500)",
          600: "var(--tk-orange-600)",
          700: "var(--tk-orange-700)"
        },
        navy: {
          600: "var(--tk-navy-600)",
          700: "var(--tk-navy-700)",
          800: "var(--tk-navy-800)",
          900: "var(--tk-navy-900)"
        },
        ink: {
          // Defined in globals.css all along but never mapped, so the many
          // `bg-ink-50` panels rendered with no background.
          50: "var(--tk-ink-50)",
          100: "var(--tk-ink-100)",
          200: "var(--tk-ink-200)",
          300: "var(--tk-ink-300)",
          400: "var(--tk-ink-400)",
          500: "var(--tk-ink-500)",
          600: "var(--tk-ink-600)",
          700: "var(--tk-ink-700)",
          900: "var(--tk-ink-900)"
        },
        success: {
          50: "var(--tk-success-50)",
          500: "var(--tk-success-500)",
          600: "var(--tk-success-600)",
          700: "var(--tk-success-700)"
        },
        danger: {
          50: "var(--tk-danger-50)",
          // 100 is the soft border that pairs with a danger-50 fill. It was
          // in the design system but missing here, so every
          // `border-danger-100` in the app compiled to nothing and those
          // alert boxes rendered borderless.
          100: "var(--tk-danger-100)",
          500: "var(--tk-danger-500)",
          700: "var(--tk-danger-700)"
        },
        warning: {
          50: "var(--tk-warning-50)",
          500: "var(--tk-warning-500)",
          700: "var(--tk-warning-700)"
        },
        b2b: {
          50: "var(--tk-b2b-50)",
          500: "var(--tk-b2b-500)"
        }
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        pill: "var(--radius-pill)"
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        pop: "var(--shadow-pop)",
        orange: "var(--shadow-orange)"
      },
      transitionTimingFunction: {
        "tk-out": "cubic-bezier(.22,.61,.36,1)"
      }
    }
  },
  plugins: []
};

export default config;
