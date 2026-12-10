# Theme tokens are the only source of color

Components never use a raw color, not even a one-off black or white: they use the theme contract's semantic tokens (surface, foreground, muted, status, rating…), and a lint rule fails the build otherwise. Each theme file copies an upstream palette under its own names, then maps it onto the contract, so a theme is one file and a custom theme only has to produce that mapping. The goal is that switching themes changes everything: if something doesn't change, it's a bug. The strictness (no exceptions, enforced by lint) and the two-layer theme files are the current means to that goal, and can change if a better one serves it.

## Considered Options

- **Tailwind's default palette with a dark mode**: faster to write, but colors would mean "blue-500" instead of "queued", and every new theme would mean touching components.
