// Keep this name in sync with public/sw.js. Only explicit downloads populate it.
const mapCache = 'mj-property-map-v1'
const staticPath =
  /^\/(?:assets\/[\w.-]+\.(?:js|css|woff2|ttf)|(?:flight|guide)\/[\w-]+\.webp|majanilife\.svg|manifest\.webmanifest|icon-(?:32|180|192|512)\.png)$/

function entryScript() {
  return document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src
}

export async function isMapSaved(): Promise<boolean> {
  try {
    const script = entryScript()
    return !!(script && (await caches.match(script, { cacheName: mapCache })))
  } catch {
    return false
  }
}

export async function saveMap(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('caches' in window))
    throw new Error('Offline maps need a secure browser with storage enabled.')
  if (import.meta.env.DEV) throw new Error('Open the production preview to save the map.')

  const manifest = await fetch('/offline-map.json', { cache: 'no-store', credentials: 'omit' })
  if (!manifest.ok) throw new Error('Connect to the internet to save the map.')
  const files: unknown = await manifest.json()
  const script = entryScript()
  if (
    !script ||
    !Array.isArray(files) ||
    !files.every((file) => typeof file === 'string' && staticPath.test(file)) ||
    !files.includes(new URL(script).pathname)
  )
    throw new Error('Refresh the page to get the latest map.')

  await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const cache = await caches.open(mapCache)
  const previous = await cache.keys()
  const paths = new Set<string>(['/', ...files])
  // addAll commits atomically. An interrupted update leaves the old map intact.
  await cache.addAll(
    Array.from(
      paths,
      (path) => new Request(path, { cache: 'reload', credentials: 'omit', redirect: 'error' }),
    ),
  )
  for (const key of previous) if (!paths.has(new URL(key.url).pathname)) await cache.delete(key)
}
