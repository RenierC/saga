import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@convex/_generated/api'
import { CoverImage } from '@/components/saga/CoverImage'
import { PageLoading } from '@/components/saga/PageLoading'
import { CATEGORIES, getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { describeEvent, plural } from '@/lib/format'
import { PeriodPicker } from './PeriodPicker'
import { localKey, periodBounds, type PeriodMode } from './period'
import './activity.css'

export type Overview = FunctionReturnType<typeof api.activity.overview>
export type Genres = FunctionReturnType<typeof api.activity.genres>
type Title = Overview['journal'][number]
type GenreTitle = Genres['genres'][number]['titles'][number]
export type ActivityFilters = { mode: PeriodMode; dateKey: string; category: CategoryKey | 'all' }

const MODES: { key: PeriodMode; label: string }[] = [
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'year', label: 'Year' },
  { key: 'all', label: 'All time' },
]
const PAGE_SIZE = 10

const dateText = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function Cover({ url, category }: { url: string | null; category: CategoryKey }) {
  return (
    <span className="activity-cover relative">
      <CoverImage src={url} alt="" category={category} iconSize={18} />
    </span>
  )
}

function Chevron({ open, size = 16 }: { open: boolean; size?: number }) {
  return <ChevronRight className={open ? 'activity-chevron open' : 'activity-chevron'} size={size} />
}

