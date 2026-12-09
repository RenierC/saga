import { toast } from 'sonner'

/* Toasts are for things that happen out of view: palette Add ("Added X · Open"), Refresh details, a failed save and
 * "Deleted X". Controls show their own result (status, rating, +1, notes), Find on a provider shows it in place, and
 * validation goes under its field. */

/** A save that failed, with Retry when the same change can simply be sent again. */
export function saveFailed(message: string, retry?: () => void) {
  toast.error(message, retry ? { action: { label: 'Retry', onClick: retry } } : undefined)
}
