import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

// Include workers and both renderer backends, even on a phone that has
// only fetched one. Never crawl the site or collect runtime requests.
export function offlineMapManifest(): Plugin {
  let publicDir: string
  return {
    name: 'offline-map-manifest',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir
    },
    generateBundle(_, bundle) {
      const compiled = Object.keys(bundle).filter(
        (file) =>
          /^assets\/[\w.-]+\.(?:js|css|woff2|ttf)$/.test(file) &&
          !/^assets\/(?:Admin|Service|GuestShop|Walk)-/.test(file),
      )
      const artwork = ['flight', 'guide'].flatMap((dir) =>
        readdirSync(join(publicDir, dir))
          .filter((file) => /^[\w-]+\.webp$/.test(file))
          .map((file) => dir + '/' + file),
      )
      const files = [
        ...compiled,
        ...artwork,
        'majanilife.svg',
        'manifest.webmanifest',
        'icon-32.png',
        'icon-180.png',
        'icon-192.png',
        'icon-512.png',
      ]
      this.emitFile({
        type: 'asset',
        fileName: 'offline-map.json',
        source: JSON.stringify(files.sort().map((file) => '/' + file)),
      })
    },
  }
}
