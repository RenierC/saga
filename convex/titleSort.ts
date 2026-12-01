// Old-shape title sort key; the same rule as the new items model (session 3 deletes this file).
export { titleSort as titleSortKeyV1 } from './model/items'

// Internal index projections are not part of public item responses.
export function withoutGallerySortFields<T extends { titleSortV1?: string; ratingSortV1?: number; galleryUpdatedAtV1?: number }>(item: T) {
  const { titleSortV1: _title, ratingSortV1: _rating, galleryUpdatedAtV1: _updated, ...publicItem } = item
  return publicItem
}
