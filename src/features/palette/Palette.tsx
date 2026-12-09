import { CommandDialog } from '@/components/ui/command'
import { useCommandPalette, usePaletteShortcuts } from '@/lib/palette'
import { PalettePanel } from './PalettePanel'

/** The command palette: a dialog on desktop and a full-screen sheet on phones. `/` opens Search, `+` opens Add. */
export function Palette() {
  usePaletteShortcuts()
  const { isOpen, initialMode, initialQuery, initialRevision, initialAddCategory, closeCmdK, restoreFocus } =
    useCommandPalette()
  return (
    <CommandDialog
      open={isOpen}
      className="top-[10dvh] flex max-h-[80dvh] -translate-y-0 flex-col gap-0 rounded-xl! border border-border bg-card shadow-lg sm:max-w-[40rem] max-md:top-0 max-md:left-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:rounded-none!"
      onOpenChange={(next) => {
        if (!next) closeCmdK()
      }}
      onOpenAutoFocus={(event) => event.preventDefault()}
      // A tap on a toast ("Added X · Open") isn't a tap outside: the toast handles it.
      onPointerDownOutside={(event) => {
        if ((event.target as Element | null)?.closest('[data-sonner-toaster]')) event.preventDefault()
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        restoreFocus()
      }}
    >
      <PalettePanel
        key={initialRevision}
        initialMode={initialMode}
        initialQuery={initialQuery}
        initialCategory={initialAddCategory}
        onClose={closeCmdK}
        active={isOpen}
      />
    </CommandDialog>
  )
}
