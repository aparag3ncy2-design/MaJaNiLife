export type Settings = {
  applicationServerKey: Uint8Array<ArrayBuffer>
  registration: ServiceWorkerRegistration
  subscription: PushSubscription | null
  active: boolean
}

export function support() {
  const appleMobile =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !/Android/.test(navigator.userAgent))
  const installed =
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  if (appleMobile && !installed) return 'install'
  if (
    !window.isSecureContext ||
    !('Notification' in window) ||
    typeof Notification.requestPermission !== 'function' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('ServiceWorkerRegistration' in window) ||
    !('showNotification' in ServiceWorkerRegistration.prototype)
  )
    return 'unsupported'
  return Notification.permission === 'denied' ? 'blocked' : 'supported'
}

type Command =
  | { action: 'orderConfig' }
  | { action: 'subscribe' | 'testSound' | 'subscribeOrders'; subscription: PushSubscriptionJSON }
  | { action: 'status' | 'unsubscribe' | 'orderStatus' | 'testOrder' | 'unsubscribeOrders'; endpoint: string }

export async function request(actor: string, command?: Command) {
  const response = await fetch('/api/push', {
    method: command ? 'POST' : 'GET',
    headers: { 'X-Service-Actor': actor, ...(command && { 'Content-Type': 'application/json' }) },
    body: command && JSON.stringify(command),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('Notification request failed', { cause: response.status })
  return response.json()
}

// A failed activation can leave serviceWorker.ready pending indefinitely.
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(Error('Notification setup timed out')), ms)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

// Permission alone must never display a notification.
export async function allowNotifications() {
  return Notification.permission === 'default'
    ? Notification.requestPermission()
    : Notification.permission
}

export function settings(actor: string): Promise<Settings | null> {
  return withTimeout(loadSettings(actor, false), 20000)
}

export function orderSettings(): Promise<Settings | null> {
  return withTimeout(loadSettings('admin', true), 20000)
}

async function loadSettings(actor: string, orders: boolean): Promise<Settings | null> {
  // Register again if the guide was opened offline. Wait for activation before
  // showing the button so permission can be requested directly from the tap.
  const [config] = await Promise.all([
    request(actor, orders ? { action: 'orderConfig' } : undefined),
    navigator.serviceWorker.register('/sw.js'),
  ])
  if (!config.enabled || !config.publicKey) return null
  const key = config.publicKey.replace(/-/g, '+').replace(/_/g, '/')
  const applicationServerKey = Uint8Array.from(atob(key), (char) => char.charCodeAt(0))
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  const current = { applicationServerKey, registration, subscription, active: false }
  // The private owner can check this device without joining the guest list.
  if (actor === 'admin' && !orders) return current
  // A device can stay subscribed beyond the guest's sign-in. Check the
  // endpoint as well as this session before showing the on/off state.
  if (subscription && Notification.permission === 'granted' && sameKey(current)) {
    const saved = await request(actor, {
      action: orders ? 'orderStatus' : 'status', endpoint: subscription.endpoint,
    })
    current.active = saved.subscribed === true
  }
  return current
}

function sameKey({ subscription, applicationServerKey }: Settings) {
  const previous = subscription?.options?.applicationServerKey
  if (!previous) return true
  return previous.byteLength === applicationServerKey.byteLength &&
    new Uint8Array(previous).every((byte, i) => byte === applicationServerKey[i])
}

export async function deviceSubscription(current: Settings) {
  if (Notification.permission !== 'granted') return null
  const { applicationServerKey } = current
  let subscription = current.subscription
  if (subscription && !sameKey(current)) {
    await subscription.unsubscribe()
    subscription = null
  }
  return subscription ?? current.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  })
}

export async function enable(actor: string, current: Settings) {
  const subscription = await deviceSubscription(current)
  if (!subscription) return null
  const saved = await request(actor, { action: 'subscribe', subscription: subscription.toJSON() })
  if (saved.subscribed !== true) throw Error()
  return subscription
}
