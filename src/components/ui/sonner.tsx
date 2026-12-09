import { Toaster as SonnerToaster, type ToasterProps } from 'sonner'
import { useIsPhone } from '@/lib/useMediaQuery'
import { useTheme } from '@/lib/theme'
import { themeOf } from '@/lib/themes'
import { useTyping } from '@/lib/useTyping'

/** One toast at a time for 4 s, bottom-right on desktop and bottom-centre on phones, in the current theme's scheme;
 * their colours come from the theme tokens (styles/index.css). What earns a toast is in `lib/toasts.ts`. */
export function Toaster({ aboveBar = false, ...props }: ToasterProps & { aboveBar?: boolean }) {
  const { theme } = useTheme()
  const phone = useIsPhone()
  const typing = useTyping()
  // On phones a toast sits above the bottom bar (56 px). While typing the bar is hidden and the page ends at the
  // keyboard (resizes-content), so it sits just above the keyboard; `aboveBar` keeps it over a bar that stays up (the
  // open palette's).
  const bottom = typing && !aboveBar ? '1rem' : 'calc(4.5rem + env(safe-area-inset-bottom))'
  const offset = phone ? { bottom } : undefined
  return (
    <SonnerToaster
      position={phone ? 'bottom-center' : 'bottom-right'}
      offset={offset}
      mobileOffset={offset}
      visibleToasts={1}
      duration={4000}
      theme={themeOf(theme).scheme}
      richColors
      toastOptions={{
        // The action ("Open", "Retry") is drawn small; on phones its hit area is 44 px tall.
        classNames: {
          actionButton:
            "max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-2.5 max-md:after:content-['']",
        },
      }}
      {...props}
    />
  )
}
