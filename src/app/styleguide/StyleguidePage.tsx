import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { STATUSES, statusLabel, type Status } from '@/lib/status'
import { THEMES, type ThemeId } from '@/lib/themes'
import { useCommandPalette } from '@/lib/palette'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { ActivityVariant, type ActivityOptions } from './Activity'
import { BrowseVariant, type BrowseOptions, type Shelf } from './Browse'
import { ItemPageB, type ItemOptions } from './ItemPage'
import { ItemPhone, type ItemPhoneOptions } from './ItemPhone'
import { PaletteVariant, type PaletteOptions } from './Palette'
import { SAMPLES, useSampleItem, type SampleKey } from './parts'
import { Foundations, GallerySection, MotionSection, QuietSidebar, type GalleryOptions, type Motion } from './Sections'
import './styleguide.css'

const SECTIONS = [
  ['item', 'Item page'],
  ['gallery', 'Gallery'],
  ['browse', 'Browse'],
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
  const shape = (params.get('shape') as 'today' | 'b' | null) ?? 'b'
  const pick = <K extends keyof ItemOptions>(key: K, fallback: ItemOptions[K]) =>
    (params.get(key) as ItemOptions[K] | null) ?? fallback
  const options: ItemOptions = {
    gamePlatforms: pick('gamePlatforms', 'sample'),
    trackerData: pick('trackerData', 'real'),
  }
  const item = useSampleItem(sample)
  const frame = useFrame()
  const [width] = useParam<'desktop' | 'phone'>('width', 'desktop')
  const phone: ItemPhoneOptions = {
    order: (params.get('porder') as ItemPhoneOptions['order'] | null) ?? 'yours',
    rating: (params.get('prating') as ItemPhoneOptions['rating'] | null) ?? 'sheet',
    episodes: (params.get('peps') as ItemPhoneOptions['episodes'] | null) ?? 'bar',
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Item"
          name="item"
          fallback={sample}
          options={SAMPLES.map((s) => [s.key, `${s.title.replace('Call of Duty: ', 'CoD ')} (${s.why})`] as const)}
        />
        <Choice
          label="Page"
          name="shape"
          fallback="b"
          options={
            [
              ['today', 'Today'],
              ['b', 'B, rail right'],
            ] as const
          }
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
      {width === 'phone' && shape === 'b' && (
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Choice
            label="Order on phones"
            name="porder"
            fallback="yours"
            options={
              [
                ['yours', 'Your layer first'],
                ['facts', 'Facts first'],
              ] as const
            }
          />
          <Choice
            label="Rating"
            name="prating"
            fallback="sheet"
            options={
              [
                ['sheet', 'Row opens 1–10'],
                ['scale', 'Scale at touch size'],
              ] as const
            }
          />
          {(item?.category === 'series' || item?.category === 'anime') && (
            <Choice
              label="+1"
              name="peps"
              fallback="bar"
              options={
                [
                  ['bar', 'Bar above the navigation'],
                  ['inline', 'In the tracker'],
                ] as const
              }
            />
          )}
        </div>
      )}
      {item === undefined ? (
        <p className="t-body text-muted-foreground">Loading the sample…</p>
      ) : item === null ? (
        <p className="t-body text-muted-foreground">That title isn’t in this library.</p>
      ) : shape === 'today' ? (
        <iframe
          title="Today’s item page"
          src={`/${item.category}/${item._id}`}
          className={cn(
            'mx-auto block h-[52rem] rounded-md border border-border',
            width === 'phone' ? 'w-[390px]' : 'w-full',
          )}
        />
      ) : width === 'phone' ? (
        frame(<ItemPhone key={item._id} item={item} options={phone} itemOptions={options} />)
      ) : (
        frame(<ItemPageB item={item} options={options} />)
      )}
    </div>
  )
}

