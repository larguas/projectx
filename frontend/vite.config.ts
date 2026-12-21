import { createReadStream, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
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
  plugins: [react(), tailwindcss(), mediaDevServer()],
  resolve: {
    alias: {
      // Packs i18n partagés à la racine du repo (F25) — déclarés avant '@'.
      '@i18n': fileURLToPath(new URL('../i18n', import.meta.url)),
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
      // Feature 10 (temps réel) : WS monté sur le proxy via /ws.
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
      // /media n'est PAS proxyé : le middleware `mediaDevServer` (ci-dessous,
      // dev uniquement) sert les fichiers directement depuis backend/media.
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
    // Fuseau horaire FIGÉ : certaines assertions comparent des heures formatées
    // en heure LOCALE (Intl.DateTimeFormat au fuseau par défaut) — sans pin, la
    // suite dépend de la machine d'exécution (Etc/UTC en atelier, Europe/Paris
    // sur les serveurs) et diverge (ex. puce horaire du tableau de bord).
    env: { TZ: 'UTC' },
    coverage: {
      provider: 'v8',
    },
  },
})

/**
 * Types MIME des fichiers servis sous `/media/` (dev uniquement) — fonction
 * pure auto-contenue dans la config (imports relatifs dans une config Vite ne
 * sont pas fiables : ce fichier doit rester autonome). Tout fichier sans type
 * connu est servi en octets bruts — jamais en HTML censé être affiché.
 */
function contentTypeFor(extension: string): string {
  const types: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.csv': 'text/csv; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    // Clips animés d'exercices (F08) : servis comme vidéo, pas octets bruts —
    // les navigateurs refusent les médias `application/octet-stream`.
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.ogv': 'video/ogg',
    '.mov': 'video/quicktime',
  }
  return types[extension.toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Dev uniquement — le backend ne sert pas encore de fichiers statiques (F21,
 * Nginx). Ce middleware sert directement les dossiers `backend/media/` sous
 * `/media/`, pour que les photos (bibliothèque + uploads) soient visibles en
 * dev. Jamais en production : `vite build` ne monte pas ce middleware
 * (`configureServer` = dev server uniquement) et Nginx demeure responsable
 * du service des médias en déploiement.
 */
function mediaDevServer(): Plugin {
  const mediaRoot = resolve(fileURLToPath(new URL('./../backend/media', import.meta.url)))
  return {
    name: 'emg-media-dev-server',
    configureServer(server) {
      server.middlewares.use('/media', (req, res) => {
        let raw
        try {
          raw = decodeURIComponent((req.url ?? '').split('?')[0] ?? '/')
        } catch {
          res.statusCode = 400
          res.end('Bad Request')
          return
        }
        const rel = raw.replace(/^\/+/, '')
        const filePath = resolve(mediaRoot, rel)
        if (!filePath.startsWith(mediaRoot + sep) && filePath !== mediaRoot) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        let stat
        try {
          stat = statSync(filePath)
        } catch {
          res.statusCode = 404
          res.end('Not Found')
          return
        }
        if (!stat.isFile()) {
          res.statusCode = 404
          res.end('Not Found')
          return
        }
        res.statusCode = 200
        res.setHeader('Content-Type', contentTypeFor(extname(filePath)))
        res.setHeader('Content-Length', String(stat.size))
        res.setHeader('Cache-Control', 'no-cache')
        createReadStream(filePath).pipe(res)
      })
    },
  }
}
