/** True only for the selected Steam app's unmodified header artwork. */
export function isSelectedSteamHeader(value: unknown, appId: string): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:'
      && ['shared.akamai.steamstatic.com', 'cdn.akamai.steamstatic.com'].includes(url.hostname)
      && url.pathname === `/store_item_assets/steam/apps/${appId}/header.jpg`
  } catch { return false }
}