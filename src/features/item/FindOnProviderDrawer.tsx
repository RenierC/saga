import { Fragment, useEffect, useRef, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionArgs, FunctionReturnType } from 'convex/server'
import { api } from '@convex/_generated/api'
import { normalizeGenres } from '@convex/shared/genres'
import { CoverImage } from '@/components/saga/CoverImage'
import { Drawer } from '@/components/saga/Drawer'
import { ResultRow, SearchInput } from '@/components/saga/ResultRow'
import { RowsSkeleton } from '@/components/saga/RowsSkeleton'
import { Kbd } from '@/components/saga/ShortcutTooltip'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { categoryOf, PROVIDER_LABELS } from '@/lib/categories'
import { useIsPhone } from '@/lib/useMediaQuery'
import { cn, errorText } from '@/lib/utils'
import {
  exactMatch,
  hitKey,
  providerError,
  providerRow,
  searchFailure,
  SOURCE_NAMES,
  useProviderResults,
  useProviderSearch,
  type ProviderHit,
} from '@/lib/providerSearch'
import type { ItemDoc } from './facts'

type Found = FunctionArgs<typeof api.items.relink>['found']
type Lookup = FunctionReturnType<typeof api.providers.index.lookup>
type Preview = { hit: ProviderHit; found?: Found; missing?: boolean; error?: string }
/** One field the provider would change: filled when the item has none, replaced only when switched on. */
type Take = { field: string; label: string; mine: string | null; theirs: string; image?: boolean }

const notice = 't-body px-2 py-6 text-muted-foreground'

/** "Find on a provider" from the ⋯ menu: search the category's provider (the title prefilled), preview a result,
 * choose what to take, and link it. Arrows and Enter pick, Enter links, Escape steps back. Notes and personal state
 * are never touched; the item keeps its own fields unless one is switched on. With `autoPick` ("Refresh details" on
 * an unlinked item) the first search opens straight on the preview when one result is plainly this item; linking
 * still waits for Enter on that preview. */
