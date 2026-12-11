import { useState, type ReactNode } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { ChevronDown, Clock } from 'lucide-react'
import { api } from '@convex/_generated/api'
import { Drawer } from '@/components/saga/Drawer'
import { fieldWell } from '@/components/saga/field'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PLATFORMS } from '@/lib/categories'
import { saveFailed } from '@/lib/toasts'
import { cn } from '@/lib/utils'
import type { ItemDoc } from './facts'
import type { Size } from './values'

const chip =
  'group inline-flex cursor-pointer items-center gap-1 rounded-md border border-border text-left transition-colors duration-fast ease-out hover:border-selected-border hover:bg-hover'

/** A value in a quiet chip that opens a popover to change it. */
function ChipMenu({
  label,
  size,
  children,
  menu,
  onOpenChange,
}: {
  label: string
  size: Size
  children: ReactNode
  menu: (close: () => void) => ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const change = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  const trigger = (
    <button
      type="button"
      aria-label={label}
      className={cn(chip, size === 'lg' ? 'h-touch px-3' : cn(fieldWell, 'justify-between px-2.5'))}
      onClick={size === 'lg' ? () => change(true) : undefined}
    >
      {children}
      <ChevronDown
        size={12}
        aria-hidden="true"
        className="text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
      />
    </button>
  )
  // Phones: every picker is a sheet.
  if (size === 'lg')
    return (
      <>
        {trigger}
        <Drawer open={open} title={label.replace(/, change$/, '')} onClose={() => change(false)}>
          {menu(() => change(false))}
        </Drawer>
      </>
    )
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-auto p-1.5">
        {menu(() => change(false))}
      </PopoverContent>
    </Popover>
  )
}

/** Provider names in the words you'd use: Steam says "windows", Wikidata "Microsoft Windows". */
const PLATFORM_NAMES: Record<string, string> = {
  windows: 'PC',
  'microsoft windows': 'PC',
  mac: 'Mac',
  macos: 'Mac',
  linux: 'Linux',
}
const platformName = (raw: string) => PLATFORM_NAMES[raw.trim().toLowerCase()] ?? raw.trim()

/** The game's own platforms (from the provider) and everything else, each ordered by how often you've
 * played on it. The order is the only hint: no counts on screen. */
function usePlatformChoices(gamePlatforms: string | undefined) {
  const yours = useQuery(api.progress.platforms) ?? []
  const uses = new Map(yours.map((entry) => [entry.name, entry.count]))
  const byUse = (names: string[]) =>
    names
      .map((name, i) => ({ name, i }))
      .sort((a, b) => (uses.get(b.name) ?? 0) - (uses.get(a.name) ?? 0) || a.i - b.i)
      .map(({ name }) => name)
  const game = byUse([...new Set(gamePlatforms?.split(',').map(platformName).filter(Boolean) ?? [])])
  const rest = byUse([...new Set([...yours.map((entry) => entry.name), ...PLATFORMS])].filter((n) => !game.includes(n)))
  // Short list: this game's platforms, or your three most-used when the provider gave none.
  const short = game.length ? game : rest.slice(0, 3)
  return { game, rest, short }
}

function usePlay(item: ItemDoc) {
  const logPlay = useMutation(api.progress.logPlay)
  const play = item.progress.kind === 'play' ? item.progress : { playtimeMinutes: undefined, playedOn: undefined }
  const save = (change: { playtimeMinutes?: number | null; playedOn?: string | null }): void =>
    void logPlay({
      id: item._id,
      playtimeMinutes: play.playtimeMinutes ?? null,
      playedOn: play.playedOn ?? null,
      ...change,
    }).catch(() => saveFailed('Couldn’t save the play log.', () => save(change)))
  return { ...play, save }
}

const row = (selected: boolean) =>
  cn(
    't-body block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-hover max-md:min-h-touch',
    selected && 'bg-selected',
  )

