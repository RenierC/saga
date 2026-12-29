import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite'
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

// The hosted demo's link preview (LinkedIn, chat apps). It has to be in the served HTML, since crawlers may not run
// JavaScript, and the image needs an absolute URL. Other builds get none of it: the text and address are the demo's.
const demoUrl = 'https://saga.reniercuervo.com'
const demoTitle = 'Saga: a private media journal'
const demoDescription =
  'A private media journal for anime, movies, series, books and games, driven from the keyboard. Runs on your own machine; the demo resets every night.'
const demoPreview: Record<string, string> = {
  'og:type': 'website',
  'og:site_name': 'Saga',
  'og:title': demoTitle,
  'og:description': demoDescription,
  'og:url': `${demoUrl}/`,
  'og:image': `${demoUrl}/link-preview.jpg`,
  'og:image:width': '1200',
  'og:image:height': '630',
  'og:image:alt': 'Saga’s movie shelf: a grid of posters, each with a rating',
}
const linkPreview: Plugin = {
  name: 'saga-link-preview',
  transformIndexHtml: (): HtmlTagDescriptor[] =>
    process.env.VITE_CONVEX_URL
      ? [
          { tag: 'meta', attrs: { name: 'description', content: demoDescription } },
          ...Object.entries(demoPreview).map(([property, content]) => ({ tag: 'meta', attrs: { property, content } })),
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        ]
      : [],
}

export default defineConfig({
  // No .env files: the Convex CLI writes VITE_CONVEX_URL (the loopback backend) into .env.local, and the client must
  // keep using its own origin locally. Only a hosted build sets VITE_CONVEX_URL, in its environment (src/app/main.tsx).
  envDir: false,
  plugins: [react(), tailwindcss(), linkPreview],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@convex': fileURLToPath(new URL('./convex', import.meta.url)),
    },
  },
  server: shared,
  preview: shared,
})
