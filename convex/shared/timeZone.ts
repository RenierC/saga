// The library's time zone, which decides the local day of every event. The app stores it when it first opens.

/** The stored zone, or UTC until the app has opened once. */
export function zoneOr(stored: string | null) {
  return stored ?? 'UTC'
}
