/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by scripts/saga-dev.ts when no SAGA_DATA_ROOT is given: the app is serving the scratch library. */
  readonly VITE_SAGA_SCRATCH?: string
}
