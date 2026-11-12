import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

// Loaded by Bun's test runner before any test imports the process-bound DB.
const requested = process.env.SAGA_DB_PATH
if (requested === undefined) {
  process.env.SAGA_DB_PATH = ':memory:'
} else if (requested !== ':memory:') {
  const root = path.join(realpathSync(path.resolve(import.meta.dir, '..')), 'test-results')
  const target = path.resolve(requested)
  const relative = path.relative(root, target)
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Test database must be :memory: or inside this checkout’s test-results')
  }

  function check(candidate: string, directory: boolean) {
    try {
      const stat = lstatSync(candidate)
      if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) {
        throw new Error(`Unsafe test database path: ${candidate}`)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  let current = root
  check(current, true)
  const parts = relative.split(path.sep)
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]!)
    check(current, i < parts.length - 1)
  }
  for (const suffix of ['-wal', '-shm', '-journal']) check(target + suffix, false)
}
