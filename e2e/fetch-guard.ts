// This side-effect module must remain the first dependency of api-server.ts.
// Import evaluation installs the guard before provider singleton construction.
globalThis.fetch = async input => {
  const url = new URL(String(input))
  throw new Error(`Unexpected external request in isolated E2E fixture: ${url.origin}${url.pathname}`)
}