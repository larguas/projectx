import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Accès réseau de dev (F02) : par défaut Vite n'écoute que sur le loopback et
// l'accès distant passe par un tunnel SSH (docs/DEV.md). L'exposition réseau
// reste une option explicite, réservée à un réseau privé de confiance.
const devHost = process.env.VITE_DEV_HOST ?? '127.0.0.1'
const allowedHosts = (process.env.VITE_DEV_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)

if (devHost !== '127.0.0.1' && devHost !== 'localhost' && allowedHosts.length === 0) {
  console.warn(
    "[vite] VITE_DEV_HOST non-loopback sans VITE_DEV_ALLOWED_HOSTS : les requêtes dont l'en-tête Host n'est pas localhost seront rejetées.",
  )
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // Dev plein-stack (F02) : le navigateur ne parle qu'à Vite ; l'API est
    // portée vers le backend local. Loopback par défaut — l'accès distant passe
    // par un tunnel SSH (voir docs/DEV.md), jamais par une exposition réseau.
    host: devHost,
    port: 5173,
    strictPort: true,
    // Option « réseau de confiance » (docs/DEV.md) : autorise les en-têtes Host
    // des machines du réseau. Inutile en loopback ; sans elle, Vite rejette
    // toute requête dont le Host n'est pas localhost.
    ...(allowedHosts.length > 0 ? { allowedHosts } : {}),
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000' },
      // Le backend n'expose pas encore de WebSocket (feature 07) : la route est
      // en place pour qu'elle fonctionne dès que le support arrivera.
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
      // Le backend ne sert pas encore de fichiers statiques en dev : la route
      // répondra 404 tant que le service média n'existera pas (feature à venir).
      '/media': { target: 'http://127.0.0.1:8000' },
    },
  },
  preview: {
    port: 4173,
  },
  test: {
    // Les specs `e2e/*.spec.ts` appartiennent à Playwright, pas à Vitest.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
    },
  },
})
