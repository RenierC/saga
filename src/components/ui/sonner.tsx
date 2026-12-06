import { Toaster as SonnerToaster, type ToasterProps } from 'sonner'
import { useIsPhone } from '@/lib/useMediaQuery'
import { useTheme } from '@/lib/theme'
import { themeOf } from '@/lib/themes'

/** Toasts sit bottom-right on desktop and bottom-center on phones, and take the current theme's scheme; their colours come from the theme tokens (styles/index.css). */
export function Toaster(props: ToasterProps) {
  const { theme } = useTheme()
  const phone = useIsPhone()
  // On phones the bottom bar (56 px) sits where a bottom toast would land, so they stack above it.
  const aboveBar = phone ? { bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' } : undefined
  return (
    <SonnerToaster
      position={phone ? 'bottom-center' : 'bottom-right'}
      offset={aboveBar}
      mobileOffset={aboveBar}
      theme={themeOf(theme).scheme}
      richColors
      {...props}
    />
  )
}
