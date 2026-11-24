// V1: Unicode compatibility decomposition, combining-mark removal, and
// locale-independent lowercase. Remaining code points use Convex index order;
// digits remain lexical. Equal keys use the implicit ascending creation/id tie.
export function titleSortKeyV1(title: string): string {
  return title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

// Internal index projections are not part of public item responses.
export function withoutGallerySortFields<T extends { titleSortV1?: string; ratingSortV1?: number; galleryUpdatedAtV1?: number }>(item: T) {
  const { titleSortV1: _title, ratingSortV1: _rating, galleryUpdatedAtV1: _updated, ...publicItem } = item
  return publicItem
}
