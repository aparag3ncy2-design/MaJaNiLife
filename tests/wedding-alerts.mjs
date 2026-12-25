import { fillLogin } from './guest-login.mjs'
// Run after npm run build. Keep subscriptions and simulated pushes on localhost.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'
import { generateVAPIDKeys } from 'web-push'

const folder = mkdtempSync(join(tmpdir(), 'mj-alerts-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'alerts.db')
const server = await preview({ preview: { host: '127.0.0.1', port: 4479 }, logLevel: 'error' })
const context = await chromium.launchPersistentContext(join(folder, 'browser'), {
  executablePath: process.env.CHROMIUM,
  ...devices['Pixel 7'],
  viewport: { width: 320, height: 568 },
  deviceScaleFactor: 1,
})
try {
  await context.grantPermissions(['notifications', 'geolocation'], { origin: server.resolvedUrls.local[0] })
  const page = context.pages()[0] ?? await context.newPage()
  page.setDefaultTimeout(10000)
  const writes = []
  context.on('request', (request) => {
    if (request.method() === 'POST') writes.push(request.url())
  })
  // Check the browser's notification tray before and after room sign-in.
  const first = await context.newPage()
  first.setDefaultTimeout(10000)
  await first.goto(server.resolvedUrls.local[0])
  assert.equal(await first.title(), 'MaJaNiLife')
  assert.equal(await first.locator('meta[name=apple-mobile-web-app-title]').getAttribute('content'), 'MaJaNiLife')
  assert.equal(await first.locator('link[rel=apple-touch-icon]').getAttribute('href'), '/icon-180.png')
  const manifest = await first.evaluate(async () => (await fetch('/manifest.webmanifest')).json())
  assert.deepEqual([manifest.name, manifest.short_name], ['MaJaNiLife', 'MaJaNiLife'])
  await first.getByRole('checkbox', { name: 'Location' }).uncheck()
  await first.getByRole('button', { name: 'Allow notifications' }).tap()
  await first.getByLabel('Mobile number', { exact: true }).waitFor()
  await first.evaluate(async () => { await navigator.serviceWorker.ready })
  const worker = context.serviceWorkers()[0]
  const notices = () => worker.evaluate(async () =>
    (await self.registration.getNotifications()).map((item) => [item.tag, item.silent, item.renotify]))
  assert.deepEqual(await notices(), [], 'Accepting permission must be silent')
  await first.reload()
  await first.getByLabel('Mobile number', { exact: true }).waitFor()
  assert.deepEqual(await notices(), [], 'Reload must stay silent')
  assert.equal(writes.length, 0)
  await first.close()
  // Stand in for the remote push provider. Use the real guest API, worker
  // and browser notification service.
  await page.addInitScript((keys) => {
    Object.defineProperty(navigator, 'platform', { value: 'Linux armv8l' })
    window.soundChecks = 0
    const show = ServiceWorkerRegistration.prototype.showNotification
    ServiceWorkerRegistration.prototype.showNotification = async function (title, options) {
      await show.call(this, title, options)
      window.soundChecks++
    }
    PushManager.prototype.getSubscription = async () => null
    PushManager.prototype.subscribe = async () => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/test',
      toJSON() { return { endpoint: this.endpoint, keys } },
      unsubscribe: async () => true,
    })
  }, { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const login = async (code, hash) => {
    await page.goto(server.resolvedUrls.local[0] + hash)
    await fillLogin(page, code)
    await button('Sign in').tap()
  }
  const queued = []
  await page.route('**/api/push', async (route) => {
    const r = route.request()
    if (r.method() !== 'POST' || r.postDataJSON().action !== 'testSound') return route.continue()
    // Don't actually deliver the delayed test to an external provider.
    queued.push({ actor: r.headers()['x-service-actor'], ...r.postDataJSON() })
    await route.fulfill({ json: { scheduledFor: Date.now() + 15000 } })
  })
  await login('204', '#stay')
  await button('Wedding alerts').tap()
  const sheet = page.getByRole('dialog', { name: 'Wedding alerts' })
  for (const active of [false, true]) {
    const action = active ? 'Turn off notifications' : 'Turn on notifications'
    await button(action).waitFor()
    if (active) await sheet.getByText('Alerts are on for this phone.').waitFor()
    assert.doesNotMatch(await sheet.innerText(), /test|sound check|silent mode/i)
    assert.equal(await sheet.locator('.sheet-content button').count(), 1)
    assert.equal(await sheet.evaluate((el) => el.scrollWidth > el.clientWidth), false)
    assert.deepEqual(await notices(), [])
    assert.equal(await page.evaluate(() => window.soundChecks), 0)
    if (active && process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'mj-guest-alerts.png') })
    await button(action).tap()
  }
  await button('Turn on notifications').waitFor()
  assert.deepEqual(await notices(), [])
  assert.deepEqual(queued, [])
  await sheet.getByRole('button', { name: 'Close' }).tap()
  await button('Sign out').tap()
  await page.getByLabel('Mobile number', { exact: true }).waitFor()
  await login('ROYAL-PLANNER', '#admin')
  await page.getByText('Wedding schedule', { exact: true }).waitFor()
  assert.equal(await page.getByText('Private sound check').count(), 0)
  await button('Sign out').tap()
  await page.getByLabel('Mobile number', { exact: true }).waitFor()
  await login('ROYAL-DESK', '#admin')
  await page.locator('.desk-tabs').getByRole('button', { name: 'Events' }).tap()
  await page.getByText('Private sound check').tap()
  assert.equal(await page.evaluate(() => window.soundChecks), 0)
  assert.deepEqual(await notices(), [])
  await button('Test sound').tap()
  await page.getByText(/Test sent to this device/).waitFor()
  assert.equal(await page.evaluate(() => window.soundChecks), 1)
  assert.deepEqual(await notices(), [['mj-sound-check', false, true]])
  assert.deepEqual(queued, [])
  await button('Test in 15s').tap()
  await page.getByText(/Close MaJaNiLife now/).waitFor()
  assert.equal(queued.length, 1)
  assert.equal(queued[0].actor, 'admin')
  assert.equal(queued[0].subscription.endpoint, 'https://fcm.googleapis.com/fcm/send/test')
  assert.equal(await button('Scheduled').isDisabled(), true)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'mj-private-queued.png') })
  await page.close()

  // Both send modes arrive in the worker with a distinct announcement ID.
  const result = await worker.evaluate(async () => {
    // Some browsers report silent=false even when the app omitted the setting.
    const requested = []
    const show = self.registration.showNotification.bind(self.registration)
    self.registration.showNotification = (title, options) => {
      requested.push([title, 'body' in options, options.silent, options.renotify, options.icon, options.tag])
      return show(title, options)
    }
    const messages = {
      now: 'BHAGO\nHALDI',
      scheduled: '  RUNNN    ITS\r\n BAAARAT ',
      long: 'The wedding starts at 6 PM in the garden. Please arrive early.',
      private: 'This test alert is just for this device.',
    }
    for (const [id, body] of Object.entries(messages)) {
      const payload = id === 'private'
        ? { id, soundCheck: true, title: 'Sound check', body }
        : { id, title: 'MJ WEDDING', body }
      const event = new PushEvent('push', { data: JSON.stringify(payload) })
      let done
      event.waitUntil = (work) => { done = work }
      self.dispatchEvent(event)
      await done
    }
    const announcements = (await self.registration.getNotifications())
      .filter((item) => item.data?.updates)
      .map((item) => [item.tag, item.title, item.body, item.silent, item.renotify]).sort()
    return { requested, announcements }
  })
  assert.deepEqual(result.requested, [
    ['BHAGO HALDI', false, false, false, '/icon-192.png', 'announcement-now'],
    ['RUNNN ITS BAAARAT', false, false, false, '/icon-192.png', 'announcement-scheduled'],
    ['The wedding starts at…', false, false, false, '/icon-192.png', 'announcement-long'],
    ['Sound check', false, false, true, '/icon-192.png', 'mj-sound-check'],
  ])
  assert.deepEqual(result.announcements, [
    ['announcement-long', 'The wedding starts at…', '', false, false],
    ['announcement-now', 'BHAGO HALDI', '', false, false],
    ['announcement-scheduled', 'RUNNN ITS BAAARAT', '', false, false],
  ])
  // With the last tab closed, exercise the installed worker and Chromium's
  // notification tray. A synthetic push keeps this test local.
  const order = await worker.evaluate(async () => {
    const id = 'c9e629b6-6ec6-4d22-9012-c3f08b500616'
    const event = new PushEvent('push', { data: JSON.stringify({ order: true, id }) })
    let done
    event.waitUntil = work => { done = work }
    self.dispatchEvent(event)
    await done
    const [notification] = await self.registration.getNotifications({ tag: 'mj-order-' + id })
    return [notification.title, notification.silent, notification.data.orderId]
  })
  assert.deepEqual(order, ['MJ Mart · New order', false, 'c9e629b6-6ec6-4d22-9012-c3f08b500616'])
  console.log('Staff orders, guest alerts and private sound checks passed in Chromium with closed-page notification delivery.')
} finally {
  await context.close()
  await server.close()
  rmSync(folder, { recursive: true, force: true })
}