export function FindOnProviderDrawer({
  item,
  onClose,
  autoPick = false,
}: {
  item: ItemDoc
  onClose: () => void
  autoPick?: boolean
}) {
  const search = useProviderSearch()
  const lookup = useAction(api.providers.index.lookup)
  const relink = useMutation(api.items.relink)
  const phone = useIsPhone()
  const [text, setText] = useState(item.title)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState(0)
  // A result that is already another item: said on its row, where you tapped.
  const [taken, setTaken] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [replace, setReplace] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [applyError, setApplyError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const linkRef = useRef<HTMLButtonElement>(null)
  // Enter links: the button takes focus once the lookup has arrived (it is disabled until then).
  const ready = Boolean(preview?.found)
  useEffect(() => {
    if (ready) linkRef.current?.focus()
  }, [ready])
  // Back in the search step, the field has focus again.
  const searching = !preview
  useEffect(() => {
    if (searching) inputRef.current?.focus()
  }, [searching])

  // Stays on while previewing, so Back shows the same results without searching again.
  const results = useProviderResults(search, item.category, text.trim(), { retry })
  const hits = results.hits
  const owners = useQuery(api.items.bySource, {
    category: item.category,
    sources: hits.map(({ provider, id }) => ({ provider, id })),
  })
  const ownerOf = (hit: ProviderHit) =>
    owners?.find((owner) => owner.provider === hit.provider && owner.id === hit.id && owner.itemId !== item._id)
  const source = SOURCE_NAMES[item.category]

  const open = (hit: ProviderHit) => {
    if (ownerOf(hit)) return setTaken(hitKey(hit))
    setPreview({ hit })
    setReplace([])
    setApplyError('')
    lookup({ provider: hit.provider, id: hit.id }).then(
      (found: Lookup) =>
        setPreview((current) =>
          current?.hit === hit ? (found ? { hit, found: merge(hit, found) } : { hit, missing: true }) : current,
        ),
      (cause: unknown) => {
        const error = providerError(cause)
        setPreview((current) =>
          current?.hit === hit
            ? { hit, error: searchFailure(item.category, error instanceof Error ? error.message : undefined) }
            : current,
        )
      },
    )
  }
  const autoPicked = useRef(false)
  useEffect(() => {
    if (!autoPick || autoPicked.current || results.status !== 'done' || !owners || text !== item.title) return
    autoPicked.current = true
    const match = exactMatch(hits, item)
    if (match) open(match)
  }, [results, owners]) // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => setPreview(null)
  const apply = async () => {
    if (!preview?.found || busy) return
    const { hit, found } = preview
    setBusy(true)
    try {
      await relink({
        id: item._id,
        source: { provider: hit.provider, id: hit.id, ...(hit.url ? { url: hit.url } : {}) },
        found,
        replace,
      })
      // The page's meta line shows the new source.
      onClose()
    } catch (cause) {
      setApplyError(errorText(cause, 'Couldn’t link it. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && hits.length) {
      event.preventDefault()
      const next = (selected + (event.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length
      setSelected(next)
      requestAnimationFrame(() =>
        listRef.current?.querySelector(`[data-ri="${next}"]`)?.scrollIntoView({ block: 'nearest' }),
      )
    } else if (event.key === 'Enter' && hits[selected]) {
      event.preventDefault()
      open(hits[selected])
    }
  }

  const takes = preview?.found ? changes(item, preview.found) : []
  const provider = preview && (PROVIDER_LABELS[preview.hit.provider] ?? preview.hit.provider)
  const footer = preview ? (
    <>
      <Button type="button" variant="secondary" disabled={busy} onClick={back}>
        Back
      </Button>
      <Button ref={linkRef} type="button" disabled={busy || !preview.found} onClick={() => void apply()}>
        {busy ? 'Linking' : `Link to ${provider}`}
      </Button>
    </>
  ) : phone ? null : (
    <p className="t-label mr-auto flex flex-wrap items-center gap-x-2">
      <Kbd>↑</Kbd>
      <Kbd>↓</Kbd> choose <span className="text-border">·</span> <Kbd>↵</Kbd> preview{' '}
      <span className="text-border">·</span> <Kbd>Esc</Kbd> close
    </p>
  )

  return (
    <Drawer
      title="Find on a provider"
      onClose={onClose}
      busy={busy}
      footer={footer}
      onEscapeKeyDown={(event) => {
        if (preview && !busy) {
          event.preventDefault()
          back()
        }
      }}
    >
      {preview ? (
        <>
          <PreviewStep
            item={item}
            preview={preview}
            takes={takes}
            replace={replace}
            onReplace={(field, on) =>
              setReplace((current) => (on ? [...current, field] : current.filter((name) => name !== field)))
            }
          />
          {applyError && (
            <p role="alert" className="t-body text-destructive">
              {applyError}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="t-body text-muted-foreground">
            The result you pick becomes this item’s source. Your notes, status, rating and history stay as they are.
          </p>
          <div className="flex">
            <SearchInput
              inputRef={inputRef}
              value={text}
              onInput={(value) => {
                setText(value)
                setSelected(0)
                setTaken(null)
              }}
              label={`Search ${source}`}
              placeholder={`Search ${source}`}
              onKeyDown={onKeyDown}
            />
          </div>
          <div ref={listRef} className="-mx-2 flex shrink-0 flex-col">
            {results.status === 'failed' ? (
              <p className={notice} role="alert">
                {searchFailure(item.category, results.error)}
                <Button
                  size="sm"
                  variant="secondary"
                  className="ml-2 align-middle"
                  onClick={() => setRetry((n) => n + 1)}
                >
                  Retry
                </Button>
              </p>
            ) : results.status === 'searching' ? (
              <RowsSkeleton className="p-2" />
            ) : results.status === 'done' && hits.length === 0 ? (
              <p className={notice} role="status">
                Nothing found on {source}.
              </p>
            ) : (
              hits.map((hit, index) => (
                <Fragment key={hitKey(hit)}>
                  <ResultRow
                    index={index}
                    row={providerRow(hit, ownerOf(hit))}
                    selected={index === selected}
                    onClick={() => open(hit)}
                    onMouseEnter={() => setSelected(index)}
                  />
                  {taken === hitKey(hit) && (
                    <p role="status" className="t-label px-2 pb-2">
                      Already another item in your library.
                    </p>
                  )}
                </Fragment>
              ))
            )}
          </div>
        </>
      )}
    </Drawer>
  )
}

/** The picked result: its cover, year, platforms and description, then what linking it would change. */
function PreviewStep({
  item,
  preview,
  takes,
  replace,
  onReplace,
}: {
  item: ItemDoc
  preview: Preview
  takes: Take[]
  replace: string[]
  onReplace: (field: string, on: boolean) => void
}) {
  const { hit, found } = preview
  const coverUrl = found?.coverUrl ?? hit.coverUrl
  const platform = found?.details?.category === 'games' ? found.details.platform : undefined
  // shrink-0: the drawer body is a scrolling flex column, where clamped text would otherwise collapse.
  return (
    <div className="flex shrink-0 flex-col gap-4">
      <div className="flex gap-4">
        <span className="relative block w-24 shrink-0 self-start overflow-hidden rounded-cover bg-surface">
          {coverUrl ? (
            <img src={coverUrl} alt="" className="block h-auto w-full" />
          ) : (
            <span className="block aspect-[2/3]">
              <CoverImage src={null} alt="" title={hit.title} category={item.category} />
            </span>
          )}
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="t-caption break-words">{hit.title}</h3>
          <p className="t-value text-muted-foreground">
            {[found?.year ?? hit.year, PROVIDER_LABELS[hit.provider] ?? hit.provider].filter(Boolean).join(' · ')}
          </p>
          {platform && <p className="t-body text-muted-foreground">{platform}</p>}
        </div>
      </div>
      {preview.error ? (
        <p role="alert" className="t-body text-destructive">
          {preview.error}
        </p>
      ) : preview.missing ? (
        <p role="alert" className="t-body text-muted-foreground">
          {PROVIDER_LABELS[hit.provider] ?? hit.provider} no longer lists this. Go back and pick another.
        </p>
      ) : !found ? (
        <RowsSkeleton className="py-2" />
      ) : (
        <>
          {found.description && (
            <p className="t-body line-clamp-4 whitespace-pre-line text-muted-foreground">{found.description}</p>
          )}
          <section aria-labelledby="find-take" className="space-y-2">
            <h3 id="find-take" className="t-label">
              What to take
            </h3>
            {takes.length === 0 ? (
              <p className="t-body text-muted-foreground">Nothing new. Linking only sets the source.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {takes.map((take) => (
                  <TakeRow
                    key={take.field}
                    take={take}
                    on={replace.includes(take.field)}
                    onChange={(on) => onReplace(take.field, on)}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/** A field linking would change: an empty one says "Adds"; a filled one shows yours → theirs with a switch. */
function TakeRow({ take, on, onChange }: { take: Take; on: boolean; onChange: (on: boolean) => void }) {
  const id = `take-${take.field}`
  // The value that won't be kept recedes: yours once it's replaced, theirs while it isn't.
  const value = (text: string | null, dropped: boolean) =>
    take.image ? (
      text && (
        <img
          src={text}
          alt=""
          className={cn('h-16 w-auto max-w-24 rounded-cover object-contain', dropped && 'opacity-40')}
        />
      )
    ) : (
      <span
        className={cn(
          'line-clamp-2',
          dropped && 'text-muted-foreground',
          dropped && take.mine !== null && on && 'line-through',
        )}
      >
        {text}
      </span>
    )
  return (
    <li className="flex items-start gap-3 px-3 py-2.5 max-md:min-h-touch">
      <div className="min-w-0 flex-1 space-y-1">
        <label htmlFor={take.mine === null ? undefined : id} className="t-label block">
          {take.label}
        </label>
        <div className="t-body flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 break-words">
          {take.mine !== null && (
            <>
              {value(take.mine, on)}
              <span aria-hidden="true" className="text-muted-foreground">
                →
              </span>
            </>
          )}
          {value(take.theirs, take.mine !== null && !on)}
        </div>
      </div>
      {take.mine === null ? (
        <span className="t-label shrink-0 pt-0.5">Adds</span>
      ) : (
        <Switch
          id={id}
          checked={on}
          onCheckedChange={onChange}
          // The row is 44 px on phones; the switch's hit area grows to match.
          className="relative mt-0.5 after:absolute after:-inset-3 after:content-['']"
          aria-label={`Replace ${take.label}`}
        />
      )}
    </li>
  )
}

/** The hit's own title, year and cover under its lookup: what gets sent, exactly as previewed. */
function merge(hit: ProviderHit, lookup: NonNullable<Lookup>): Found {
  const year = lookup.year ?? hit.year
  const coverUrl = lookup.coverUrl ?? hit.coverUrl
  return { ...lookup, title: hit.title, ...(year !== null ? { year } : {}), ...(coverUrl ? { coverUrl } : {}) }
}

/** The fields the result has and the item doesn't already show the same way. */
function changes(item: ItemDoc, found: Found): Take[] {
  const mine = item.details as Record<string, unknown>
  const theirs = (found.details?.category === item.category ? found.details : {}) as Record<string, unknown>
  const text = (value: unknown) => (value === undefined || value === null || value === '' ? null : String(value))
  const genres = normalizeGenres(found.genres ?? [])
  const rows: (Take | null)[] = [
    found.coverUrl
      ? // An item with a cover counts as filled even when its upload no longer resolves, as on the server.
        {
          field: 'cover',
          label: 'Cover',
          mine: item.coverKind ? (item.coverUrl ?? '') : null,
          theirs: found.coverUrl,
          image: true,
        }
      : null,
    { field: 'title', label: 'Title', mine: item.title, theirs: found.title },
    found.year !== undefined
      ? { field: 'year', label: 'Year', mine: text(item.year), theirs: String(found.year) }
      : null,
    found.description
      ? { field: 'description', label: 'Description', mine: item.description, theirs: found.description }
      : null,
    genres.length
      ? { field: 'genres', label: 'Genres', mine: text(item.genres.join(', ')), theirs: genres.join(', ') }
      : null,
    ...categoryOf(item.category).fields.map((field) =>
      text(theirs[field.key])
        ? { field: field.key, label: field.label, mine: text(mine[field.key]), theirs: text(theirs[field.key])! }
        : null,
    ),
  ]
  return rows.filter((row): row is Take => row !== null && row.mine !== row.theirs)
}
