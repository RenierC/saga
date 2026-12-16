/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by scripts/saga-dev.ts when no SAGA_DATA_ROOT is given: the app is serving the scratch library. */
  readonly VITE_SAGA_SCRATCH?: string
  /** A hosted build's Convex deployment URL (Vercel sets it via `convex deploy --cmd-url-env-var-name`). */
  readonly VITE_CONVEX_URL?: string
}
