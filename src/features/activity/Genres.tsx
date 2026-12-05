import { useState } from 'react'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '@convex/_generated/api'
import { plural } from '@/lib/format'

type Genres = FunctionReturnType<typeof api.activity.genres>

/** Genres (decided: bars), by how many of the period's titles carry them; a click names the titles. Under three titles with genres there's nothing to
 * compare, so it says so in one line instead of listing ties. */
export function GenreSection({ genres, label }: { genres: Genres | undefined; label: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  if (!genres) return null
  const shown = all ? genres.genres : genres.genres.slice(0, 8)
  const withGenres = genres.eligibleTitleCount - genres.missingGenreTitleCount
  const max = Math.max(1, ...genres.genres.map((genre) => genre.titleCount))
  const rating = (mean: number | null) =>
    mean === null ? (
      <span className="text-muted-foreground">–</span>
    ) : (
      <span className="text-rating">★ {mean.toFixed(1)}</span>
    )
  return (
    <section aria-labelledby="sg-genres" className="space-y-3 self-start @4xl:col-start-2">
      <h2 id="sg-genres" className="t-section">
        Genres
      </h2>
      {withGenres < 3 ? (
        <p className="t-body text-muted-foreground">
          Too few titles with genres in {label} to compare ({withGenres} of {genres.eligibleTitleCount}).
        </p>
      ) : (
        <>
          <p className="t-body text-muted-foreground">
            What the {plural(withGenres, 'title')} you made progress in or finished were, and how you rated them.
            {genres.missingGenreTitleCount > 0 && ` ${genres.missingGenreTitleCount} more have no genres yet.`}
          </p>
          <ol className="space-y-2">
            {shown.map((genre) => (
              <li key={genre.genre}>
                <button
                  type="button"
                  aria-expanded={open === genre.genre}
                  onClick={() => setOpen(open === genre.genre ? null : genre.genre)}
                  className="-mx-1.5 block w-[calc(100%+0.75rem)] space-y-1 rounded-md px-1.5 py-1 text-left hover:bg-hover"
                >
                  <span className="flex items-baseline gap-2">
                    <span className="t-body min-w-0 flex-1 truncate">{genre.genre}</span>
                    <span className="t-value text-muted-foreground">{genre.titleCount}</span>
                    <span className="t-value w-12 text-right">{rating(genre.meanRating)}</span>
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-foreground/10">
                    <span
                      className="block h-full rounded-full bg-status-active/70"
                      style={{ width: `${(genre.titleCount / max) * 100}%` }}
                    />
                  </span>
                </button>
                {open === genre.genre && <p className="t-label pt-1">{genre.titles.map((t) => t.title).join(', ')}</p>}
              </li>
            ))}
          </ol>
          {genres.genres.length > 8 && (
            <button type="button" className="t-label hover:text-foreground" onClick={() => setAll((value) => !value)}>
              {all ? 'Fewer' : `All ${genres.genres.length} genres`}
            </button>
          )}
        </>
      )}
    </section>
  )
}
