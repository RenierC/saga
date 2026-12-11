// When two titles are the same title: as the library sorts them (`titleSort`, stored per item), and as a match
// ignores punctuation too (the CLI finding an item by name, the games search pairing Wikidata with Steam).

/** Accent- and case-insensitive key for title ordering. Stored as `items.titleSort`, so changing it needs a backfill. */
export function titleSort(title: string) {
  return title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

/** The sort key with punctuation and spacing folded: letters and digits of any script, one space between words. */
export function titleKey(title: string) {
  return titleSort(title)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function sameTitle(a: string, b: string) {
  return titleKey(a) === titleKey(b)
}
