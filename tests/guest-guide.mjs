import { loginData } from './guest-login.mjs'
// Production bundle and disposable data. Requests stay on localhost.
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'mj-guest-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'test.db')
const server = await preview({ preview: { host: '127.0.0.1', port: 4475 }, logLevel: 'error' })
const url = server.resolvedUrls.local[0]
const wk = process.env.ENGINE === 'safari'
const engine = await (wk ? webkit : chromium).launch({
  executablePath: wk ? process.env.WEBKIT : process.env.CHROMIUM,
  args: wk ? [] : ['--enable-unsafe-swiftshader'],
})
const errors = []
const page = await engine.newPage({
  viewport: { width: wk ? 320 : 390, height: wk ? 620 : 844 },
  isMobile: true,
  hasTouch: true,
  timezoneId: 'America/Los_Angeles',
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(12000)
page.on('pageerror', (e) => errors.push(e.message))
const tap = (name, root = page) =>
  root
    .getByRole('button', { name, exact: typeof name === 'string' })
    .first()
    .tap()
const dock = page.locator('.wedding-dock')
const homeMap = page.getByRole('button', { name: 'Open resort map', exact: true })
async function checkHome(theme) {
  await homeMap.waitFor()
  const home = page.locator('.guide-home')
  assert.equal(
    await home.locator('.agenda-card,.event,.upcoming,.updates,.rsvp,.rsvp-button').count(),
    0,
  )
  assert.doesNotMatch(
    await home.innerText(),
    /Haldi|Aaina-e-Ishq|Sangeet|Happening now|Up next|RSVP|Mahima & Jay/i,
  )
  assert.equal(await home.locator('img[src="/wedding/mj.svg"]').count(), 0)
  const preview = home.locator(`button.home-map img[src="/guide/map-${theme}.webp"]`)
  await preview.waitFor()
  await preview.evaluate((img) => img.decode())
}
async function tab(name) {
  await tap(name, dock)
  await dock.locator('button[aria-current=page]').filter({ hasText: name }).waitFor()
}
const label = (name) => page.getByLabel(name, { exact: true })
async function shot(name) {
  await page.evaluate(() => document.fonts.ready)
  const issues = await page
    .locator(
      '.guide-page,.guide-card,.rs,.rs-login,.rs-login form,.wedding-dock button,.help-form,' +
        '.shop-list,.shop-rail,.home-map,.rs-checkout,.shop-recipient,' +
        '.home-masthead button span,.shop-room span:first-child',
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 2)
        .map((n) => n.className || n.textContent),
    )
  assert.deepEqual(issues, [], name)
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), animations: 'disabled' })
}
async function checkWidths(name) {
  const portrait = page.viewportSize()
  await shot(name)
  for (const [width, height] of [
    [320, 568],
    [667, 375],
    [768, 1024],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(name + '-' + width)
    const dockBox = await dock.boundingBox()
    assert.ok(dockBox.x >= 0 && dockBox.x + dockBox.width <= width)
    assert.ok(dockBox.y + dockBox.height <= height)
  }
  await page.setViewportSize(portrait)
}
async function refresh() {
  const result = page.waitForResponse(
    (r) => r.url().endsWith('/api/service') && r.request().method() === 'GET',
  )
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await result
}
async function write(fn) {
  const result = page.waitForResponse(
    (r) => r.url().endsWith('/api/service') && r.request().method() === 'POST',
  )
  await fn()
  const res = await result
  const data = await res.json()
  assert.ok(res.ok(), data.error)
  return data
}
const other = async (code, staff = true) => {
  const context = await engine.newContext()
  let actor = ''
  const send = async (data) => {
    const res = await context.request.fetch(url + 'api/service', {
      method: data ? 'POST' : 'GET',
      headers: { Origin: url.slice(0, -1), 'X-Service-Actor': actor },
      data,
    })
    const body = await res.json()
    assert.ok(res.ok(), body.error)
    actor = body.guest?.id ?? body.role
    return body
  }
  await send(staff ? { action: 'login', code, staff } : loginData(code))
  return send
}
let usesInter = false
async function bodyFont(selector) {
  const families = await page
    .locator(selector)
    .evaluateAll((nodes) =>
      nodes.map((node) => getComputedStyle(node).fontFamily.replace(/['"]/g, '')),
    )
  // Chromium on macOS normalizes BlinkMacSystemFont to system-ui.
  assert.equal(new Set(families).size, 1, selector)
  assert.match(
    families[0],
    /^SF UI Display, SF Pro Display, .*Inter, system-ui, sans-serif$/,
    selector,
  )
  const casing = await page
    .locator(selector)
    .first()
    .evaluate((node) => getComputedStyle(node).textTransform)
  assert.equal(casing, 'none', selector + ' should keep sentence case')
  if (usesInter) await checkDownloadedFace(selector, 'Inter', /inter/i)
}
async function titleFont(selector) {
  const [family, casing] = await page
    .locator(selector)
    .first()
    .evaluate((node) => {
      const style = getComputedStyle(node)
      return [style.fontFamily, style.textTransform]
    })
  assert.match(family, /^["']?Wedding Titles/, selector)
  assert.equal(casing, 'uppercase', selector + ' should use Blair capitals')
  await checkDownloadedFace(selector, 'Wedding Titles', /blair/i)
}
async function checkDownloadedFace(selector, family, expected) {
  const loaded = await page.evaluate(async (family) => {
    const faces = await document.fonts.load('500 16px "' + family + '"', 'Reception')
    return faces.some((face) => face.status === 'loaded')
  }, family)
  assert.ok(loaded, selector + ' needs the downloadable ' + family + ' face')
  // Form control glyphs live in the user-agent shadow tree.
  if (
    wk ||
    (await page
      .locator(selector)
      .first()
      .evaluate((el) => el.matches('input,select')))
  )
    return
  const client = await page.context().newCDPSession(page)
  await client.send('DOM.enable')
  await client.send('CSS.enable')
  const { root } = await client.send('DOM.getDocument')
  const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector })
  const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
  console.log(
    selector,
    fonts.map((f) => f.familyName),
  )
  assert.ok(
    fonts.some((f) => f.isCustomFont && f.glyphCount > 0 && expected.test(f.familyName)),
    selector,
  )
  await client.detach()
}

try {
  await page.clock.setFixedTime(new Date('2026-12-27T10:30:00Z'))
  const preloads = []
  const track = (request) => preloads.push(request.url())
  page.on('request', track)
  await page.goto(url)
  await checkHome('day')
  assert.equal(await dock.locator('[aria-current=page]').innerText(), 'Home')
  assert.equal(new Set(preloads.filter((src) => src.includes('/guide/map-'))).size, 1)
  await page.evaluate(() => document.fonts.ready)
  usesInter = preloads.some((src) => /\/assets\/inter-latin-[\w-]+\.woff2$/.test(src))
  assert.equal(
    usesInter,
    process.platform !== 'darwin',
    'Load Inter only without native Apple fonts',
  )
  assert.deepEqual(await dock.locator('button').allTextContents(), [
    'Home',
    'Events',
    'Explore',
    'MJ Mart',
    'My Stay',
  ])
  await shot('home')
  await titleFont('.invitation h1')
  const fontRequests = preloads.filter((path) =>
    /\/assets\/blair-medium-[\w-]+\.(woff2|ttf)$/.test(path),
  )
  // WebKit can revalidate the same preload under Vite preview's no-cache header.
  assert.equal(new Set(fontRequests).size, 1, 'Load the site font even on a clean deployment')
  await bodyFont('.wedding-dock button')
  await bodyFont('.invitation p')
  page.off('request', track)
  assert.deepEqual(
    preloads.filter((src) =>
      /world\.worker|three[.-]core|webgpu-|webgl-|engine-|wedding\/mj\.svg|map-night\.webp/.test(
        src,
      ),
    ),
    [],
    'Home should load only a light, time-appropriate preview before Explore starts',
  )
  assert.equal(await page.locator('.world').count(), 0)
  await homeMap.tap()
  await page.waitForURL('**/#map')
  await page.locator('.model.loaded').waitFor({ timeout: 30000 })
  assert.equal(await dock.locator('[aria-current=page]').innerText(), 'Explore')
  await tab('Home')
  await checkHome('day')
  assert.equal(await page.getByRole('button', { name: 'Sign in', exact: true }).count(), 1)
  await tap('Sign in')
  await page.waitForURL('**/#stay')
  const mobile = label('Mobile number')
  const password = label('Password')
  await mobile.waitFor()
  assert.equal(await label('Room number').count(), 0)
  assert.equal(await mobile.getAttribute('autocomplete'), 'username')
  assert.equal(await password.getAttribute('autocomplete'), 'current-password')
  assert.equal(await password.getAttribute('maxlength'), '256')
  await password.fill('x')
  await mobile.fill('90000')
  await tap('Sign in')
  await page.locator('#rs-mobile-help').waitFor()
  await mobile.fill('090000 00204')
  await password.fill('   ')
  await tap('Sign in')
  await page.locator('input[name=password][aria-invalid=true]').waitFor()
  // Some password managers populate both fields without dispatching input.
  await page.locator('.rs-login form').evaluate((form, value) => {
    form.elements.mobile.value = '0091\u202f90000.00204'
    form.elements.password.value = value
  }, loginData('204').password)
  assert.equal(await password.getAttribute('type'), 'password')
  await tap('Show password')
  assert.equal(await password.getAttribute('type'), 'text')
  assert.equal(await password.inputValue(), loginData('204').password)
  assert.equal(await mobile.inputValue(), '0091\u202f90000.00204')
  await tap('Hide password')
  assert.equal(await password.getAttribute('type'), 'password')
  assert.equal(await page.locator('.rs-login img').count(), 0)
  assert.equal(await page.locator('.rs-login input').count(), 2)
  assert.doesNotMatch(await page.locator('.rs-login').innerText(), /private code|one-time|sign up/i)
  await checkWidths('guest-login')
  await bodyFont('.rs-login input')
  const room = await write(() => tap('Sign in'))
  assert.equal(room.roomOnly, true)
  assert.equal(room.guest.room, '204')
  assert.equal(room.guest.name, 'Anaya Mehta')
  await page.locator('.stay-room').waitFor()
  await page.reload()
  await page.locator('.stay-room').waitFor()
  await checkWidths('stay-room')
  const staySection = (text) => page.locator('.stay-list summary').filter({ hasText: text })
  const more = staySection('Room requests')
  const towels = page.getByRole('button', { name: 'Extra towels' })
  assert.equal(await towels.isVisible(), false)
  await more.tap()
  await tap('Extra towels')
  assert.equal(await page.locator('.help-form select').inputValue(), 'towels')
  await tap('Back to my stay')
  await towels.waitFor()
  await more.tap()
  await staySection('My transfers').tap()
  await page.locator('.stay-list .private-details').waitFor()
  await staySection('My transfers').tap()
  await tab('Home')
  await checkHome('day')
  await page.locator('.home-masthead').getByRole('button', { name: room.guest.name, exact: true }).waitFor()
  await checkWidths('room-home')
  await tab('MJ Mart')
  await page.locator('.shop-room').filter({ hasText: 'Room 204' }).waitFor()
  await checkWidths('room-mart')
  await tab('My Stay')
  assert.equal(await page.getByText('Guest directory').count(), 0)
  await staySection('My transfers').tap()
  const pending = await write(() => tap('Request access'))
  assert.equal(pending.guest.id, room.guest.id)
  assert.deepEqual(pending.directory, [])
  assert.equal(await page.locator('.guest-rows').count(), 0)
  const desk = await other('ROYAL-DESK')
  await desk({ action: 'approveDevice', id: room.deviceId })
  await refresh()
  await page.locator('.private-details').waitFor({state: 'detached'})
  const otherGuest = await other('307', false)
  const second = await otherGuest({ action: 'requestAccess' })
  await desk({ action: 'approveDevice', id: second.deviceId })
  assert.equal((await otherGuest()).guest.name, 'Kabir Rao')
  assert.deepEqual((await otherGuest()).directory, [])
  assert.equal(await page.getByText('Kabir Rao').count(), 0)
  await checkWidths('stay-private')
  assert.equal(await dock.locator('[aria-current=page]').innerText(), 'My Stay')
  await page.locator('.stay-room').waitFor()
  await tab('Explore')
  await tap('Room Number')
  await page.locator('.room-pin').waitFor()
  assert.match(await page.locator('.detail').innerText(), /Room 204/i)
  assert.doesNotMatch(await page.locator('.map-layer').innerText(), /307/)
  await tap('Venues')
  await tap('Infinity Pool')
  await tap('Buggy')
  await tap('Pick me up here')
  assert.equal(await page.locator('.help-form select').nth(1).inputValue(), 'Infinity Pool')
  await tap('Take me here')
  assert.equal(await page.locator('.help-form select').nth(1).inputValue(), '')
  assert.equal(await page.locator('.help-form select').nth(2).inputValue(), 'Infinity Pool')
  await tab('Home')
  await tap('Get help')
  const sendButton = page.getByRole('button', { name: 'Send request' })
  for (const type of ['special', 'room', 'lost']) {
    await page.locator('.help-form select').first().selectOption(type)
    await page.locator('.help-form textarea').fill('   ')
    assert.ok(await sendButton.isDisabled())
  }
  await tab('Home')
  await tap('Request a buggy')
  const selects = page.locator('.help-form select')
  await selects.nth(1).selectOption({ index: 1 })
  await selects.nth(2).selectOption({ index: 1 })
  await shot('buggy')
  await bodyFont('.help-form select')
  // Lose just the HTTP response, after transport has received the request.
  const drop = async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const received = await route.fetch()
    assert.ok(received.ok())
    await route.abort()
  }
  await page.route('**/api/service', drop)
  await tap('Send request')
  await page.locator('.guest-error').filter({ hasText: 'Confirmation unavailable' }).waitFor()
  await page.unroute('**/api/service', drop)
  const confirmed = await write(() => tap('Send request'))
  assert.equal(confirmed.requests.length, 1, 'Retry should return the existing ride')
  const ride = confirmed.requests[0]
  const transport = await other('ROYAL-TRANSPORT')
  await transport({
    action: 'updateRequest',
    id: ride.id,
    status: 'Confirmed',
    transport: {
      phone: '+12025550100',
      driver: 'Demo Driver',
      vehicle: 'Cart 4',
      time: '10:30 AM',
    },
  })
  await refresh()
  await page.getByText('Vehicle · Cart 4').waitFor()
  assert.equal((await otherGuest()).requests.length, 0)
  await tab('My Stay')
  await shot('stay')
  await tap('Housekeeping')
  await write(() => tap('Send request'))
  await tap('Back to my stay')
  await staySection('Requests & orders').tap()
  await page.locator('.stay-list .request-card').filter({ hasText: 'Housekeeping' }).first().waitFor()
  await shot('stay-activity')
  await tab('MJ Mart')
  await page.locator('.rs-shop').waitFor()
  await checkWidths('mart')
  await bodyFont('.shop-head h2')
  await bodyFont('.rs-product-info h4 button')
  assert.equal(await page.locator('.shop-free,.rs-product-info small').count(), 0)
  await bodyFont('.rs-product-info p')
  await bodyFont('.shop-sticker')
  const badStickers = await page.locator('.shop-sticker').evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const style = getComputedStyle(node)
        return (
          style.transform !== 'none' ||
          style.rotate !== 'none' ||
          style.whiteSpace.includes('nowrap') ||
          node.scrollWidth > node.clientWidth + 1
        )
      })
      .map((node) => node.textContent),
  )
  assert.deepEqual(badStickers, [], 'Product messages should stay level and wrap inside the card')
  const tops = await page
    .locator('.shop-sticker')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))
  for (let i = 1; i < tops.length; i += 2) {
    assert.ok(Math.abs(tops[i] - tops[i - 1]) < 1, 'Sticker misaligned at item ' + i)
  }
  await page
    .locator('[data-photo="bhujia"]')
    .evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await shot('messages')
  const cartBar = page.locator('.shop-cart-bar button')
  assert.equal(await cartBar.count(), 0)
  await tap('Add Crocin')
  assert.equal(await cartBar.getAttribute('aria-label'), 'View cart, 1 item')
  await tap('Add Powerbank')
  assert.equal(await cartBar.getAttribute('aria-label'), 'View cart, 2 items')
  await tap('View cart, 2 items')
  await shot('cart')
  await bodyFont('.shop-cart h3')
  const recipient = await page.locator('.shop-recipient').innerText()
  assert.match(recipient, /Anaya Mehta/)
  assert.match(recipient, /Room 204/)
  assert.equal(await page.getByLabel('Deliver to').count(), 0)
  const order = (await write(() => tap('Place order'))).orders[0]
  assert.equal(order.name, 'Anaya Mehta')
  assert.equal(order.room, '204')
  assert.equal(order.destination, 'Room 204')
  assert.equal(order.total, 0)
  assert.deepEqual(
    order.items.map((line) => line.name),
    ['Crocin', 'Powerbank'],
  )
  const mart = await other('ROYAL-MART')
  for (const [status, name] of [
    ['Preparing', 'Packing'],
    ['On the way', 'Out for delivery'],
    ['Delivered', 'Delivered'],
  ]) {
    await mart({ action: 'status', id: order.id, status })
    await refresh()
    await page.getByText(name, { exact: true }).waitFor()
  }
  await tab('Home')
  const planner = await other('ROYAL-PLANNER')
  await planner({ action: 'saveEvent', event: { id: 'sangeet', timeLabel: '7:00 PM' } })
  await page.clock.setFixedTime(new Date('2027-02-15T05:00:00Z'))
  await refresh()
  await checkHome('day')
  await page.clock.setFixedTime(new Date('2027-02-15T05:30:00Z'))
  await refresh()
  await checkHome('day')
  await shot('home-during-haldi')
  await page.locator('.dock-alert').waitFor()
  await tap('New guest update')
  await page.locator('.dock-alert').waitFor({ state: 'detached' })
  await page.getByText('7:00 PM', { exact: true }).first().waitFor()
  await titleFont('.programme-title h3')
  await titleFont('.event[data-event="haldi"] .event-word')
  await bodyFont('.event-time')
  await tap('Event details for Aaina-e-Ishq')
  await titleFont('.photo-sheet h2')
  await tap('Remind me', page.locator('.event-details'))
  await tap('Close', page.locator('dialog:modal'))
  await planner({
    action: 'saveEvent',
    event: {
      id: 'sangeet',
      timeLabel: '7:30 PM',
      menu: 'Mocktails',
      wardrobeUrl: 'https://example.org/guide',
    },
    message: 'Sangeet is 30 minutes later.',
  })
  await refresh()
  await page.getByText('7:30 PM', { exact: true }).first().waitFor()
  await page.reload()
  await tap('Event details for Aaina-e-Ishq')
  await page.getByRole('button', { name: 'Reminder on' }).waitFor()
  await page.getByText('Mocktails').waitFor()
  assert.equal(
    await page.locator('.event-details a').getAttribute('href'),
    'https://example.org/guide',
  )
  await shot('details')
  await bodyFont('.agenda-intro p')
  await bodyFont('.event-details p')
  await tap('Close', page.locator('dialog:modal'))
  await tap('Dress code for Aaina-e-Ishq')
  await page.locator('.look-update').filter({ hasText: '7:30 PM' }).waitFor()
  await tap('Back to itinerary')
  await page.locator('.lookbook').waitFor({ state: 'hidden' })
  await page.locator('.updates summary').filter({ hasText: '30 minutes later' }).waitFor()
  await tab('Home')
  await checkHome('day')
  await tab('Explore')
  await page.locator('.pin-label').first().waitFor({ state: 'attached' })
  await page.locator('.model.loaded').waitFor({ timeout: 30000 })
  if (wk) assert.equal(await page.locator('.world').getAttribute('data-thread'), 'main')
  await titleFont('.pin[aria-label="Reception"] .pin-label')
  await shot('map')
  await tab('Home')
  await page.clock.setFixedTime(new Date('2027-02-15T13:20:00Z'))
  await refresh()
  await checkHome('night')
  await shot('home-night')
  assert.equal(await page.locator('.toast').filter({ hasText: 'Starts in' }).count(), 0)
  await page.clock.setFixedTime(new Date('2027-02-15T13:50:00Z'))
  await refresh()
  await page.locator('.toast').filter({ hasText: 'Starts in 10 min' }).waitFor()
  await tab('My Stay')
  await write(() => tap('Sign out'))
  await page.goto(url + '#directory')
  await label('Mobile number').waitFor()
  assert.equal(await page.locator('.rs-login input').count(), 2)
  assert.equal(await page.locator('.guest-rows').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Guest journey passed on ' + engine.browserType().name())
} finally {
  await engine.close()
  await server.close()
  rmSync(folder, { recursive: true, force: true })
}
