import { fillLogin } from './guest-login.mjs'
// Exercise the built app against a disposable localhost API. Browser prompts
// and the external push service are simulated. Guest sessions and saves are real.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit, devices } from 'playwright'
import { preview } from 'vite'
import { generateVAPIDKeys } from 'web-push'

const dir = mkdtempSync(join(tmpdir(), 'mj-setup-'))
process.env.ROOM_SERVICE_TEST_DB = join(dir, 'test.db')
const server = await preview({ preview: { host: '127.0.0.1', port: 4483 }, logLevel: 'error' })
const url = server.resolvedUrls.local[0]
const safari = process.env.ENGINE === 'safari'
const browser = await (safari ? webkit : chromium).launch({
  executablePath: safari ? process.env.WEBKIT : process.env.CHROMIUM,
})
const errors = []
async function open(hash = '', overrides = {}) {
  const page = await browser.newPage({
    ...devices[safari ? 'iPhone 13' : 'Pixel 7'],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (request.url() === url + 'api/push' && request.method() === 'POST' &&
      request.postDataJSON()?.action === 'testSound') errors.push('Guest requested a sound test')
  })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ options, keys }) => {
    window.attempts = []
    window.checks = []
    let geo = options.initialGeo ?? 'prompt'
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: geo }) } })
    const coords = { latitude: 24.4941136, longitude: 73.654232, accuracy: 5 }
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition(success, fail) {
        attempts.push('location')
        geo = options.geo ?? 'granted'
        if (geo === 'denied') fail({ code: 1 })
        else if (options.pauseLocation) window.finishLocation = () => success({ coords, timestamp: Date.now() })
        else success({ coords, timestamp: Date.now() })
      },
      watchPosition(success) {
        attempts.push('watch')
        setTimeout(() => success({ coords, timestamp: Date.now() }), 100)
        return 100
      },
      clearWatch() { attempts.push('stop') },
    } })
    if (options.safari) return
    if (options.installed) {
      Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' })
      Object.defineProperty(navigator, 'standalone', { value: true })
    } else Object.defineProperty(navigator, 'platform', { value: 'Linux armv8l' })
    let permission = options.initial ?? 'default'
    Object.defineProperty(Notification, 'permission', { get: () => permission })
    Notification.requestPermission = async () => {
      attempts.push(navigator.userActivation.isActive ? 'notify' : 'no gesture')
      permission = options.permission ?? 'granted'
      return permission
    }
    ServiceWorkerRegistration.prototype.showNotification = async (title, settings) => {
      window.checks.push([title, settings.tag, settings.silent, settings.renotify])
    }
    PushManager.prototype.getSubscription = async () => null
    PushManager.prototype.subscribe = async () => {
      attempts.push('subscribe')
      return {
        endpoint: 'https://fcm.googleapis.com/fcm/send/' + crypto.randomUUID(),
        toJSON() { return { endpoint: this.endpoint, keys } },
      }
    }
  }, {
    options: { safari, ...overrides },
    keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
  })
  await page.goto(url + hash)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const tap = async (name) => button(name).tap()
  const actions = () => page.evaluate(() => window.attempts)
  const checks = () => page.evaluate(() => window.checks)
  const card = page.getByRole('region', { name: 'Quick setup' })
  const login = async (code = '204') => {
    await fillLogin(page, code)
    await tap('Sign in')
  }
  return { page, button, tap, actions, checks, card, login }
}

