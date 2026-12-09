import { useState } from 'react'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { PalettePanel } from '@/features/palette/PalettePanel'
import { useLibrarySearch } from '@/features/palette/usePaletteData'
import type { PaletteMode } from '@/lib/palette'
/** A few recent covers behind the palette, so its backdrop has something to cover. */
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

/** The real palette, inline over a shelf: live against scratch (searches and adds are real). */
export function PaletteSpecimen() {
  const [mode, setMode] = useState<PaletteMode>('add')
  return (
    <div className="relative h-[42rem] overflow-hidden">
      <Shelf />
      <div className="absolute inset-0 bg-background/30 backdrop-blur-sm" />
      <div className="absolute inset-x-2 top-[6%] mx-auto flex max-h-[88%] max-w-[40rem] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
        <PalettePanel mode={mode} onMode={setMode} initialQuery="" onClose={() => {}} />
      </div>
    </div>
  )
}
