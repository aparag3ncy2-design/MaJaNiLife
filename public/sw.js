// The offline map is explicitly saved in src/offline.ts. No runtime requests,
// guest details, API results or credentials are written by this worker.
const mapCache = 'mj-property-map-v1'
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.search) return
  const page =
    request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')
  if (
    !page &&
    !/^\/(?:assets\/|flight\/|guide\/|icon-\d+\.png$|majanilife\.svg$|manifest\.webmanifest$)/.test(
      url.pathname,
    )
  )
    return
  event.respondWith(
    (async () => {
      // Hashed chunks are immutable. Online navigations and unversioned
      // artwork should still refresh when the team publishes a new build.
      const match = () => caches.match(page ? '/' : url.pathname, { cacheName: mapCache })
      if (!self.navigator.onLine || url.pathname.startsWith('/assets/')) {
        const stored = await match().catch(() => undefined)
        if (stored) return stored
      }
      try {
        return await fetch(request)
      } catch (error) {
        // Match the anonymous download key. A module fetch may have a
        // different Origin header from a same-site download of that module.
        const stored = await match()
        if (stored) return stored
        throw error
      }
    })(),
  )
})

// iOS adds "from <app>" and Android supplies a source header. Give the
// system just one short title. The full announcement stays in Events.
function alertTitle(body) {
  const text = typeof body === 'string' ? body.replace(/\s+/gu, ' ').trim() : ''
  if (!text) return 'MJ WEDDING'
  const limit = 22
  if (text.length <= limit) return text
  const chars = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter().segment(text), (part) => part.segment)
    : Array.from(text)
  if (chars.length <= limit) return text
  const prefix = chars.slice(0, limit - 1).join('')
  const space = prefix.lastIndexOf(' ')
  const cut = chars[limit - 1] !== ' ' && space >= 12 ? prefix.slice(0, space) : prefix
  return cut.trimEnd() + '…'
}

function validOrderId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
}

function isDesk(url) {
  return url.pathname === '/' && /^#admin(?:\?|$)/.test(url.hash)
}

async function orderAlert(notice) {
  const test = notice.orderTest === true
  const orderId = !test && validOrderId(notice.id) ? notice.id : undefined
  // The lock screen can be read by anyone. Show only a generic message,
  // even if a future server sends extra order details in the payload.
  await self.registration.showNotification(test ? 'MJ Mart · Test alert' : 'MJ Mart · New order', {
    icon: '/icon-192.png',
    body: test ? 'Order alerts are on for this phone.' : 'Tap to view the order.',
    silent: false,
    tag: test ? 'mj-order-test' : orderId ? 'mj-order-' + orderId : undefined,
    renotify: test,
    data: { orders: true, orderId },
  })
  if (!orderId) return
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  for (const client of windows) {
    if (!isDesk(new URL(client.url))) continue
    try {
      client.postMessage({ type: 'order-received', orderId })
    } catch {
      // Losing a tab during delivery should not affect the other desks.
    }
  }
}

self.addEventListener('push', (event) => {
  let notice
  try {
    notice = event.data?.json()
  } catch {
    // A notification still needs to be visible if its payload cannot be read.
  }
  if (notice?.order === true || notice?.orderTest === true) {
    event.waitUntil(orderAlert(notice))
    return
  }
  const test = notice?.soundCheck === true
  event.waitUntil(
    self.registration.showNotification(test ? 'Sound check' : alertTitle(notice?.body), {
      icon: '/icon-192.png',
      // Send now and scheduled announcements use the phone's own alert tone.
      // Each announcement has a fresh tag. A retry replaces the same alert quietly.
      silent: false,
      tag: test ? 'mj-sound-check' : notice?.id ? 'announcement-' + notice.id : undefined,
      renotify: test,
      data: { updates: !test },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  if (event.notification.tag === 'mj-sound-check') return
  event.waitUntil(
    (async () => {
      const updates = event.notification.data?.updates === true
      const meal = !updates && event.notification.data?.meal === true
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (event.notification.data?.orders === true) {
        const id = event.notification.data.orderId
        const orderId = validOrderId(id) ? id : undefined
        for (const client of windows) {
          if (!isDesk(new URL(client.url))) continue
          try {
            await client.focus()
            client.postMessage(orderId ? { type: 'open-orders', orderId } : { type: 'open-orders' })
            return
          } catch {
            // The desk can close between finding it and focusing it.
          }
        }
        return self.clients.openWindow(orderId ? '/#admin?order=' + orderId : '/#admin')
      }
      const guide = windows.find((client) => {
        const url = new URL(client.url)
        return url.pathname === '/' && !isDesk(url)
      })
      if (guide) {
        try {
          await guide.focus()
          guide.postMessage({ type: 'open-events', updates, meal })
          return
        } catch {
          // The guest may have closed the guide since matchAll().
        }
      }
      await self.clients.openWindow(updates ? '/#updates' : meal ? '/#meals' : '/#events')
    })(),
  )
})
