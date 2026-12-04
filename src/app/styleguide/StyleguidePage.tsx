import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { THEMES, type ThemeId } from '@/lib/themes'
import { useCommandPalette } from '@/lib/palette'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { ActivityVariant, type ActivityOptions } from './Activity'
import { BrowseVariant, type Shelf } from './Browse'
import { ItemPageB, type ItemOptions } from './ItemPage'
import { ItemPhone } from './ItemPhone'
import { PaletteVariant, type PaletteOptions } from './Palette'
import { SAMPLES, useSampleItem, type SampleKey } from './parts'
import { Foundations, MotionSection, QuietSidebar } from './Sections'
import './styleguide.css'

const SECTIONS = [
  ['item', 'Item page'],
  ['browse', 'Gallery'],
  ['activity', 'Activity'],
  ['shell', 'Shell'],
  ['palette', 'Palette'],
  ['motion', 'Motion'],
  ['foundations', 'Foundations'],
] as const

function useParam<T extends string>(name: string, fallback: T) {
  const [params, setParams] = useSearchParams()
  const value = (params.get(name) as T | null) ?? fallback
  const set = (next: T) =>
    setParams(
      (current) => {
        current.set(name, next)
        return current
      },
      { replace: true },
    )
  return [value, set] as const
}

/** A row of mutually exclusive choices bound to one query parameter. */
function Choice<T extends string>({
  label,
  name,
  fallback,
  options,
}: {
  label: string
  name: string
  fallback: T
  options: readonly (readonly [T, string])[]
}) {
  const [value, set] = useParam<T>(name, fallback)
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      <span className="t-label mr-1">{label}</span>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => set(key)}
          className={cn(
            't-body h-7 rounded-md px-2.5 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground',
            value === key && 'bg-selected text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Each variant renders in a container, so container queries show the phone layout inside a 390 px frame. */
function useFrame() {
  const [width] = useParam<'desktop' | 'phone'>('width', 'desktop')
  return (node: ReactNode) => (
    <div
      data-sg-frame
      className={cn(
        '@container mx-auto overflow-hidden rounded-md border border-border bg-background',
        width === 'phone' ? 'w-[390px]' : 'w-full',
      )}
    >
      {node}
    </div>
  )
}

function ItemSection() {
  const [params] = useSearchParams()
  const sample = (params.get('item') as SampleKey | null) ?? 'cod'
  const pick = <K extends keyof ItemOptions>(key: K, fallback: ItemOptions[K]) =>
    (params.get(key) as ItemOptions[K] | null) ?? fallback
  const options: ItemOptions = {
    gamePlatforms: pick('gamePlatforms', 'sample'),
    trackerData: pick('trackerData', 'real'),
  }
  const item = useSampleItem(sample)
  const frame = useFrame()
  const [width] = useParam<'desktop' | 'phone'>('width', 'desktop')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Item"
          name="item"
          fallback={sample}
          options={SAMPLES.map((s) => [s.key, `${s.title.replace('Call of Duty: ', 'CoD ')} (${s.why})`] as const)}
        />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {(item?.category === 'series' || item?.category === 'anime') && (
          <>
            <Choice
              label="Episode data"
              name="trackerData"
              fallback="real"
              options={
                [
                  ['real', 'From the provider'],
                  ['none', 'None (manual series)'],
                ] as const
              }
            />
          </>
        )}
        {item?.category === 'games' && (
          <>
            <Choice
              label="Game’s platforms"
              name="gamePlatforms"
              fallback="sample"
              options={
                [
                  ['sample', 'Sample from a provider'],
                  ['stored', 'As stored (none)'],
                ] as const
              }
            />
          </>
        )}
      </div>
      {item === undefined ? (
        <p className="t-body text-muted-foreground">Loading the sample…</p>
      ) : item === null ? (
        <p className="t-body text-muted-foreground">That title isn’t in this library.</p>
      ) : width === 'phone' ? (
        frame(<ItemPhone key={item._id} item={item} itemOptions={options} />)
      ) : (
        frame(<ItemPageB item={item} options={options} />)
      )}
    </div>
  )
}

/** `/styleguide`: D4's rendered variants on real scratch data; the chosen ones become the D5/D6 reference. */
function ShellSectionPage() {
  return (
    <div className="flex flex-wrap items-start gap-10">
      <div className="space-y-2">
        <p className="t-label">Open (the tab on the edge collapses it)</p>
        <QuietSidebar startRail={false} />
      </div>
      <div className="space-y-2">
        <p className="t-label">Rail</p>
        <QuietSidebar startRail />
      </div>
    </div>
  )
}

function BrowseSectionPage() {
  const [shelf, setShelf] = useParam<Shelf>('shelf', 'movies')
  const frame = useFrame()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Shelf"
          name="shelf"
          fallback="movies"
          options={[['all', 'All'] as const, ...CATEGORIES.map((c) => [c.key, c.label] as const)]}
        />
      </div>
      <p className="t-body text-muted-foreground">
        Live on scratch. The Shelf choice stands in for the sidebar rows. Try Completed (sorts by rating, offers the
        rewatch filter), the genre menu, and scrolling to the end of a long shelf. Phone 390 shows the phone header.
      </p>
      {frame(<BrowseVariant key={shelf} shelf={shelf} onShelf={setShelf} />)}
    </div>
  )
}

