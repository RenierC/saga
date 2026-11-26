import { openDemoTarget } from './convex-demo-target'
import { parseDemoOptions, runDemoOperation } from './convex-demo-operator'

try {
  const options = parseDemoOptions(process.argv.slice(2))
  const target = await openDemoTarget(options.source, options.endpoint)
  console.log(`Verified local demo: ${target.endpoint}; source=${target.source}; deployment=${target.deployment}`)
  const done = await runDemoOperation(options.operation, options.maxBatches, target.call, line => console.log(line))
  if (!done) process.exitCode = 2
} catch (error) {
  console.error(`FAIL demo operator: ${error instanceof Error ? error.message : 'Unknown failure'}`)
  console.error('No completion is claimed. Run status against the same explicit source/endpoint before retrying; never switch targets to recover an interrupted operation.')
  process.exitCode = 1
}