try {
  const first = await open()
  await first.card.waitFor()
  assert.doesNotMatch(await first.card.innerText(), /\btest\b|sound check/i)
  assert.deepEqual(await first.actions(), [])
  if (safari) {
    await first.card.getByText(/Add to Home Screen/).waitFor()
    assert.equal(await first.button('Allow both').count(), 0)
  }
  for (const [width, height] of [[390, 844], [320, 568], [844, 390], [1280, 850]]) {
    await first.page.setViewportSize({ width, height })
    await first.page.evaluate(() => document.fonts.ready)
    assert.ok(await first.card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    const box = await first.card.boundingBox()
    const map = await first.button('Open resort map').boundingBox()
    assert.ok(box.y + box.height <= map.y + 1, 'Map overlaps setup at ' + width + 'px')
    if (process.env.SHOTS) await first.page.screenshot({
      path: join(process.env.SHOTS, 'setup-' + (safari ? 'ios-' : '') + width + '.png'),
    })
  }
  await first.tap('Not now')
  assert.deepEqual(await first.checks(), [])
  await first.page.reload()
  await first.button('Open resort map').waitFor()
  assert.equal(await first.card.count(), 0)
  assert.deepEqual(await first.actions(), [])
  await first.page.close()

  const map = await open()
  if (!safari) await map.page.getByRole('checkbox', { name: 'Notifications' }).uncheck()
  await map.tap('Allow location')
  await map.card.waitFor({ state: 'detached' })
  assert.deepEqual(await map.actions(), ['location'])
  await map.tap('Open resort map')
  await map.button('Recenter on my location').waitFor()
  assert.deepEqual(await map.actions(), ['location', 'watch'])
  assert.deepEqual(await map.checks(), [])
  await map.tap('Home')
  await map.page.waitForFunction(() => window.attempts.includes('stop'))
  await map.page.close()

  if (!safari) {
    const both = await open('', { pauseLocation: true })
    await both.card.getByText(/Sign in to receive wedding updates/).waitFor()
    await both.tap('Allow both')
    await both.page.waitForFunction(() => window.finishLocation !== undefined)
    assert.deepEqual(await both.checks(), [], 'Permission alone must not trigger a notification')
    await both.page.evaluate(() => window.finishLocation())
    await both.page.getByLabel('Mobile number').waitFor()
    assert.deepEqual(await both.actions(), ['notify', 'location'])
    const saved = both.page.waitForResponse((r) => r.url() === url + 'api/push' &&
      r.request().postDataJSON()?.action === 'subscribe')
    await both.login()
    assert.equal((await (await saved).json()).subscribed, true)
    await both.page.getByText('Wedding notifications are on.').waitFor()
    assert.deepEqual(await both.checks(), [], 'Room sign-in and push subscription must stay silent')
    assert.deepEqual(await both.actions(), ['notify', 'location', 'subscribe'])
    await both.tap('Sign out')
    await both.login()
    await both.page.locator('.stay-room').waitFor()
    assert.equal(await both.card.count(), 0)
    assert.deepEqual(await both.actions(), ['notify', 'location', 'subscribe'])
    assert.deepEqual(await both.checks(), [])
    await both.page.close()

    const denied = await open('', { permission: 'denied' })
    await denied.tap('Allow both')
    await denied.card.waitFor({ state: 'detached' })
    assert.deepEqual(await denied.actions(), ['notify', 'location'])
    assert.deepEqual(await denied.checks(), [])
    await denied.page.close()

    const blocked = await open('', { initial: 'denied' })
    await blocked.card.getByText('Notifications are off').waitFor()
    await blocked.tap('Allow location')
    await blocked.card.waitFor({ state: 'detached' })
    assert.deepEqual(await blocked.actions(), ['location'])
    assert.deepEqual(await blocked.checks(), [])
    await blocked.page.close()

    const neither = await open('', { initial: 'denied', initialGeo: 'denied' })
    await neither.card.getByText('Location is off').waitFor()
    await neither.tap('Continue')
    assert.deepEqual(await neither.actions(), [])
    assert.deepEqual(await neither.checks(), [])
    await neither.page.close()

    const guest = await open('#stay', { geo: 'denied', installed: true })
    await guest.login()
    const permissions = guest.page.locator('summary').filter({ hasText: 'App permissions' })
    await permissions.waitFor()
    assert.equal(await guest.card.isVisible(), false)
    await permissions.tap()
    await guest.card.getByText(/Get wedding updates on this phone/).waitFor()
    assert.doesNotMatch(await guest.card.innerText(), /\btest\b|sound check/i)
    await guest.tap('Allow both')
    await guest.page.getByText('Wedding notifications are on.').waitFor()
    assert.deepEqual(await guest.actions(), ['notify', 'location', 'subscribe'])
    assert.deepEqual(await guest.checks(), [], 'Opting in after sign-in must also stay silent')
    await guest.page.close()

    const reminders = await open('#events')
    await reminders.page.clock.setFixedTime(new Date('2027-02-15T03:00:00Z'))
    await reminders.tap('Event details for Fiesta de Haldi')
    await reminders.tap('Remind me')
    await reminders.button('Reminder on').waitFor()
    assert.deepEqual(await reminders.checks(), [], 'Setting a future reminder must stay silent')
    await reminders.tap('Reminder on')
    await reminders.tap('Remind me')
    await reminders.button('Reminder on').waitFor()
    assert.deepEqual(await reminders.checks(), [])
    assert.deepEqual(await reminders.actions(), ['notify'], 'Personal reminders do not enroll a guest')
    // Resume nine minutes before Haldi to verify the guest's actual reminder still works.
    await reminders.page.clock.setFixedTime(new Date('2027-02-15T04:51:00Z'))
    await reminders.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await reminders.page.waitForFunction(() => window.checks.length > 0)
    assert.deepEqual(await reminders.checks(), [['Haldi · 9m', 'haldi', false, true]])
    await reminders.page.close()

    const staff = await open()
    await staff.page.getByRole('checkbox', { name: 'Location' }).uncheck()
    await staff.tap('Allow notifications')
    await staff.login('ROYAL-DESK')
    await staff.page.locator('.desk-scroll').waitFor()
    assert.deepEqual(await staff.actions(), ['notify'])
    assert.deepEqual(await staff.checks(), [], 'Staff sign-in must not trigger a test automatically')
    await staff.page.close()
  }
  assert.deepEqual(errors, [])
  console.log('Guest setup passed in ' + (safari ? 'WebKit' : 'Chromium'))
} finally {
  await browser.close()
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}
