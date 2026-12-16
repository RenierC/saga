import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

// The demo's nightly reset. It runs everywhere, but does nothing unless the deployment is the demo (model/demo.ts).
crons.daily('reset the demo', { hourUTC: 4, minuteUTC: 17 }, internal.demo.reset)

export default crons
