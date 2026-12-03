import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { STATUSES, statusLabel, type Status } from '@/lib/status'
import { THEMES, type ThemeId } from '@/lib/themes'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { ItemPageB, type ItemOptions } from './ItemPage'
import { SAMPLES, useSampleItem, type SampleKey } from './parts'
import { ActivitySection, Foundations, GallerySection, MotionSection, QuietSidebar, type Motion } from './Sections'
import './styleguide.css'

const SECTIONS = [
  ['item', 'Item page'],
  ['gallery', 'Gallery'],
  ['activity', 'Activity'],
  ['shell', 'Shell'],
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
      ) : shape === 'today' ? (
        <iframe
          title="Today’s item page"
          src={`/${item.category}/${item._id}`}
          className={cn(
            'mx-auto block h-[52rem] rounded-md border border-border',
            width === 'phone' ? 'w-[390px]' : 'w-full',
          )}
        />
      ) : (
        frame(<ItemPageB item={item} options={options} />)
      )}
    </div>
  )
}

/** `/styleguide`: D4's rendered variants on real scratch data; the chosen ones become the D5/D6 reference. */
export function StyleguidePage() {
  const [section, setSection] = useParam<(typeof SECTIONS)[number][0]>('section', 'item')
  const { theme, setTheme } = useTheme()
  const frame = useFrame()
  const [category] = useParam<CategoryKey>('category', 'movies')
  const [filter] = useParam<Status | 'all'>('filter', 'all')
  const [width] = useParam<'desktop' | 'phone'>('width', 'desktop')
  const [month] = useParam('month', '2026-11')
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

        {section === 'gallery' && (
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
            </div>
            <p className="t-body text-muted-foreground">
              Quiet card: no box or fade, status as a dot (hidden when filtered), serif title, mono year, rating on the
              cover. Games use landscape art. Today’s gallery is one click away in the sidebar.
            </p>
            <GallerySection key={`${category}-${filter}`} category={category} filter={filter} frame={frame} />
          </div>
        )}

        {section === 'activity' && (
          <div className="space-y-4">
            <Choice
              label="Month"
              name="month"
              fallback="2026-11"
              options={
                [
                  ['2026-09', 'Sep'],
                  ['2026-10', 'Oct'],
                  ['2026-11', 'Nov'],
                  ['2026-12', 'Dec'],
                ] as const
              }
            />
            <div className={cn('grid gap-6', width === 'desktop' && '2xl:grid-cols-2')}>
              <div className="space-y-2">
                <p className="t-label">Look-back</p>
                <ActivitySection monthKey={month} frame={frame} />
              </div>
              <div className="space-y-2">
                <p className="t-label">Today (open the period picker to move to the same month)</p>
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
          </div>
        )}

        {section === 'shell' && (
          <div className="flex flex-wrap items-start gap-8">
            <div className="space-y-2">
              <p className="t-label">Quiet sidebar (today’s is on the left of this page)</p>
              <QuietSidebar rail={false} active="games" />
            </div>
            <div className="space-y-2">
              <p className="t-label">Rail</p>
              <QuietSidebar rail active="games" />
            </div>
          </div>
        )}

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
