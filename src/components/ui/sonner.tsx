import { Toaster as SonnerToaster, type ToasterProps } from 'sonner'
import { useTheme } from '@/lib/theme'
import { themeOf } from '@/lib/themes'

/** Toasts take the current theme's scheme; their colours come from the theme tokens (styles/index.css). */
export function Toaster(props: ToasterProps) {
  const { theme } = useTheme()
  return <SonnerToaster position="top-right" theme={themeOf(theme).scheme} richColors {...props} />
}
