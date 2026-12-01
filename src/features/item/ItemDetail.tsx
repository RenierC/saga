import { useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import type { FunctionArgs } from 'convex/server'
import { api } from '@convex/_generated/api'
import { EmptyState } from '@/components/saga/EmptyState'
import { Lightbox } from '@/components/saga/Lightbox'
import { StarRating } from '@/components/saga/StarRating'
import { StatusPicker } from '@/components/saga/StatusPicker'
import { Skeleton } from '@/components/ui/skeleton'
import { categoryOf, PROVIDER_LABELS } from '@/lib/categories'
import { CoverDrawer } from './CoverDrawer'
import { EditDetailsDrawer } from './EditDetailsDrawer'
import { History } from './History'
import { DetailPageFrame, ItemFrame, type Fact } from './ItemFrame'
import { Notes } from './Notes'
import { CompletionCount } from './progress/CompletionCount'
import { EpisodeTracker } from './progress/EpisodeTracker'
import { PageProgress } from './progress/PageProgress'
import { PlayLog } from './progress/PlayLog'

type PersonalChange = FunctionArgs<typeof api.items.update>['change']

function formatFact(key: string, value: unknown) {
  if (key === 'runtime' && typeof value === 'number') return `${Math.floor(value / 60)}h ${value % 60}m`
  return String(value)
}

/** The detail page for any category (`/:category/:id`): one frame, with the progress control that category needs. */
export function ItemDetail() {
  const { category, id = '' } = useParams()
  const item = useQuery(api.items.get, { id })
  const update = useMutation(api.items.update)
  const navigate = useNavigate()
  const { search } = useLocation()
  const [overlay, setOverlay] = useState<'cover' | 'lightbox' | 'details' | null>(null)
  const coverButtonRef = useRef<HTMLButtonElement | null>(null)
  const back = () => {
    void navigate(`/${category}${search}`)
  }

  if (item === undefined)
    return (
      <div className="space-y-4 p-5">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-32" />
      </div>
    )
  if (!item || item.category !== category)
    return (
      <DetailPageFrame onBack={back}>
        <EmptyState title="Item not found" />
      </DetailPageFrame>
    )

  const personal = (change: PersonalChange, failure: string) =>
    update({ id: item._id, change }).catch(() => {
      toast.error(failure)
    })
  const stored = item.details as Record<string, unknown>
  const facts: Fact[] = [
    ...categoryOf(item.category)
      .fields.filter((field) => stored[field.key] !== undefined)
      .map((field) => ({
        label: field.label.replace(/ \(.*\)$/, ''),
        value: formatFact(field.key, stored[field.key]),
      })),
    ...(item.genres.length ? [{ label: 'Genres', value: item.genres.join(', ') }] : []),
    ...(item.providerRating
      ? [
          {
            label: `${item.providerRating.label} rating`,
            value: (
              <>
                <strong className="font-semibold text-primary">{item.providerRating.value.toFixed(1)}</strong> / 10
              </>
            ),
          },
        ]
      : []),
  ]
  const totalOf = (key: string) => (typeof stored[key] === 'number' ? stored[key] : undefined)
  const progress =
    item.category === 'books' && item.progress.kind === 'page' ? (
      <PageProgress id={item._id} page={item.progress.page} totalPages={totalOf('totalPages')} />
    ) : item.category === 'games' && item.progress.kind === 'play' ? (
      <PlayLog
        key={item._id}
        id={item._id}
        playtimeHours={item.progress.playtimeHours}
        playedOn={item.progress.playedOn}
      />
    ) : item.category === 'series' || item.category === 'anime' ? (
      <EpisodeTracker
        id={item._id}
        category={item.category}
        source={item.source}
        totalEpisodes={totalOf('totalEpisodes')}
        totalSeasons={totalOf('totalSeasons')}
      />
    ) : null
  const providerLabel = item.source ? (PROVIDER_LABELS[item.source.provider] ?? item.source.provider) : null

  return (
    <DetailPageFrame
      onBack={back}
      onEdit={() => setOverlay('details')}
      overlays={
        <>
          <Lightbox
            src={item.coverUrl}
            alt={item.title}
            open={overlay === 'lightbox'}
            onClose={() => setOverlay(null)}
            returnFocusRef={coverButtonRef}
          />
          {overlay === 'cover' && (
            <CoverDrawer
              id={item._id}
              coverUrl={item.coverUrl}
              hasProviderCover={item.hasProviderCover}
              onClose={() => setOverlay(null)}
            />
          )}
          {overlay === 'details' && (
            <EditDetailsDrawer
              item={item}
              onChangeCover={() => setOverlay('cover')}
              onClose={() => setOverlay(null)}
              onRemoved={() => {
                setOverlay(null)
                back()
              }}
            />
          )}
        </>
      }
    >
      <ItemFrame
        category={item.category}
        title={item.title}
        year={item.year}
        coverUrl={item.coverUrl}
        providerHref={item.source?.url ?? null}
        providerLabel={providerLabel}
        description={item.description}
        facts={facts}
        coverButtonRef={coverButtonRef}
        onCoverClick={() => setOverlay('lightbox')}
        rating={
          <div className="flex items-center gap-2">
            <StarRating
              className="detail-rating"
              value={item.rating}
              onChange={(value) => void personal({ field: 'rating', value }, 'Rating could not be saved')}
              size="md"
              showValue
              showScaleLabel
            />
            {item.rating !== null && (
              <button
                type="button"
                className="detail-disclosure"
                onClick={() => void personal({ field: 'rating', value: null }, 'Rating could not be cleared')}
              >
                Clear rating
              </button>
            )}
          </div>
        }
        status={
          <StatusPicker
            value={item.status}
            onSelect={(value) => void personal({ field: 'status', value }, 'Status could not be saved')}
          />
        }
        progress={progress}
        count={<CompletionCount id={item._id} category={item.category} count={item.completions} />}
        notes={
          <Notes
            key={item._id}
            value={item.note}
            save={async (notes) => {
              await update({ id: item._id, change: { field: 'note', value: notes } })
            }}
          />
        }
        revisit={
          <label className="detail-revisit">
            {item.category === 'games' || item.category === 'books' ? 'Would revisit?' : 'Would watch again?'}
            <select
              value={item.revisit === null ? 'unknown' : item.revisit ? 'yes' : 'no'}
              onChange={(event) =>
                void personal(
                  { field: 'revisit', value: event.target.value === 'unknown' ? null : event.target.value === 'yes' },
                  'Could not save revisit preference',
                )
              }
            >
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="unknown">Undecided</option>
            </select>
          </label>
        }
        history={<History id={item._id} category={item.category} />}
      />
    </DetailPageFrame>
  )
}
