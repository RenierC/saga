import { homedir } from 'node:os'
import { resolve } from 'node:path'

// Where the always-on library keeps everything: app/ (its own worktree of `main`), library/ (its Convex data,
// the SAGA_DATA_ROOT of `bun run library:serve`) and exports/ (backups). SAGA_LIBRARY_HOME overrides it;
// otherwise it follows the XDG data directory. The package.json `library:*` and `scratch:seed` scripts read it
// by running this file, and the agent CLI imports it, so this is the one place that says where the library is.
export const libraryHome = resolve(
  process.env.SAGA_LIBRARY_HOME ||
    resolve(process.env.XDG_DATA_HOME || resolve(homedir(), '.local/share'), 'saga-convex'),
)

if (import.meta.main) console.log(libraryHome)
