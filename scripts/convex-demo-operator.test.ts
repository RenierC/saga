import { describe, expect, test } from 'bun:test'
import { parseDemoOptions, runDemoOperation, type DemoAdminCall } from './convex-demo-operator'

const target = ['--source', '/owned/source', '--endpoint', 'http://127.0.0.1:3210']
describe('confirmed local demo operator', () => {
  test('requires explicit target and exact operation-specific confirmation', () => {
    expect(() => parseDemoOptions(['reset', ...target])).toThrow('RESTORE_DEMO_LIBRARY')
    expect(() => parseDemoOptions(['capture', ...target, '--confirm', 'RESTORE_DEMO_LIBRARY'])).toThrow('CAPTURE_DEMO_BASELINE')
    expect(() => parseDemoOptions(['status', ...target, '--confirm', 'RESTORE_DEMO_LIBRARY'])).toThrow()
    expect(() => parseDemoOptions(['status', ...target, '--max-batches', '0'])).toThrow()
    expect(() => parseDemoOptions(['status', ...target, '--source', '/other'])).toThrow()
    expect(parseDemoOptions(['reset', ...target, '--confirm', 'RESTORE_DEMO_LIBRARY']).operation).toBe('reset')
  })
  test('resumes an active operation without starting another and verifies completion', async () => {
    const paths: string[] = []
    let finished = false
    const call: DemoAdminCall = async <T>(path: string, args?: Record<string, unknown>): Promise<T> => {
      paths.push(path)
      if (path === 'demoRestore:status') return { status: finished ? 'ready' : 'restoring', phase: finished ? 'ready' : 'clear', generation: 3, baselineGeneration: 1, baselineReady: true, updatedAt: 1 } as T
      expect(args?.generation).toBe(3)
      finished = true
      return { done: true, phase: 'ready', processed: 2 } as T
    }
    expect(await runDemoOperation('reset', 1, call, () => {})).toBe(true)
    expect(paths).toEqual(['demoRestore:status', 'demoRestore:advance', 'demoRestore:status'])
  })
  test('does not turn a bounded partial run into a success claim', async () => {
    const lines: string[] = []
    const call: DemoAdminCall = async <T>(path: string): Promise<T> => (path === 'demoRestore:status'
      ? { status: 'capturing', phase: 'capture', generation: 1, baselineReady: false, baselineGeneration: null }
      : { done: false, phase: 'capture', processed: 20 }) as T
    expect(await runDemoOperation('capture', 1, call, line => lines.push(line))).toBe(false)
    expect(lines[lines.length - 1]).toContain('INCOMPLETE')
    expect(lines.some(line => line.startsWith('PASS'))).toBe(false)
  })
  test('rejects a false backend completion status', async () => {
    const call: DemoAdminCall = async <T>(path: string): Promise<T> => (path === 'demoRestore:status'
      ? { status: 'restoring', generation: 3, baselineReady: true, baselineGeneration: 1 }
      : { done: true, phase: 'ready', processed: 0 }) as T
    await expect(runDemoOperation('reset', 1, call, () => {})).rejects.toThrow('without a matching ready status')
  })
})
