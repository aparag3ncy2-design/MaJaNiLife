import { offlineMapManifest } from './src/offlineManifest'
import { defineConfig, type Connect } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

function resolveTitleFont() {
  // Vite fingerprints this file and includes it in the offline map. Never
  // inline the base64 input into the client or overwrite a designer's copy.
  const encoded = process.env.BLAIR_MEDIUM_WOFF2_BASE64
  if (encoded) {
    const data = Buffer.from(encoded, 'base64')
    if (
      data.length < 48 ||
      data.toString('ascii', 0, 4) !== 'wOF2' ||
      data.readUInt32BE(8) !== data.length
    )
      throw new Error('Invalid Blair Medium WOFF2 build asset')
    const dir = fileURLToPath(new URL('./node_modules/.cache/guide-fonts/', import.meta.url))
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'blair-medium.woff2')
    writeFileSync(file, data)
    return file
  }
  const local = ['blair-medium.woff2', 'blair-medium.ttf']
    .map((name) => fileURLToPath(new URL('./src/fonts/' + name, import.meta.url)))
    .find((path) => existsSync(path))
  if (!local && process.env.VERCEL_ENV === 'production')
    throw new Error('Set BLAIR_MEDIUM_WOFF2_BASE64 before publishing the guest guide')
  return local
}
const titleFont = resolveTitleFont()

// Never serve the local database as a static file. The development handler
// also checks that the client and Host header are both loopback addresses.
function attachService({ middlewares }: { middlewares: Connect.Server }) {
  const handler = new URL('./server/dev.mjs', import.meta.url).href
  middlewares.use(async (req, res, next) => {
    if (!['/api/service', '/api/push'].includes(req.url?.split('?')[0] || '')) return next()
    try {
      await (await import(handler)).default(req, res)
    } catch (error) {
      next(error)
    }
  })
}

export default defineConfig({
  resolve: {
    alias: titleFont ? { '@title-font': titleFont } : {},
  },
  plugins: [
    react(),
    offlineMapManifest(),
    {
      name: 'guide-title-font',
      enforce: 'pre',
      transform(code, id) {
        if (!titleFont && id.endsWith('/src/style.css')) {
          return code.replace("url('@title-font'), ", '')
        }
      },
      transformIndexHtml(_, { bundle }) {
        const font = Object.keys(bundle ?? {}).find((file) =>
          /^assets\/blair-medium-.*\.woff2$/.test(file),
        )
        if (!font) return
        return [
          {
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              href: '/' + font,
              type: 'font/woff2',
              crossorigin: 'anonymous',
            },
          },
        ]
      },
    },
    {
      name: 'local-room-service',
      configureServer: attachService,
      configurePreviewServer: attachService,
    },
  ],
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.room-service/**'] },
    watch: { ignored: ['**/.room-service/**'] },
  },
  worker: { format: 'es' },
  optimizeDeps: { include: ['three', 'three/webgpu', 'three/tsl'] },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/three/build/three.core.js')) return 'three-core'
        },
      },
    },
  },
})
