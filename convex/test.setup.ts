/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import schema from './schema'

const modules = Object.fromEntries(
  Object.entries(import.meta.glob('./**/*.ts')).filter(
    ([path]) => !path.includes('test.') && !path.endsWith('vitest.config.ts'),
  ),
)

/** A fresh in-memory backend. Scheduled functions (the provider details fill) only run when a test advances fake timers. */
export function backend() {
  return convexTest(schema, modules)
}