function TitleRow({ title }: { title: Title }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="activity-row-wrap">
      <button
        className="activity-journal-row"
        aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} records for ${title.title}`}
        onClick={() => setOpen(!open)}
      >
        <Cover url={title.coverUrl} category={title.category} />
        <span className="activity-title">
          <strong>{title.title}</strong>
          <small>{getCategoryLabel(title.category)}</small>
        </span>
        <span className="activity-summary">{describeEvent(title.records[0]!.change, title.category)}</span>
        <span className="activity-dates">
          {dateText(title.latestAt)}
          <small>{plural(title.recordCount, 'record')}</small>
        </span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="activity-records">
          {title.records.map((record) => (
            <div className="activity-record" key={record.id}>
              <time>{dateText(record.at)}</time>
              <span>{describeEvent(record.change, title.category)}</span>
            </div>
          ))}
          {title.recordCount > title.records.length && (
            <p className="activity-subtle">
              Showing the latest {title.records.length} of {title.recordCount} records.
            </p>
          )}
          <Link className="activity-link" to={`/${title.category}/${title.itemId}`}>
            View title
          </Link>
        </div>
      )}
    </div>
  )
}

function GenreRow({ genre }: { genre: Genres['genres'][number] }) {
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState(PAGE_SIZE)
  return (
    <div className="activity-genre">
      <button className="activity-genre-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <strong>{genre.genre}</strong>
          <small>
            {genre.meanRating === null
              ? 'No saved ratings'
              : `Current saved mean ${Number(genre.meanRating.toFixed(1))}/10`}{' '}
            · {genre.ratedCount} rated · {genre.unratedCount} unrated
          </small>
        </span>
        <span className="activity-genre-count">
          {plural(genre.titleCount, 'title')} <Chevron open={open} size={15} />
        </span>
      </button>
      {open && (
        <div className="activity-genre-titles">
          {genre.titles.slice(0, visible).map((title: GenreTitle) => (
            <div className="activity-genre-title" key={title.itemId}>
              <Link to={`/${title.category}/${title.itemId}`}>
                <Cover url={title.coverUrl} category={title.category} />
                <span className="activity-title">
                  <strong>{title.title}</strong>
                  <small>
                    {getCategoryLabel(title.category)}
                    {title.rating === null ? '' : ` · ${title.rating}/10`}
                  </small>
                </span>
              </Link>
            </div>
          ))}
          {visible < genre.titles.length && (
            <button className="activity-link" onClick={() => setVisible(visible + PAGE_SIZE)}>
              Show more titles
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Additions({ titles }: { titles: Title[] }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="activity-additions">
      <button className="activity-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron open={open} /> Also added to library ({titles.length})
      </button>
      {open && (
        <div className="activity-panel">
          {titles.map((title) => (
            <TitleRow key={title.itemId} title={title} />
          ))}
        </div>
      )}
    </section>
  )
}

/** `/activity`: the chosen period and category, read live from the event log. */
export function ActivityPage() {
  const [filters, setFilters] = useState<ActivityFilters>(() => ({
    mode: 'month',
    dateKey: localKey(new Date()),
    category: 'all',
  }))
  const period = {
    ...periodBounds(filters.mode, filters.dateKey),
    ...(filters.category === 'all' ? {} : { category: filters.category }),
  }
  const overview = useQuery(api.activity.overview, period)
  const genres = useQuery(api.activity.genres, period)
  return (
    <ActivityOverview
      filters={filters}
      onFilters={(change) => setFilters((current) => ({ ...current, ...change }))}
      overview={overview}
      genres={genres}
    />
  )
}

export function ActivityOverview({
  filters,
  onFilters,
  overview,
  genres,
}: {
  filters: ActivityFilters
  onFilters: (change: Partial<ActivityFilters>) => void
  overview: Overview | undefined
  genres: Genres | undefined
}) {
  const { mode, dateKey, category } = filters
  const [visible, setVisible] = useState(PAGE_SIZE)
  const journal = overview?.journal ?? []
  return (
    <div className="activity-scroll">
      <main className="activity-page">
        <header className="activity-header">
          <h1>Activity</h1>
        </header>
        <div className="activity-filters">
          <div className="activity-period">
            <div className="activity-modes" role="group" aria-label="Period">
              {MODES.map((option) => (
                <button
                  key={option.key}
                  aria-pressed={mode === option.key}
                  onClick={() => {
                    setVisible(PAGE_SIZE)
                    onFilters({ mode: option.key })
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <PeriodPicker
              mode={mode}
              dateKey={dateKey}
              onChange={(value) => {
                setVisible(PAGE_SIZE)
                onFilters({ dateKey: value })
              }}
            />
          </div>
          <div className="activity-categories">
            <div role="group" aria-label="Media category">
              <button
                aria-pressed={category === 'all'}
                onClick={() => {
                  setVisible(PAGE_SIZE)
                  onFilters({ category: 'all' })
                }}
              >
                All
              </button>
              {CATEGORIES.map(({ key }) => (
                <button
                  key={key}
                  aria-pressed={category === key}
                  onClick={() => {
                    setVisible(PAGE_SIZE)
                    onFilters({ category: key })
                  }}
                >
                  {getCategoryLabel(key)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <a className="activity-jump" href="#genre-breakdown">
          Jump to genres ↓
        </a>
        {!overview ? (
          <PageLoading label="Loading activity…" />
        ) : (
          <>
            <div className="activity-totals">
              <span>
                <strong>{overview.totals.episodes}</strong> {overview.totals.episodes === 1 ? 'episode' : 'episodes'}{' '}
                watched
              </span>
              <span>
                <strong>{overview.totals.completions}</strong>{' '}
                {overview.totals.completions === 1 ? 'completion' : 'completions'} logged
              </span>
              <span>
                <strong>{overview.totals.progress}</strong> progress{' '}
                {overview.totals.progress === 1 ? 'update' : 'updates'}
              </span>
              <span>
                <strong>{overview.totals.additions}</strong> {overview.totals.additions === 1 ? 'title' : 'titles'}{' '}
                added
              </span>
            </div>
            {overview.truncated && (
              <p className="activity-subtle">This period has more events than can be shown; the newest are included.</p>
            )}
            <div className="activity-columns">
              <section id="on-record" tabIndex={-1}>
                <div className="activity-section-heading">
                  <h2>On record</h2>
                  <small>
                    {Math.min(visible, journal.length)} of {plural(journal.length, 'title')}
                  </small>
                </div>
                <div className="activity-panel">
                  {journal.length ? (
                    journal.slice(0, visible).map((title) => <TitleRow key={title.itemId} title={title} />)
                  ) : (
                    <p className="activity-empty">No records for these filters. Try another period or All time.</p>
                  )}
                </div>
                {visible < journal.length && (
                  <button className="activity-link activity-more" onClick={() => setVisible(visible + PAGE_SIZE)}>
                    Load more
                  </button>
                )}
                {overview.additions.length > 0 && <Additions titles={overview.additions} />}
              </section>
              <section id="genre-breakdown" tabIndex={-1}>
                <div className="activity-section-heading">
                  <h2>Genre breakdown</h2>
                  <a className="activity-back" href="#on-record">
                    Back to records ↑
                  </a>
                </div>
                <div className="activity-genre-panel">
                  <p className="activity-subtle">Distinct titles with recorded evidence · current saved ratings</p>
                  {!genres ? (
                    <p className="activity-subtle">Loading genres…</p>
                  ) : genres.genres.length ? (
                    genres.genres.map((genre) => <GenreRow key={genre.genre} genre={genre} />)
                  ) : (
                    <p className="activity-empty">
                      {genres.eligibleTitleCount
                        ? 'These titles have no saved genres yet.'
                        : 'No genre breakdown for these filters yet.'}
                    </p>
                  )}
                  {genres && (
                    <p className="activity-subtle">
                      {genres.missingGenreTitleCount} of {plural(genres.eligibleTitleCount, 'title')} with recorded
                      progress or completion {genres.missingGenreTitleCount === 1 ? 'has' : 'have'} no saved genres.
                    </p>
                  )}
                  <details>
                    <summary>About these figures</summary>
                    <p>
                      Genres count titles you watched episodes of, made progress in or finished; not every change
                      qualifies. A title can appear in more than one genre. Ratings are your current saved ratings;
                      missing genres and unrated titles do not mean dislike.
                    </p>
                    <p>Entries show when you logged an update, not necessarily when you watched or read it.</p>
                  </details>
                </div>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
