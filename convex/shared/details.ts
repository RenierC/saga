// The details merge: what a provider result would change on an item, field by field. Your edits win, so a field
// the item already has is kept unless you name it to replace. Pure, so the server (`model/details.ts` applies it),
// the "Find on a provider" preview and the agent CLI's dry run all read the same diff.
import type { Infer } from 'convex/values'
import type { details as detailsValidator } from '../schema'
import * as valid from './validators'

export type Details = Infer<typeof detailsValidator>

/** An item's details as the merge reads them (the shape `items.get` returns). `coverKind` says whether the item
 * shows a cover; an upload counts as one even when its URL no longer resolves. */
export type ItemDetails = {
  category: Details['category']
  title: string
  year: number | null
  description: string | null
  genres: string[]
  details: Details
  coverKind: 'url' | 'upload' | null
  coverUrl: string | null
}

/** A provider result: its lookup, plus the picked result's title when linking. */
export type Found = {
  title?: string
  year?: number
  description?: string
  genres?: string[]
  coverUrl?: string
  details?: Details
}

type Value = string | number | string[]

/** One detail the result would change: 'cover', 'title', 'year', 'description', 'genres' or a details key. `mine` is
 * the item's own value, null when it has none (the result fills it); otherwise the result replaces it only when
 * named. A result value that fails validation, or equals the item's, is no change. */
export type DetailChange = { field: string; mine: Value | null; theirs: Value }

/** The changes a result would make, in the order the preview lists them. */
export function detailChanges(item: ItemDetails, found: Found): DetailChange[] {
  const genres = valid.lenient(() => valid.genres(found.genres ?? []))
  const mine = item.details as Record<string, Value | undefined>
  const theirs = found.details?.category === item.category ? (found.details as Record<string, Value | undefined>) : {}
  const rows: (DetailChange | null)[] = [
    row(
      'cover',
      item.coverKind ? (item.coverUrl ?? '') : null,
      found.coverUrl && valid.lenient(() => valid.httpsUrl(found.coverUrl!)),
    ),
    row('title', item.title, found.title !== undefined ? valid.lenient(() => valid.title(found.title!)) : null),
    row(
      'year',
      item.year,
      valid.lenient(() => valid.year(found.year ?? null)),
    ),
    row(
      'description',
      item.description,
      valid.lenient(() => valid.description(found.description ?? null)),
    ),
    row('genres', item.genres.length ? item.genres : null, genres?.length ? genres : null),
    ...Object.keys(theirs)
      .filter((key) => key !== 'category')
      .map((key) =>
        row(
          key,
          mine[key] ?? null,
          theirs[key] === undefined
            ? null
            : valid.lenient(() => valid.details({ category: item.category, [key]: theirs[key] })[key]),
        ),
      ),
  ]
  return rows.filter((change) => change !== null)
}

/** The changes a link applies: every fill, and the replacements named in `replace`. */
export function taken(changes: DetailChange[], replace: string[]) {
  return changes.filter((change) => change.mine === null || replace.includes(change.field))
}

function row(field: string, mine: Value | null, theirs: Value | null | undefined | '' | false): DetailChange | null {
  if (theirs === null || theirs === undefined || theirs === '' || theirs === false) return null
  return JSON.stringify(mine) === JSON.stringify(theirs) ? null : { field, mine, theirs }
}
