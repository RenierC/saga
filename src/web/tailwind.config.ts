import type { Config } from "tailwindcss"

// Tailwind v4 ignores most of this file. Theme tokens are defined in CSS (command.css).
// This file is kept only for the sidebar-prefixed utilities that shadcn generates
// via @theme inline in styles.css.
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
} satisfies Config;
