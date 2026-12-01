/** `value` without its null and undefined fields (provider output → optional Convex fields). */
export function present<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== null && field !== undefined)) as { [K in keyof T]?: NonNullable<T[K]> }
}
