/** One short tick when a tap changed your data (+1, a status, a rating). Off under reduced motion, and a no-op where
 * the browser can't vibrate (desktop, iOS). */
export function tick() {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  navigator.vibrate(10)
}
