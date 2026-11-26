export type DemoOperation = 'status' | 'capture' | 'reset'
export type DemoOptions = { operation: DemoOperation; source: string; endpoint: string; maxBatches: number }
export type DemoRestoreStatus = { status: string; baselineReady: boolean; phase: string; generation: number; baselineGeneration: number | null; updatedAt: number }
export type DemoAdminCall = <T = unknown>(path: string, args?: Record<string, unknown>) => Promise<T>

export function parseDemoOptions(argv: string[]): DemoOptions {
  const [operation, ...args] = argv
  if (operation !== 'status' && operation !== 'capture' && operation !== 'reset') throw new Error('Choose status, capture or reset.')
  const values = new Map<string, string>()
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]!
    const value = args[i + 1]
    if (!['--source', '--endpoint', '--confirm', '--max-batches'].includes(key) || values.has(key) || !value || value.startsWith('--')) throw new Error('Expected unique --source, --endpoint, --confirm or --max-batches arguments with values.')
    values.set(key, value)
  }
  const source = values.get('--source')
  const endpoint = values.get('--endpoint')
  if (!source || !endpoint) throw new Error('Select --source ABSOLUTE_INITIALIZED_SOURCE and --endpoint http://127.0.0.1:3210 explicitly.')
  const confirmation = values.get('--confirm')
  if (operation === 'capture' && confirmation !== 'CAPTURE_DEMO_BASELINE') throw new Error('Capture requires --confirm CAPTURE_DEMO_BASELINE after reviewing the provisional library.')
  if (operation === 'reset' && confirmation !== 'RESTORE_DEMO_LIBRARY') throw new Error('Reset discards demo edits and additions; provide --confirm RESTORE_DEMO_LIBRARY.')
  if (operation === 'status' && confirmation !== undefined) throw new Error('Status does not accept a destructive confirmation.')
  const rawBatches = values.get('--max-batches') ?? '10000'
  if (!/^[1-9][0-9]{0,4}$/.test(rawBatches) || Number(rawBatches) > 10000) throw new Error('--max-batches must be an integer from 1 to 10000.')
  return { operation, source, endpoint, maxBatches: Number(rawBatches) }
}

export async function runDemoOperation(operation: DemoOperation, maxBatches: number, call: DemoAdminCall, report: (line: string) => void) {
  const state = await call<DemoRestoreStatus>('demoRestore:status')
  report(JSON.stringify({ operation, status: state.status, phase: state.phase, generation: state.generation, baselineReady: state.baselineReady, baselineGeneration: state.baselineGeneration, updatedAt: state.updatedAt }))
  if (operation === 'status') return true
  let generation: number
  let step: string
  if (operation === 'capture') {
    if (state.baselineReady) {
      if (state.status !== 'ready') throw new Error('A baseline exists but restoration/recovery is active; inspect status, do not recapture.')
      report('PASS approved demo baseline is already captured; it was not replaced.')
      return true
    }
    if (state.status === 'restoring') throw new Error('Restore is active; inspect status before capturing.')
    generation = state.status === 'capturing' ? state.generation : await call<number>('demoRestore:beginBaseline')
    step = 'demoRestore:captureNext'
  } else {
    if (!state.baselineReady) throw new Error('No approved baseline is captured. Populate and inspect it, then capture before resetting.')
    if (state.status === 'capturing') throw new Error('Baseline capture is active; finish it before resetting.')
    generation = state.status === 'restoring' ? state.generation : await call<number>('demoRestore:start')
    step = 'demoRestore:advance'
  }
  for (let batch = 0; batch < maxBatches; batch++) {
    const result = await call<{ done: boolean; phase: string; table?: string; tableIndex?: number; processed: number }>(step, { generation })
    report(JSON.stringify({ generation, ...result }))
    if (result.done) {
      const after = await call<DemoRestoreStatus>('demoRestore:status')
      if (after.status !== 'ready' || !after.baselineReady || after.generation !== generation) throw new Error('Operation returned completion without a matching ready status; inspect status before retrying.')
      report(operation === 'capture' ? 'PASS demo baseline captured and ready.' : 'PASS demo library restored and ready.')
      return true
    }
  }
  report('INCOMPLETE batch allowance reached. Progress is retained; repeat the same confirmed command to resume. No completion is claimed.')
  return false
}