function PlatformRows({
  names,
  current,
  onPick,
}: {
  names: string[]
  current: string | undefined
  onPick: (name: string) => void
}) {
  return names.map((name) => (
    <button key={name} type="button" className={row(name === current)} onClick={() => onPick(name)}>
      {name}
    </button>
  ))
}

/** Where you played it (decided: short list + search). The chip opens only this game's platforms (or your usual
 * three when the provider gave none), in the order you use them; "Another platform" turns the list into a
 * search over every platform, and Enter takes the top match or keeps what you typed.
 * `details.platform` is the provider's list. */
export function PlatformValue({ item, size = 'field' }: { item: ItemDoc; size?: Size }) {
  const { playedOn, save } = usePlay(item)
  const { game, rest, short } = usePlatformChoices(
    item.details.category === 'games' ? item.details.platform : undefined,
  )
  const [text, setText] = useState<string | null>(null)
  const pick = (value: string | null) => save({ playedOn: value })
  const matches = (filter: string) =>
    [...game, ...rest].filter((name) => name.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <ChipMenu
      label="Platform, change"
      size={size}
      onOpenChange={() => setText(null)}
      menu={(close) => {
        const choose = (name: string | null) => {
          pick(name)
          close()
        }
        return (
          <div className="w-56 space-y-0.5">
            {text === null ? (
              <>
                <PlatformRows names={short} current={playedOn} onPick={choose} />
                {playedOn && !short.includes(playedOn) && (
                  <PlatformRows names={[playedOn]} current={playedOn} onPick={choose} />
                )}
                <button type="button" className={cn(row(false), 'text-muted-foreground')} onClick={() => setText('')}>
                  Another platform
                </button>
              </>
            ) : (
              <>
                <input
                  autoFocus
                  aria-label="Search or type a platform"
                  placeholder="Search or type a platform"
                  value={text}
                  className="t-body h-7 w-full rounded-md border border-border bg-background px-2"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && text.trim()) choose(matches(text)[0] ?? text.trim())
                  }}
                />
                <div className="max-h-64 overflow-y-auto">
                  <PlatformRows names={matches(text)} current={playedOn} onPick={choose} />
                </div>
              </>
            )}
            {playedOn && (
              <button
                type="button"
                className="t-label w-full rounded-md px-2.5 py-1 text-left hover:bg-hover"
                onClick={() => choose(null)}
              >
                Clear
              </button>
            )}
          </div>
        )
      }}
    >
      <span className="t-body">{playedOn ?? <span className="text-muted-foreground">Pick</span>}</span>
    </ChipMenu>
  )
}

/** One number in the segmented field: as wide as its digits, highlighted while focused, ↑ / ↓ step it. */
function Segment({
  label,
  value,
  width,
  onChange,
  onStep,
}: {
  label: string
  value: string
  width: number
  onChange: (value: string) => void
  onStep: (by: number) => void
}) {
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      placeholder="0"
      value={value}
      style={{ width: `${Math.max(width, value.length) + 0.5}ch` }}
      className="t-value rounded-sm text-right tabular-nums outline-none placeholder:text-muted-foreground focus:bg-selected"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          onStep(event.key === 'ArrowUp' ? 1 : -1)
          // Keep the segment selected, so typing after a step replaces it.
          const input = event.currentTarget
          requestAnimationFrame(() => input.select())
        }
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

/** Playtime: the field on desktop, a sheet on phones. */
export function PlaytimeValue({ item, size = 'field' }: { item: ItemDoc; size?: Size }) {
  if (size === 'lg') return <PlaytimeSheet item={item} />
  return <PlaytimeField item={item} />
}

const split = (total: number | null) =>
  total === null ? { h: '', m: '' } : { h: String(Math.floor(total / 60)), m: String(total % 60).padStart(2, '0') }
const totalOf = (parts: { h: string; m: string }) =>
  parts.h === '' && parts.m === '' ? null : Number(parts.h || 0) * 60 + Number(parts.m || 0)

