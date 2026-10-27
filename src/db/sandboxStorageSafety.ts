import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

// This module intentionally performs no database or filesystem writes. It only
// derives the real worktree location and validates a sandbox path when asked.
export const repositoryRoot = realpathSync(path.resolve(import.meta.dir, '../..'))
export const sandboxDataDirectory = path.join(repositoryRoot, 'data')
export const sandboxDatabasePath = path.join(sandboxDataDirectory, 'saga.dev.db')

function assertStorageSafe(dataDirectory: string, databasePath: string, expectedDataDirectory: string, expectedDatabasePath: string): void {
  const dataDirectoryStat = lstatSync(dataDirectory)
  if (!dataDirectoryStat.isDirectory() || dataDirectoryStat.isSymbolicLink()) {
    throw new Error(`Refusing sandbox operation; data directory is not a real directory: ${dataDirectory}`)
  }
  if (realpathSync(dataDirectory) !== expectedDataDirectory) {
    throw new Error(`Refusing sandbox operation; data directory resolves outside the worktree: ${dataDirectory}`)
  }

  try {
    const databaseStat = lstatSync(databasePath)
    if (!databaseStat.isFile() || databaseStat.isSymbolicLink()) {
      throw new Error(`Refusing sandbox operation; database is not a regular file: ${databasePath}`)
    }
    if (databaseStat.nlink !== 1) {
      throw new Error(`Refusing sandbox operation; database has ${databaseStat.nlink} hard links: ${databasePath}`)
    }
    if (realpathSync(databasePath) !== expectedDatabasePath) {
      throw new Error(`Refusing sandbox operation; database resolves outside the sandbox: ${databasePath}`)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
}

function isSandboxPath(databasePath: string): boolean {
  const resolvedPath = path.resolve(databasePath)
  if (resolvedPath === sandboxDatabasePath) return true
  if (path.basename(resolvedPath) !== path.basename(sandboxDatabasePath)) return false
  try {
    return realpathSync(path.dirname(resolvedPath)) === sandboxDataDirectory
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

/**
 * Protects the persistent sandbox before any caller opens its SQLite file.
 * Explicit temporary/test paths and separately validated personal paths are
 * intentionally outside this sandbox-only check.
 */
export function assertSandboxDatabaseSafe(databasePath: string): void {
  if (!isSandboxPath(databasePath)) return
  assertStorageSafe(sandboxDataDirectory, sandboxDatabasePath, sandboxDataDirectory, sandboxDatabasePath)
}

// Test-only seam for alternate layouts; production callers use the exact-path
// function above and cannot provide an alternate repository target.
export function assertSandboxDatabaseSafeForTests(dataDirectory: string, databasePath: string): void {
  const expectedDataDirectory = realpathSync(dataDirectory)
  assertStorageSafe(dataDirectory, databasePath, expectedDataDirectory, path.join(expectedDataDirectory, 'saga.dev.db'))
}
