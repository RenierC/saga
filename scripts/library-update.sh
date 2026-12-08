#!/usr/bin/env bash
# `bun run library:update`: move the owner's library to the current `main`.
# The library runs from its own worktree (~/.local/share/saga-convex/app, detached at `main`), so edits in
# ~/Projects/saga never reach it until this runs: back up, check out main, install, restart the service.
set -euo pipefail
app="$HOME/.local/share/saga-convex/app"
bun run library:export
git -C "$app" checkout --detach main
(cd "$app" && bun install --frozen-lockfile)
systemctl --user restart saga-library
echo "Library is restarting on $(git -C "$app" log -1 --format='%h %s'). Follow it with: bun run library:logs"
