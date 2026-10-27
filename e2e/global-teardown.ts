import { lstat, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

export default async function globalTeardown() {
  const testResults = path.resolve('test-results')
  const root = path.join(testResults, 'saga-playwright-gateway')
  try {
    const resultsStat = await lstat(testResults)
    const rootStat = await lstat(root)
    if (resultsStat.isSymbolicLink() || !resultsStat.isDirectory() || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw new Error('Refusing to clean unsafe Playwright fixture path')
    }
    if (await realpath(root) !== root || path.dirname(await realpath(root)) !== await realpath(testResults)) {
      throw new Error('Refusing to clean fixture outside test-results')
    }
    await rm(root, { recursive: true, force: false })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
