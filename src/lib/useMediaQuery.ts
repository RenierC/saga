import { useSyncExternalStore } from 'react'

/** Whether a CSS media query currently matches; re-renders when it flips. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', notify)
      return () => media.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
  )
}

/** Below Tailwind's `md`: the phone layout. */
export const useIsPhone = () => useMediaQuery('(max-width: 767px)')

/** A touch screen is the main pointer: no hover, so nothing is highlighted until it's tapped. */
export const useIsTouch = () => useMediaQuery('(pointer: coarse)')
