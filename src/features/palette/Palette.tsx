import { CommandDialog } from '@/components/ui/command'
import { useCommandPalette, usePaletteShortcuts } from '@/lib/palette'
import { PalettePanel } from './PalettePanel'

/** The command palette: a dialog on desktop. On phones a sheet that stops at the bottom bar, which stays visible
 * (above the keyboard too) and switches Search and Add. `/` opens Search, `+` opens Add. */
export function Palette() {
  usePaletteShortcuts()
  const { isOpen, mode, openCmdK, initialQuery, initialRevision, initialAddCategory, closeCmdK, restoreFocus } =
    useCommandPalette()
  return (
    <CommandDialog
      open={isOpen}
      className="top-[10dvh] flex max-h-[80dvh] -translate-y-0 flex-col gap-0 rounded-xl! border border-border bg-card shadow-lg sm:max-w-[40rem] max-md:top-[calc(env(safe-area-inset-top)+1.5rem)] max-md:bottom-14 max-md:left-0 max-md:max-h-none max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:rounded-b-none! max-md:border-b-0 max-md:shadow-none"
      onOpenChange={(next) => {
        if (!next) closeCmdK()
      }}
      onOpenAutoFocus={(event) => event.preventDefault()}
      // A tap on a toast ("Added X · Open") isn't a tap outside: the toast handles it. Nor is the bar's Search or Add:
      // they switch the mode. The bar's pages close the palette and go.
      onPointerDownOutside={(event) => {
        if ((event.target as Element | null)?.closest('[data-sonner-toaster], [data-palette-trigger]'))
          event.preventDefault()
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        restoreFocus()
      }}
    >
      <PalettePanel
        key={initialRevision}
        mode={mode}
        onMode={(next) => openCmdK({ mode: next })}
        initialQuery={initialQuery}
        initialCategory={initialAddCategory}
        onClose={closeCmdK}
        active={isOpen}
      />
    </CommandDialog>
  )
}
