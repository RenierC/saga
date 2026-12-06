import { useEffect } from 'react'

/** The tab title for the current page: "Arrival · Saga". `null` leaves it for a page that hasn't loaded yet. */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (title) document.title = `${title} · Saga`
    return () => {
      document.title = 'Saga'
    }
  }, [title])
}
