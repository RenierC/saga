import { useEffect, useState, useSyncExternalStore } from 'react'
import { useConvexConnectionState } from 'convex/react'
import { WifiOff } from 'lucide-react'

/** How long the connection may drop before saying so: a phone waking up or a blip reconnects within it. */
const OFFLINE_AFTER_MS = 4000

/** The browser's own word on the network. It flips as soon as Wi-Fi and data go, while a dead socket only shows up
 * once Convex has heard nothing for a minute. */
function useBrowserOnline() {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify)
      window.addEventListener('offline', notify)
      return () => {
        window.removeEventListener('online', notify)
        window.removeEventListener('offline', notify)
      }
    },
    () => navigator.onLine,
  )
}

/** One quiet line while the app can't reach its backend for a few seconds; it goes away when the connection is back.
 * The Convex client keeps retrying (at once when the network returns) and queues changes on its own, so this only
 * says what's happening. */
export function OfflineLine() {
  const { isWebSocketConnected } = useConvexConnectionState()
  const connected = useBrowserOnline() && isWebSocketConnected
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (connected) return
    const timer = setTimeout(() => setWaited(true), OFFLINE_AFTER_MS)
    return () => {
      clearTimeout(timer)
      setWaited(false)
    }
  }, [connected])
  return (
    <div role="status" aria-live="polite">
      {waited && !connected && (
        <p className="t-label flex items-center justify-center gap-2 border-b border-border bg-surface px-4 py-2 text-muted-foreground">
          <WifiOff size={14} aria-hidden="true" />
          Offline. Changes wait until Saga reconnects.
        </p>
      )}
    </div>
  )
}
