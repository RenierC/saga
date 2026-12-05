import { StatusPicker } from '@/components/saga/StatusPicker'
import { categoryOf } from '@/lib/categories'
import { shortDate } from '@/lib/format'
import { itemFacts, type ItemDoc } from './facts'
import { History, useItemHistory } from './History'
import { Cover, Facts, ItemMenu, MetaLine, Synopsis, type ItemActions } from './ItemParts'
import { Notes } from './Notes'
import { PlatformValue, PlaytimeValue } from './play'
import { EpisodeTracker } from './progress/EpisodeTracker'
import { CountValue, Field, PageValue, RatingValue, RevisitValue, revisitLabel, usePersonal } from './values'

/** The item page on desktop: a reading column (title, facts, synopsis, tracker, note, History) with a rail on the
 * right (cover, your state). When the column is narrow the rail's values move under the title. */
export function ItemPageDesktop({
  item,
  actions,
  saveNote,
}: {
  item: ItemDoc
  actions: ItemActions
  saveNote: (text: string) => Promise<void>
}) {
  const personal = usePersonal(item._id)
  const { started, finished, rows } = useItemHistory(item._id)
  const copy = categoryOf(item.category).completion
  const episodic = item.category === 'series' || item.category === 'anime'
  // Editable values first, then the derived dates (plain text: they aren't controls).
  const state = (
    <>
      <Field label="Status">
        <StatusPicker
          value={item.status}
          category={item.category}
          onSelect={(value) => void personal({ field: 'status', value })}
        />
      </Field>
      <Field label="Rating">
        <RatingValue item={item} />
      </Field>
      <Field label={revisitLabel(item.category)}>
        <RevisitValue item={item} />
      </Field>
      {item.category === 'books' && (
        <Field label="Page">
          <PageValue item={item} />
        </Field>
      )}
      {item.category === 'games' && (
        <>
          <Field label="Platform">
            <PlatformValue item={item} />
          </Field>
          <Field label="Playtime">
            <PlaytimeValue item={item} />
          </Field>
        </>
      )}
      <Field label={copy.done}>
        <CountValue item={item} />
      </Field>
      {started && (
        <Field label="Started">
          <span className="t-value text-muted-foreground">{shortDate(started)}</span>
        </Field>
      )}
      {finished && (
        <Field label={`Last ${copy.done.toLowerCase()}`}>
          <span className="t-value text-muted-foreground">{shortDate(finished)}</span>
        </Field>
      )}
    </>
  )
  return (
    <div className="@container px-4 py-6 @3xl:px-8 @3xl:py-8">
      <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_17rem]">
        <header className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
            <Cover item={item} className="w-16 shrink-0 self-start @4xl:hidden" />
            <div className="min-w-0 flex-1">
              <h1 className="t-display">{item.title}</h1>
              <MetaLine item={item} label={categoryOf(item.category).label} />
            </div>
            <ItemMenu actions={actions} />
          </div>
          <Facts facts={itemFacts(item)} />
          {item.description && <Synopsis text={item.description} />}
        </header>
        {/* The rail: on a wide column it sits at the right; on a narrow one it's the state list under the title. */}
        <aside className="min-w-0 space-y-6 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1" aria-label="Your state">
          <Cover item={item} className="hidden w-full @4xl:block" />
          <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 @4xl:gap-y-2.5">{state}</dl>
        </aside>
        <main className="min-w-0 space-y-8">
          {episodic && <EpisodeTracker key={`tracker-${item._id}`} item={item} />}
          <Notes key={`note-${item._id}`} value={item.note} save={saveNote} />
          {rows.length > 0 && <History rows={rows} category={item.category} />}
        </main>
      </div>
    </div>
  )
}
