import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { PalettePanel } from '@/features/palette/PalettePanel'
import { useLibrarySearch } from '@/features/palette/usePaletteData'
import { cn } from '@/lib/utils'

export type PaletteOptions = {
  switcher: 'segment' | 'tabs'
  backdrop: 'blur' | 'wash'
}

/** A few recent covers behind the palette, so the backdrop variants have something to cover. */
function Shelf() {
  const { visibleCategories } = useCategoryPreferences()
  const rows = useLibrarySearch('', visibleCategories) ?? []
  const covers = [...rows, ...rows, ...rows].filter((row) => row.coverUrl)
  return (
    <div className="grid grid-cols-4 gap-3 p-4 @3xl:grid-cols-8" aria-hidden="true">
      {covers.map((row, index) => (
        <img
          key={`${row.key}-${index}`}
          src={row.coverUrl ?? undefined}
          alt=""
          className="aspect-[2/3] w-full rounded-md object-cover"
        />
      ))}
    </div>
  )
}

/** The real palette, inline over a shelf: live against scratch (searches and adds are real). Only the switcher and
 * the backdrop are still variants, both left to the owner. */
export function PaletteVariant({ options }: { options: PaletteOptions }) {
  return (
    <div className="relative h-[42rem] overflow-hidden">
      <Shelf />
      <div
        className={cn(
          'absolute inset-0',
          options.backdrop === 'blur' ? 'bg-background/30 backdrop-blur-sm' : 'bg-background/55 backdrop-blur-2xl',
        )}
      />
      <div className="absolute inset-x-2 top-[6%] mx-auto flex max-h-[88%] max-w-[40rem] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
        <PalettePanel initialMode="add" initialQuery="" onClose={() => {}} switcher={options.switcher} />
      </div>
    </div>
  )
}
