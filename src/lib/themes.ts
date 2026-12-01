/** The only list of themes. Each id has a file in `styles/themes/` that sets the token contract under `[data-theme="<id>"]`. */
export const THEMES = [
  { id: 'kanagawa', label: 'Kanagawa', scheme: 'dark' },
  { id: 'catppuccin', label: 'Catppuccin Mocha', scheme: 'dark' },
  { id: 'catppuccin-latte', label: 'Catppuccin Latte', scheme: 'light' },
  { id: 'tokyo-night', label: 'Tokyo Night', scheme: 'dark' },
] as const

export type ThemeId = (typeof THEMES)[number]['id']
/** The theme with this id, or the default (the first) for an unknown or missing id. */
export function themeOf(id: string | null | undefined) {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0]
}
