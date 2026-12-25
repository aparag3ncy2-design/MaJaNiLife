// Run with node tests/order-phone.mjs, or PREVIEW=1 after npm run build.
// Use a local disposable staff account. Permission, subscriptions and the
// entire push endpoint are test doubles, so no phone or provider is contacted.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'
import { generateVAPIDKeys } from 'web-push'
import { fillLogin } from './guest-login.mjs'

const folder = mkdtempSync(join(tmpdir(), 'rr-order-phone-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'orders.db')
const address = { host: '127.0.0.1', port: 4517 }
let server, browser
try {
  server = process.env.PREVIEW
    ? await preview({ preview: address, logLevel: 'error' })
    : await createServer({ server: { ...address, hmr: false, watch: null }, logLevel: 'error' })
  if ('listen' in server) await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  const { publicKey } = generateVAPIDKeys()
  const endpoint = 'https://fcm.googleapis.com/fcm/send/local-test'
  await page.addInitScript(endpoint => {
    const subscription = { endpoint, toJSON() { return { endpoint, keys: { auth: 'test', p256dh: 'test' } } } }
    Object.defineProperty(navigator, 'platform', { value: 'Linux armv8l' })
    Object.defineProperty(Notification, 'permission', { get: () => sessionStorage.permission || 'default' })
    Notification.requestPermission = async () => {
      if (!navigator.userActivation.isActive) throw Error('Must request permission from a tap')
      sessionStorage.prompts = String(Number(sessionStorage.prompts || 0) + 1)
      return sessionStorage.permission = 'granted'
    }
    PushManager.prototype.getSubscription = async () => sessionStorage.device ? subscription : null
    PushManager.prototype.subscribe = async options => {
      if (!options.userVisibleOnly || options.applicationServerKey.length !== 65) throw Error('Invalid setup')
      sessionStorage.device = '1'
      return subscription
    }
  }, endpoint)
  const calls = []
  let subscribed = false
  let failure
  await page.route('**/api/push*', async route => {
    const req = route.request()
    const body = req.postDataJSON() ?? {}
    calls.push(body.action)
    if (req.headers()['x-service-actor'] !== 'admin' || req.method() !== 'POST')
      return route.fulfill({ status: 403 })
    if (failure) return route.fulfill({ status: failure })
    if (body.action === 'orderConfig') return route.fulfill({ json: { enabled: true, publicKey } })
    if ((body.subscription?.endpoint ?? body.endpoint) !== endpoint) return route.fulfill({ status: 400 })
    if (body.action === 'testOrder' && subscribed)
      return route.fulfill({ json: { scheduledFor: Date.now() + 15000 } })
    if (body.action === 'subscribeOrders') subscribed = true
    else if (body.action === 'unsubscribeOrders') subscribed = false
    else if (body.action !== 'orderStatus') return route.fulfill({ status: 400 })
    return route.fulfill({ json: { subscribed } })
  })

  const button = name => page.getByRole('button', { name, exact: true })
  const alerts = page.locator('.desk-phone-alerts')
  const layout = async label => {
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page.locator('.desk-scroll, .desk-phone-alerts, .desk-phone-alerts button')
      .evaluateAll(nodes => nodes.some(n => n.scrollWidth > n.clientWidth + 2))
    assert.equal(overflow, false, label)
    if (process.env.SHOTS) await page.screenshot({
      path: join(process.env.SHOTS, 'phone-alerts-' + label + '.png'), animations: 'disabled',
    })
  }

  await page.goto(server.resolvedUrls.local[0] + '#admin')
  await fillLogin(page, 'ROYAL-MART')
  await button('Sign in').tap()
  await button('Enable order alerts').waitFor()
  await layout('off')
  assert.deepEqual(calls, [])
  assert.equal(await page.evaluate(() => sessionStorage.prompts), undefined)
  await button('Enable order alerts').tap()
  await button('Test order alerts').waitFor()
  assert.deepEqual(calls, ['orderConfig', 'subscribeOrders'])
  assert.equal(await button('Order sound').count(), 0, 'Use one audio source at a time')
  await layout('on')
  await button('Test order alerts').tap()
  await alerts.getByText(/15 seconds/).waitFor()
  await layout('test')
  assert.ok(await button('Test order alerts').isDisabled())
  assert.equal(calls.at(-1), 'testOrder')
  await page.reload()
  await button('Turn off order alerts').waitFor()
  assert.deepEqual(calls.slice(-2), ['orderConfig', 'orderStatus'])
  await button('Turn off order alerts').tap()
  await button('Order sound').waitFor()
  assert.equal(calls.at(-1), 'unsubscribeOrders')
  assert.equal(subscribed, false)
  for (const status of [503, 409]) {
    failure = status
    await button('Enable order alerts').tap()
    await button('Retry order alerts').waitFor()
    if (status === 409) await alerts.getByText(/guest alerts/).waitFor()
    failure = undefined
    await button('Retry order alerts').tap()
    await alerts.getByText(/phone locked/).waitFor()
    assert.equal(subscribed, false, 'Retry checks status without subscribing')
  }
  assert.equal(await page.evaluate(() => sessionStorage.prompts), '1')
  const count = calls.length
  await page.evaluate(() => {
    sessionStorage.permission = 'denied'
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await alerts.getByText(/Allow MaJaNiLife/).waitFor()
  await layout('blocked')
  await page.evaluate(() => {
    Notification.requestPermission = undefined
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await alerts.getByText(/only supports in-app/).waitFor()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await alerts.getByText(/Add to Home Screen/).waitFor()
  await layout('install')
  assert.equal(await alerts.getByRole('button').count(), 0)
  assert.equal(calls.length, count)
  assert.deepEqual(errors, [])
  console.log('Staff lock screen opt-in, test, restore, opt-out, retry, blocked permission and iPhone setup passed')
} finally {
  await browser?.close()
  await server?.close()
  rmSync(folder, { recursive: true, force: true })
}
