/** The key a source is known by in the library, unique per category ('games:steam:1145360'): the server finds an
 * item by it, the palette and "Find on a provider" match hits to items with it, and the CLI spots a repeated line. */
export function sourceKey(category: string, source: { provider: string; id: string }) {
  return `${category}:${source.provider}:${source.id}`
}
