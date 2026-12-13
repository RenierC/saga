import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'

// Where the always-on library keeps everything: app/ (its own worktree of `main`), library/ (its Convex data,
// the SAGA_DATA_ROOT of `bun run library:serve`) and exports/ (backups). SAGA_LIBRARY_HOME overrides it;
// otherwise it follows the XDG data directory. The package.json `library:*` and `scratch:seed` scripts read it
// by running this file, and the agent CLI imports it, so this is the one place that says where the library is.
// Relative values are refused (SAGA_LIBRARY_HOME) or ignored (XDG_DATA_HOME, as its spec says): `bun run library`
// resolves this again from inside app/, so a relative path would name a different folder there.
const override = process.env.SAGA_LIBRARY_HOME
if (override && !isAbsolute(override)) throw new Error(`SAGA_LIBRARY_HOME must be an absolute path, not ${override}.`)
const xdgData = process.env.XDG_DATA_HOME
export const libraryHome =
  override || resolve(xdgData && isAbsolute(xdgData) ? xdgData : resolve(homedir(), '.local/share'), 'saga-convex')

if (import.meta.main) console.log(libraryHome)
