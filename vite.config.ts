import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// The client talks to Convex through its own origin: /api (HTTP, the sync websocket and storage) is
// proxied to the local backend on loopback. That is what lets `tailscale serve` put one HTTPS origin in
// front of the whole app for the phone. scripts/saga-dev.ts sets the ports.
const convex = `http://127.0.0.1:${process.env.SAGA_CLOUD_PORT ?? 3220}`
const shared = {
  port: Number(process.env.SAGA_WEB_PORT ?? 34391),
  strictPort: true,
  // `tailscale serve` forwards the machine's tailnet name (<machine>.<tailnet>.ts.net) as the Host.
  allowedHosts: ['.ts.net'],
  proxy: { '/api/': { target: convex, ws: true } },
}

export default defineConfig({
  // No .env files: the Convex CLI writes VITE_CONVEX_URL (the loopback backend) into .env.local, and the client must
  // keep using its own origin locally. Only a hosted build sets VITE_CONVEX_URL, in its environment (src/app/main.tsx).
  envDir: false,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@convex': fileURLToPath(new URL('./convex', import.meta.url)),
    },
  },
  server: shared,
  preview: shared,
})