/** Playtime on phones: the value as a 44 px control that opens a sheet with an hours and a minutes field. Saved with
 * Save (or Enter); 75 m is kept as 1 h 15 m. */
function PlaytimeSheet({ item }: { item: ItemDoc }) {
  const { playtimeMinutes, save } = usePlay(item)
  const stored = playtimeMinutes ?? null
  const [draft, setDraft] = useState(() => split(stored))
  const field =
    't-value h-touch w-full rounded-md border border-input bg-background px-3 text-right tabular-nums outline-none focus:border-ring'
  return (
    <ChipMenu
      label="Playtime, change"
      size="lg"
      onOpenChange={(open) => open && setDraft(split(stored))}
      menu={(close) => (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            const minutes = totalOf(draft)
            if (minutes !== stored) save({ playtimeMinutes: minutes })
            close()
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['h', 'Hours', 5],
                ['m', 'Minutes', 3],
              ] as const
            ).map(([key, label, digits]) => (
              <label key={key} className="flex flex-col gap-1.5">
                <span className="t-label">{label}</span>
                <input
                  aria-label={label}
                  inputMode="numeric"
                  enterKeyHint="done"
                  placeholder="0"
                  value={draft[key]}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) =>
                    setDraft({ ...draft, [key]: event.target.value.replace(/\D/g, '').slice(0, digits) })
                  }
                  className={field}
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            {stored !== null ? (
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  save({ playtimeMinutes: null })
                  close()
                }}
              >
                Clear
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit">Save</Button>
          </div>
        </form>
      )}
    >
      <span className="t-value">
        {stored === null ? (
          <span className="text-muted-foreground">Add</span>
        ) : (
          `${split(stored).h} h ${split(stored).m} m`
        )}
      </span>
    </ChipMenu>
  )
}

/** Playtime on desktop (decided: the field alone) as hours and minutes, each its own segment with its unit beside it
 * (`8 h 34 m`), so minutes are visibly a thing you can set. ↑ / ↓ step the focused segment (minutes carry into
 * hours); typed 75 m becomes 1 h 15 m. Saved once, when focus leaves the field, so stepping doesn't fill History.
 * No divider between the two (decided): the units already separate them.
 * Not a time picker: those are clock times (23:59 at most), and playtime runs past a day. */
function PlaytimeField({ item }: { item: ItemDoc }) {
  const { playtimeMinutes, save } = usePlay(item)
  const stored = playtimeMinutes ?? null
  const [draft, setDraft] = useState(() => split(stored))
  const [editing, setEditing] = useState(false)
  const shown = editing ? draft : split(stored)
  const stepBy = (by: number) => setDraft(split(Math.max(0, (totalOf(shown) ?? 0) + by)))
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md border border-border bg-background px-1.5 transition-colors duration-fast ease-out focus-within:border-selected-border',
        fieldWell,
        'px-2.5',
      )}
      role="group"
      aria-label="Playtime"
      onFocus={() => {
        if (!editing) setDraft(split(stored))
        setEditing(true)
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return
        setEditing(false)
        const minutes = totalOf(draft)
        if (minutes !== stored) save({ playtimeMinutes: minutes })
      }}
    >
      <Segment
        label="Hours"
        value={shown.h}
        width={1}
        onChange={(h) => setDraft({ ...shown, h })}
        onStep={(by) => stepBy(by * 60)}
      />
      <span className="t-value mr-1 text-muted-foreground">h</span>
      <Segment
        label="Minutes"
        value={shown.m}
        width={2}
        onChange={(m) => setDraft({ ...shown, m: m.slice(0, 2) })}
        onStep={stepBy}
      />
      <span className="t-value text-muted-foreground">m</span>
      {/* In a field the right edge carries a glyph, like the chevron on the pickers beside it. */}
      <Clock size={12} aria-hidden="true" className="ml-auto text-muted-foreground" />
    </span>
  )
}
