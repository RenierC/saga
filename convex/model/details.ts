// Filling details from a provider: linking a source ("Find on a provider") and refilling blanks (fillDetails, "Refresh
// details"). Both apply the one merge in `shared/details.ts`, so what the preview and the CLI's dry run show is what
// gets written. Never touches the personal layer.
import type { MutationCtx } from '../_generated/server'
import type { ProviderDetails } from '../providers/types'
import { detailChanges, taken, type DetailChange, type Details, type ItemDetails } from '../shared/details'
import { sourceKey } from '../shared/sources'
import { titleSort } from '../shared/titles'
import * as valid from '../shared/validators'
import { deleteUpload } from './covers'
import { record } from './events'
import type { Source } from '../shared/sources'
import { searchText, type Item } from './items'

/** The item as the merge reads it. */
function own(item: Item): ItemDetails {
  return { ...item, coverKind: item.cover?.kind ?? null, coverUrl: item.cover?.kind === 'url' ? item.cover.url : null }
}

/** The item's details with the changes applied. */
function merged(item: Item, changes: DetailChange[]) {
  const value = (field: string) => changes.find((change) => change.field === field)?.theirs
  const title = (value('title') as string | undefined) ?? item.title
  const basics = new Set(['cover', 'title', 'year', 'description', 'genres'])
  const details = {
    ...item.details,
    ...Object.fromEntries(
      changes.filter(({ field }) => !basics.has(field)).map(({ field, theirs }) => [field, theirs]),
    ),
  } as Details
  return {
    title,
    titleSort: titleSort(title),
    searchText: searchText(title, details),
    year: (value('year') as number | undefined) ?? item.year,
    description: (value('description') as string | undefined) ?? item.description,
    genres: (value('genres') as string[] | undefined) ?? item.genres,
    details,
  }
}

const providerCover = (found: ProviderDetails) =>
  found.coverUrl ? valid.lenient(() => valid.httpsUrl(found.coverUrl!)) : null
/** The source's own page from a lookup, or undefined when it has none (or one that fails validation). */
const sourcePage = (found: ProviderDetails) =>
  (found.url && valid.lenient(() => valid.httpsUrl(found.url!))) || undefined
const providerRating = (found: ProviderDetails) =>
  valid.lenient(() => valid.providerRating(found.providerRating ?? null))

/** The provider details fill: fills only what is still empty, so your edits always win. A cover you removed stays removed.
 * Returns what was filled (a field of the merge, or 'rating' for the provider rating). With `log`, a refill that
 * changed something is one `details` History event; one that changed nothing writes none. A source added as
 * provider:id (the agent CLI) gets its page here. */
export async function fillDetails(ctx: MutationCtx, item: Item, found: ProviderDetails, { log = false } = {}) {
  const fills = taken(detailChanges(own(item), found), []).filter(
    ({ field }) => field !== 'cover' || !item.providerCoverUrl,
  )
  const rating = item.providerRating ?? providerRating(found)
  const filled = [...fills.map(({ field }) => field), ...(rating !== item.providerRating ? ['rating'] : [])]
  const cover = fills.find(({ field }) => field === 'cover')?.theirs as string | undefined
  const now = Date.now()
  const { title: _title, titleSort: _sort, searchText: _search, ...details } = merged(item, fills)
  const page = item.source && !item.source.url ? sourcePage(found) : undefined
  await ctx.db.patch('items', item._id, {
    ...details,
    ...(page ? { source: { ...item.source!, url: page } } : {}),
    providerRating: rating,
    providerCoverUrl: item.providerCoverUrl ?? providerCover(found),
    ...(cover ? { cover: { kind: 'url' as const, url: cover } } : {}),
    enrichedAt: now,
    ...(log && filled.length ? { updatedAt: now } : {}),
  })
  if (log && filled.length) await record(ctx, item, { type: 'details' }, now)
  return filled
}

/** Makes a provider result the item's source ("Find on a provider"). An empty field is filled; one that has a value
 * is replaced only when named in `replace` (a field of the merge). The provider rating and cover are the new
 * source's. The personal layer (note, status, rating, progress, history) is never touched; the link is one History
 * event. */
export async function link(
  ctx: MutationCtx,
  item: Item,
  { source, found, replace }: { source: Source; found: ProviderDetails & { title: string }; replace: string[] },
) {
  if (replace.length > 20) throw new Error('Too many fields to replace')
  const page = source.url ?? sourcePage(found)
  const linked = valid.source(page ? { ...source, url: page } : source)
  const key = sourceKey(item.category, linked)
  const owner = await ctx.db
    .query('items')
    .withIndex('by_source', (q) => q.eq('sourceKey', key))
    .first()
  if (owner && owner._id !== item._id) throw new Error(`“${owner.title}” already has this source`)
  const changes = taken(detailChanges(own(item), found), replace)
  const cover = changes.find(({ field }) => field === 'cover')?.theirs as string | undefined
  const now = Date.now()
  await ctx.db.patch('items', item._id, {
    ...merged(item, changes),
    providerRating: providerRating(found),
    source: linked,
    sourceKey: key,
    providerCoverUrl: providerCover(found),
    ...(cover ? { cover: { kind: 'url' as const, url: cover } } : {}),
    enrichedAt: now,
    updatedAt: now,
  })
  if (cover) await deleteUpload(ctx, item)
  await record(ctx, item, { type: 'source', provider: linked.provider }, now)
}