function GallerySectionPage() {
  const [params] = useSearchParams()
  const [category] = useParam<CategoryKey>('category', 'movies')
  const [filter] = useParam<Status | 'all'>('filter', 'all')
  const [page] = useParam<'today' | 'new'>('gpage', 'new')
  const [width] = useParam<'desktop' | 'phone'>('width', 'desktop')
  const frame = useFrame()
  const pick = <K extends keyof GalleryOptions>(key: K, fallback: GalleryOptions[K]) =>
    (params.get(`g${key}`) as GalleryOptions[K] | null) ?? fallback
  const options: GalleryOptions = {
    frame: pick('frame', 'box'),
    status: pick('status', 'tag'),
    hover: pick('hover', 'lift'),
    title: pick('title', 'sans'),
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Category"
          name="category"
          fallback="movies"
          options={CATEGORIES.map((c) => [c.key, c.label] as const)}
        />
        <Choice
          label="Filter"
          name="filter"
          fallback="all"
          options={[['all', 'All'], ...STATUSES.map((s) => [s, statusLabel(s)] as const)] as const}
        />
        <Choice
          label="Page"
          name="gpage"
          fallback="new"
          options={
            [
              ['today', 'Today'],
              ['new', 'Variants'],
            ] as const
          }
        />
      </div>
      {page === 'new' && (
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Choice
            label="Card"
            name="gframe"
            fallback="box"
            options={
              [
                ['box', 'Box'],
                ['bare', 'Cover on the canvas'],
              ] as const
            }
          />
          <Choice
            label="Status"
            name="gstatus"
            fallback="tag"
            options={
              [
                ['pill', 'Solid pill (today)'],
                ['tag', 'Quiet tag'],
                ['edge', 'Color edge'],
              ] as const
            }
          />
          <Choice
            label="Hover"
            name="ghover"
            fallback="lift"
            options={
              [
                ['lift', 'Lift'],
                ['zoom', 'Zoom'],
                ['both', 'Lift + zoom'],
              ] as const
            }
          />
          <Choice
            label="Title"
            name="gtitle"
            fallback="sans"
            options={
              [
                ['sans', 'Sans'],
                ['serif', 'Serif'],
              ] as const
            }
          />
        </div>
      )}
      {page === 'today' ? (
        <iframe
          title="Today’s gallery"
          src={`/${category}${filter === 'all' ? '' : `?status=${filter}`}`}
          className={cn(
            'mx-auto block h-[52rem] rounded-md border border-border',
            width === 'phone' ? 'w-[390px]' : 'w-full',
          )}
        />
      ) : (
        <GallerySection
          key={`${category}-${filter}`}
          category={category}
          filter={filter}
          options={options}
          frame={frame}
        />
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
  const [phoneHeader] = useParam<BrowseOptions['phoneHeader']>('bheader', 'title')
  const [nav] = useParam<BrowseOptions['nav']>('bnav', 'bottom')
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
        <Choice
          label="Phone header"
          name="bheader"
          fallback="title"
          options={
            [
              ['title', 'Category as the title'],
              ['three', 'Three buttons'],
            ] as const
          }
        />
        <Choice
          label="Phone navigation"
          name="bnav"
          fallback="bottom"
          options={
            [
              ['bottom', 'Bottom bar'],
              ['top', 'Icons in the title row'],
            ] as const
          }
        />
      </div>
      <p className="t-body text-muted-foreground">
        Live on scratch. The Shelf choice stands in for the sidebar rows. Try Completed (sorts by rating, offers the
        rewatch filter), the genre menu, and scrolling to the end of a long shelf. Phone 390 shows the phone header.
      </p>
      {frame(<BrowseVariant key={shelf} shelf={shelf} onShelf={setShelf} options={{ phoneHeader, nav }} />)}
    </div>
  )
}

function PaletteSectionPage() {
  const [params] = useSearchParams()
  const pick = <K extends keyof PaletteOptions>(key: K, fallback: PaletteOptions[K]) =>
    (params.get(`p${key}`) as PaletteOptions[K] | null) ?? fallback
  const options: PaletteOptions = {
    enter: pick('enter', 'stay'),
    switcher: pick('switcher', 'segment'),
    backdrop: pick('backdrop', 'blur'),
    look: pick('look', 'neutral'),
    manualButton: pick('manualButton', 'button'),
    preview: pick('preview', 'live'),
  }
  const { openCmdK } = useCommandPalette()
  const frame = useFrame()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Choice
          label="Enter on a result"
          name="penter"
          fallback="stay"
          options={
            [
              ['open', 'Add and open (today)'],
              ['stay', 'Add and stay; ⇧↵ add & open'],
            ] as const
          }
        />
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
          label="Selected half"
          name="plook"
          fallback="neutral"
          options={
            [
              ['neutral', 'Neutral fill'],
              ['accent', 'Accent tint'],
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
          label="Add manually"
          name="pmanualButton"
          fallback="button"
          options={
            [
              ['word', 'Word'],
              ['button', 'Outlined button'],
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
  const [width] = useParam<'desktop' | 'phone'>('width', 'desktop')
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
      <div className="space-y-2">
        <p className="t-label">Today, for comparison (pick November in its period picker)</p>
        <iframe
          title="Today’s Activity"
          src="/activity"
          className={cn(
            'block h-[52rem] rounded-md border border-border',
            width === 'phone' ? 'mx-auto w-[390px]' : 'w-full',
          )}
        />
      </div>
    </div>
  )
}

export function StyleguidePage() {
  const [section, setSection] = useParam<(typeof SECTIONS)[number][0]>('section', 'item')
  const { theme, setTheme } = useTheme()
  const frame = useFrame()
  const [category] = useParam<CategoryKey>('category', 'movies')
  const [motion] = useParam<Motion>('motion', 'morph')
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

        {section === 'gallery' && <GallerySectionPage />}

        {section === 'activity' && <ActivitySectionPage />}

        {section === 'shell' && <ShellSectionPage />}

        {section === 'palette' && <PaletteSectionPage />}

        {section === 'browse' && <BrowseSectionPage />}

        {section === 'motion' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Choice
                label="Motion"
                name="motion"
                fallback="morph"
                options={
                  [
                    ['snap', 'Snap (today)'],
                    ['fade', 'Crossfade'],
                    ['morph', 'Cover morph'],
                  ] as const
                }
              />
              <Choice
                label="Category"
                name="category"
                fallback="movies"
                options={CATEGORIES.map((c) => [c.key, c.label] as const)}
              />
            </div>
            <div className="@container">
              <MotionSection key={motion} motion={motion} category={category} />
            </div>
          </div>
        )}

        {section === 'foundations' && frame(<div className="p-6">{<Foundations />}</div>)}
      </div>
    </div>
  )
}
