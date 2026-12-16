import { internalMutation, internalQuery, query } from './_generated/server'
import { internal } from './_generated/api'
import * as demo from './model/demo'
import { seed } from './demoSeed'

/** Whether this deployment is the public demo (the banner, no uploads). */
export const mode = query({
  args: {},
  handler: () => demo.isDemo(),
})

/** Puts the demo back to the seed (the nightly cron, or `bun run demo:reset` on scratch). Does nothing unless
 * SAGA_DEMO=1 is set on the deployment. When visitors left more than one pass can wipe, it continues in another. */
export const reset = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!demo.isDemo()) {
      console.log('Not a demo deployment (SAGA_DEMO is not 1): nothing reset.')
      return
    }
    if (!(await demo.reset(ctx, seed))) await ctx.scheduler.runAfter(0, internal.demo.reset, {})
  },
})

/** The library as a seed, for `scripts/demo-seed.ts`. */
export const snapshot = internalQuery({
  args: {},
  handler: (ctx) => demo.snapshot(ctx),
})
