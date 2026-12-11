import { v, type Infer } from 'convex/values'

/** Where an item's details come from: a provider and its id there, with the provider's page when known. Stored as
 * `items.source`; the CLI and the provider actions pass the same shape. */
export const source = v.object({ provider: v.string(), id: v.string(), url: v.optional(v.string()) })
export type Source = Infer<typeof source>

/** The key a source is known by in the library, unique per category ('games:steam:1145360'): the server finds an
 * item by it, the palette and "Find on a provider" match hits to items with it, and the CLI spots a repeated line. */
export function sourceKey(category: string, source: { provider: string; id: string }) {
  return `${category}:${source.provider}:${source.id}`
}
