import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src/web/src', import.meta.url)),
    },
  },
  server: {
    port: Number(process.env.SAGA_WEB_PORT ?? 3004),
    strictPort: true,
    proxy: process.env.VITE_SAGA_BOOKS_CONVEX === 'true' ? undefined : {
      '/api': {
        target: `http://127.0.0.1:${process.env.SAGA_API_PORT ?? 3090}`,
        changeOrigin: true,
      },
    },
  },
})