function PaletteSectionPage() {
  const [params] = useSearchParams()
  const pick = <K extends keyof PaletteOptions>(key: K, fallback: PaletteOptions[K]) =>
    (params.get(`p${key}`) as PaletteOptions[K] | null) ?? fallback
  const options: PaletteOptions = {
    switcher: pick('switcher', 'segment'),
    backdrop: pick('backdrop', 'blur'),
    preview: pick('preview', 'live'),
  }
  const { openCmdK } = useCommandPalette()
  const frame = useFrame()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Search / Add"
          name="pswitcher"
          fallback="segment"
          options={
            [
              ['segment', 'Segment by the field'],
              ['tabs', 'Small tabs above'],
            ] as const
          }
        />
        <Choice
          label="Backdrop"
          name="pbackdrop"
          fallback="blur"
          options={
            [
              ['blur', 'Blur (today)'],
              ['wash', 'Heavy blur, softer dim'],
            ] as const
          }
        />
        <Choice
          label="Add shows"
          name="ppreview"
          fallback="live"
          options={
            [
              ['live', 'Live results'],
              ['empty', 'No results'],
              ['busy', 'Provider busy'],
            ] as const
          }
        />
        <button
          type="button"
          onClick={() => openCmdK({ mode: 'add' })}
          className="t-body h-7 rounded-md border border-border px-2.5 text-muted-foreground hover:bg-hover hover:text-foreground"
        >
          Open today’s palette
        </button>
      </div>
      <p className="t-body text-muted-foreground">
        Live on scratch: searches hit the providers and adds are real. Try Enter, Shift+Enter, Tab and Shift+Tab in the
        field, and typing / or + into an empty field.
      </p>
      {frame(<PaletteVariant key={options.preview} options={options} />)}
    </div>
  )
}

function ActivitySectionPage() {
  const [params] = useSearchParams()
  const options: ActivityOptions = {
    sample: (params.get('sample') as ActivityOptions['sample'] | null) ?? 'mine',
  }
  const frame = useFrame()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Heatmap data"
          name="sample"
          fallback="mine"
          options={
            [
              ['mine', 'Your scratch library'],
              ['demo', 'Sample years'],
            ] as const
          }
        />
      </div>
      {frame(<ActivityVariant options={options} />)}
    </div>
  )
}

export function StyleguidePage() {
  const [section, setSection] = useParam<(typeof SECTIONS)[number][0]>('section', 'item')
  const { theme, setTheme } = useTheme()
  const frame = useFrame()
  const [category] = useParam<CategoryKey>('category', 'movies')
  return (
    <div className="sg min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[96rem] space-y-6 px-4 py-6 @container md:px-6">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border pb-4">
          <h1 className="t-title">Styleguide</h1>
          <nav className="flex flex-wrap gap-1" aria-label="Sections">
            {SECTIONS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-current={section === key ? 'page' : undefined}
                onClick={() => setSection(key)}
                className={cn(
                  't-body h-7 rounded-md px-2.5 text-muted-foreground hover:bg-hover hover:text-foreground',
                  section === key && 'bg-selected text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-4">
            <Choice
              label="Width"
              name="width"
              fallback="desktop"
              options={
                [
                  ['desktop', 'Desktop'],
                  ['phone', 'Phone 390'],
                ] as const
              }
            />
            <label className="t-label flex items-center gap-2">
              Theme
              <select
                value={theme}
                onChange={(event) => setTheme(event.target.value as ThemeId)}
                className="t-body h-7 rounded-md border border-border bg-background px-2 text-foreground"
              >
                {THEMES.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>

        {section === 'item' && <ItemSection />}

        {section === 'activity' && <ActivitySectionPage />}

        {section === 'shell' && <ShellSectionPage />}

        {section === 'palette' && <PaletteSectionPage />}

        {section === 'browse' && <BrowseSectionPage />}

        {section === 'motion' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Choice
                label="Category"
                name="category"
                fallback="movies"
                options={CATEGORIES.map((c) => [c.key, c.label] as const)}
              />
            </div>
            <div className="@container">
              <MotionSection category={category} />
            </div>
          </div>
        )}

        {section === 'foundations' && frame(<div className="p-6">{<Foundations />}</div>)}
      </div>
    </div>
  )
}
