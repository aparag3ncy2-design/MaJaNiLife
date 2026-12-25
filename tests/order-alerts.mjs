// Run after npm run build. Use ENGINE=safari for WebKit and SHOTS for screenshots.
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { fillLogin, loginData } from './guest-login.mjs'

const folder = mkdtempSync(join(tmpdir(), 'rr-chime-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'orders.db')
const server = await preview({ preview: { host: '127.0.0.1', port: 4509 }, logLevel: 'error' })
const base = server.resolvedUrls.local[0]
const engine = process.env.ENGINE === 'safari' ? webkit : chromium
let browser
try {
  browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase()] })
  const guest = await browser.newContext()
  const headers = { Origin: new URL(base).origin }
  const post = async data => {
    const response = await guest.request.post(base + 'api/service', { data, headers })
    const result = await response.json()
    assert.ok(response.ok(), JSON.stringify(result.error))
    return result
  }
  const account = await post(loginData('204'))
  headers['X-Service-Actor'] = account.guest.id
  const products = account.products.filter(p => p.available && p.photo !== 'none')
  const ids = new Map()
  const order = async (key, batch) => {
    const items = batch.map(({ id, name }, i) => ({ id, name, quantity: i ? 1 : 2, price: 0 }))
    const receipt = await post({ action: 'order', room: '204', destination: 'room', key, items, note: '' })
    ids.set(key, receipt.orderId)
    return 'Order #' + receipt.orderId.slice(0, 6).toUpperCase()
  }

  const backlog = await order('before-desk-signin', products.slice(0, 3))
  const staff = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Kolkata',
  })
  const page = await staff.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(15000)
  // Observe the browser's real Web Audio graph without replacing playback.
  await page.addInitScript(() => {
    window.tones = []
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (...args) {
      const result = start.apply(this, args)
      window.tones.push({ context: this.context, frequency: this.frequency.value, when: args[0] })
      return result
    }
  })
  const tones = () => page.evaluate(() => window.tones.length)
  const button = name => page.getByRole('button', { name, exact: true })
  const card = name => page.getByRole('article', { name, exact: true })
  const sound = button('Order sound')
  const refresh = async () => {
    const done = page.waitForResponse(r => r.url() === base + 'api/service' && r.request().method() === 'GET')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await done
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  async function fit(label) {
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page.locator('.rs, .desk, .desk-scroll, .desk-order, .desk-summary, .desk-detail, .desk-detail[data-compact=false] li, .desk button')
      .evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth + 2).map(n => n.className))
    assert.deepEqual(overflow, [], label)
    if (process.env.SHOTS) await page.screenshot({
      path: join(process.env.SHOTS, engine.name() + '-order-' + label + '.png'), animations: 'disabled',
    })
  }
  await page.goto(base + '#admin')
  await fillLogin(page, 'ROYAL-DESK')
  await button('Sign in').tap()
  const first = card(backlog)
  await first.waitFor()
  await page.getByRole('button', { name: 'Order sound', pressed: true }).waitFor()
  for (const expanded of [true, false]) {
    const summary = first.locator('.desk-summary')
    if (!expanded) await summary.tap()
    assert.equal(await summary.getAttribute('aria-expanded'), String(expanded))
    const photos = first.locator('img:visible')
    await photos.first().waitFor()
    const distinct = await photos.evaluateAll(async images => {
      await Promise.all(images.map(image => image.decode()))
      return new Set(images.map(image => image.currentSrc)).size
    })
    assert.equal(distinct, 3)
    await fit(expanded ? 'expanded' : 'collapsed')
  }
  assert.equal(await tones(), 0, 'existing orders stay silent')
  // Wait for the actual background poll for the first incoming order.
  const incoming = await order('after-desk-signin', products.slice(3, 10))
  await card(incoming).waitFor()
  const arrival = page.getByRole('status').filter({ hasText: /New order.*204/i })
  await arrival.waitFor()
  await page.waitForFunction(() => window.tones.length === 2 && window.tones.every(t => t.context.state === 'running'))
  assert.ok(await page.evaluate(() => {
    const [first, second] = window.tones
    return second.frequency > first.frequency && second.when > first.when
  }), 'the two notes rise in pitch and play in sequence')
  await fit('new')
  await refresh()
  await arrival.getByRole('button').tap()
  await card(incoming).locator('.desk-summary[aria-expanded=true]').waitFor()
  assert.equal(await card(incoming).locator('img:visible').count(), 7)
  for (const [width, height] of [[320, 568], [375, 667], [430, 932], [667, 375], [834, 1112], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    await card(incoming).evaluate(node => node.scrollIntoView({block: 'start', behavior: 'instant'}))
    await fit(width)
  }
  await card(incoming).getByRole('button', { name: 'Start packing' }).tap()
  await card(incoming).getByText('Packing', { exact: true }).waitFor()
  assert.equal(await tones(), 2, 'refreshes and status updates stay silent')
  await sound.tap()
  assert.equal(await sound.getAttribute('aria-pressed'), 'false')
  const quiet = await order('incoming-while-muted', products.slice(10, 11))
  await refresh()
  await card(quiet).waitFor()
  await arrival.waitFor()
  assert.equal(await tones(), 2, 'muting stops sound')
  await page.reload()
  await card(quiet).waitFor()
  await refresh()
  assert.equal(await tones(), 0, 'reload does not replay old orders')
  await sound.tap()
  await page.waitForFunction(() => window.tones.length === 2)
  assert.equal(await sound.getAttribute('aria-pressed'), 'true')
  // An order push can launch the app or focus a desk showing another tool.
  // Exercise the actual routing and receipt selection using the worker's messages.
  const orderId = ids.get('after-desk-signin')
  await button('Products').tap()
  await page.evaluate(orderId => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', {
    data: { type: 'open-orders', orderId },
  })), orderId)
  await card(incoming).locator('.desk-summary[aria-expanded=true]').waitFor()
  assert.equal(new URL(page.url()).hash, '#admin')
  const cold = await staff.newPage()
  await cold.goto(base + '#admin?order=' + ids.get('incoming-while-muted'))
  await cold.getByRole('article', { name: quiet, exact: true }).locator('.desk-summary[aria-expanded=true]').waitFor()
  assert.equal(new URL(cold.url()).hash, '#admin')
  await cold.close()
  assert.deepEqual(errors, [])
  console.log(engine.name(), 'mobile order photos, new order chime, mute, reload, notification tap and cold start passed')
} finally {
  await browser?.close()
  await server.close()
  rmSync(folder, { recursive: true, force: true })
}
