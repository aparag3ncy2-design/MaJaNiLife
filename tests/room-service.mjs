import { fillLogin, loginData } from './guest-login.mjs'
// Run after npm run build. Vite serves the production assets alongside the
// loopback handler, using an isolated, disposable SQLite file per test run.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { preview } from 'vite'
import { chromium, webkit } from 'playwright'

const dir = mkdtempSync(join(tmpdir(), 'rr-orders-'))
process.env.ROOM_SERVICE_TEST_DB = join(dir, 'test.db')
const server = await preview({ preview: { host: '127.0.0.1', port: 4491 }, logLevel: 'error' })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--enable-unsafe-swiftshader'],
})
const safari = await webkit.launch({ executablePath: process.env.WEBKIT })
const errors = []
const shot = async (page, name) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), animations: 'disabled' })
}
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const tap = (page, name) => button(page, name).tap()
const field = (page, name) => page.getByLabel(name, { exact: true })
const visible = (page, text) => page.getByText(text, { exact: true }).first().waitFor()
const refresh = async (page) => {
  const done = page.waitForResponse(
    (r) => r.request().method() === 'GET' && r.url().endsWith('/api/service'),
  )
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  return (await done).status()
}
async function screen(engine, width, height, hash = '#mart') {
  const page = await engine.newPage({
    viewport: { width, height },
    timezoneId: 'Asia/Kolkata',
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(base + hash)
  return page
}
async function fits(page) {
  const overflow = await page
    .locator(
      '.rs,.rs-scroll,.rs-login,.rs-shop,.shop-rail,.rs-head,.rs-checkout,.rs-tabs,.rs-quantity,.desk-scroll,.desk-tabs',
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 1)
        .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
    )
  assert.deepEqual(overflow, [])
}
const categories = {
  Snacks: ['Kurkure', 'Bhujia', 'Good Day', 'Tic Tac'],
  Drinks: ['Aam Panna', 'Coffee', 'Drinking Water', 'Masala Chai'],
  Chocolates: ['Dairy Milk'],
  Essentials: [
    'Wet Wipes',
    'Lip Balm',
    'Band-Aid',
    'Crocin',
    'ORS',
    'Dental Kit',
    'Sanitary Pads',
    'Hair Ties',
    'Safety Pins',
    'Fashion Tape',
    'Sewing Kit',
    'Charging Cable',
    'Powerbank',
    'Fresh Towels',
  ],
}
async function checkCategories(page) {
  const rail = page.locator('.shop-rail button[aria-pressed]')
  const items = page.locator('.rs-product-info h4 button')
  assert.deepEqual(await rail.allTextContents(), ['All Items', ...Object.keys(categories)])
  assert.deepEqual(await items.allTextContents(), Object.values(categories).flat())
  for (const [category, names] of Object.entries(categories)) {
    await tap(page, category)
    await page.getByRole('button', { name: category, exact: true, pressed: true }).waitFor()
    assert.deepEqual(await items.allTextContents(), names)
  }
  await tap(page, 'All Items')
  await button(page, 'Add Kurkure').waitFor()
}
async function publicMenu(page) {
  const shop = page.locator('.rs-shop')
  await button(shop, 'Add Kurkure').waitFor()
  await button(shop, 'Sign in').waitFor()
  await cartCount(page, 0)
  assert.equal(await page.locator('.rs-login,.rs-order,.guest-rows').count(), 0)
  assert.equal(await button(shop, 'Sign out').count(), 0)
  assert.equal(await button(shop, 'Buy Again').count(), 0)
  assert.doesNotMatch(await shop.innerText(), /Room 204|Suite 509|Anaya Mehta|Test Guest/i)
  await shopScreen(page)
}
const mobileField = (page) => field(page, 'Mobile number')
async function guestMenuActions(page) {
  const shop = page.locator('.rs-shop')
  await shop.locator('.shop-rail').waitFor()
  await button(shop.locator('.shop-head'), 'Orders').waitFor()
  for (const label of ['Sign in', 'Sign out', 'Buy Again'])
    assert.equal(await button(shop, label).count(), 0, label + ' should be absent from MJ Mart')
}
async function signOutFromStay(page) {
  const header = page.locator('.stay-page > .guide-head')
  const signOut = button(header, 'Sign out')
  await signOut.waitFor()
  const rect = await signOut.boundingBox()
  const head = await header.boundingBox()
  assert.ok(rect.x >= head.x + head.width / 2, 'Sign out should be on the right in My Stay')
  await signOut.tap()
  await mobileField(page).waitFor()
  await tap(page, 'MJ Mart')
  await publicMenu(page)
}
async function signOutFromMart(page) {
  await guestMenuActions(page)
  await tap(page, 'My Stay')
  await signOutFromStay(page)
}
async function login(page, key) {
  const form = page.locator('.rs-login')
  await fillLogin(page, key)
  assert.equal(await form.locator('input[type="password"]').count(), 1)
  assert.equal(await form.locator('input').count(), loginData(key).mobile ? 2 : 1)
  assert.equal(await field(form, 'Room number').count(), 0)
  assert.equal(await field(form, 'Password').count(), loginData(key).mobile ? 1 : 0)
  assert.doesNotMatch(await form.innerText(), /one-time|try as staff|try as guest|sign up/i)
  await tap(form, 'Sign in')
}
async function approvePrivateDetails(page, staff) {
  const reply = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/service'),
  )
  await tap(page, 'Request access')
  const pending = await (await reply).json()
  assert.ok(pending.roomOnly)
  assert.deepEqual(pending.directory, [])
  assert.equal(await page.getByRole('switch').count(), 0)
  const approval = await staff.request.post(base + 'api/service', {
    headers: { Origin: base.slice(0, -1), 'X-Service-Actor': 'admin' },
    data: { action: 'approveDevice', id: pending.deviceId },
  })
  assert.ok(approval.ok(), 'Grant transfers access to this device')
  await refresh(page)
  await page.locator('.private-details').waitFor({state: 'detached'})
}
async function addOne(page, name) {
  await tap(page, 'Add ' + name)
  await tap(page, /View cart/)
}
async function checkHeader(page, name, room) {
  const header = page.locator('.shop-room').filter({ hasText: room })
  await header.waitFor()
  if (name) await header.filter({ hasText: name }).waitFor()
  else assert.equal(await header.innerText(), room)
  assert.equal(await page.locator('button.shop-room, .shop-room button').count(), 0)
}
async function checkRoom(page, name, room) {
  const recipient = page.locator('.shop-recipient')
  await recipient.filter({ hasText: name }).filter({ hasText: room }).waitFor()
  assert.equal(await recipient.locator('input, select').count(), 0)
  assert.equal(await page.getByLabel('Deliver to').count(), 0)
  assert.equal(await button(page, /Change$|Select Address|Confirm address/i).count(), 0)
  await button(page, 'Wrong room? Contact hospitality').waitFor()
}
async function cartCount(page, count) {
  if (!count) {
    assert.equal(await button(page, /View cart/).count(), 0)
    return
  }
  const label = `View cart, ${count} ${count === 1 ? 'item' : 'items'}`
  const bar = button(page.locator('.shop-cart-bar'), label)
  await bar.waitFor()
  assert.equal(await button(page, /View cart/).count(), 1)
  assert.equal(await bar.locator('span').innerText(), count === 1 ? '1 item' : count + ' items')
  const list = await page.locator('.shop-list').boundingBox()
  const dock = await page.locator('.wedding-dock').boundingBox()
  const area = await bar.boundingBox()
  assert.ok(area.y >= list.y + list.height - 1 && area.y + area.height <= dock.y + 1)
}
async function expectLimit(page, action, message) {
  const plus = button(page, action)
  assert.ok(await plus.isEnabled())
  await plus.tap()
  const toast = page.locator('.shop-limit-toast')
  await toast.waitFor({ timeout: 1500 })
  assert.equal(await toast.innerText(), message)
  const box = await toast.boundingBox()
  assert.ok(box && box.x >= 0 && box.x + box.width <= page.viewportSize().width)
  await toast.waitFor({ state: 'hidden', timeout: 5000 })
}
async function noPricing(root) {
  assert.doesNotMatch(
    await root.innerText(),
    /₹|\b(free|complimentary|price|cost|priority)\b|order summary|total to pay|coupons & offers|100% off your order|compliments of your hosts/i,
  )
}
async function shopScreen(page) {
  await noPricing(page.locator('.rs-shop'))
  assert.equal(await page.locator('.shop-free,.rs-product-info small').count(), 0)
  await fits(page)
}
async function placeFreeOrder(page) {
  await shopScreen(page)
  assert.equal(await button(page.locator('.shop-cart'), /priority/i).count(), 0)
  const reply = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      r.url().endsWith('/api/service') &&
      r.request().postDataJSON().action === 'order',
  )
  await tap(page, 'Place order')
  const response = await reply
  assert.equal(response.status(), 200)
  const payload = response.request().postDataJSON()
  const result = await response.json()
  const order = result.orders.find((o) => o.id === result.orderId)
  assert.ok(order)
  assert.equal(payload.room, result.guest.room)
  assert.equal(payload.destination, 'room')
  assert.equal(payload.name, undefined)
  assert.equal(order.guestId, result.guest.id)
  assert.equal(order.name, result.roomOnly ? '' : result.guest.name)
  assert.equal(order.room, result.guest.room)
  assert.equal(order.total, 0)
  assert.ok(result.products.every((p) => p.price === 0))
  assert.ok(payload.items.every((item) => item.price === 0))
  assert.deepEqual(order.items, payload.items)
  assert.equal(order.scheduledFor, payload.scheduledFor)
  assert.equal(payload.priority ?? false, false)
  assert.equal(order.priority, false)
  const receipt = page.locator('.rs-order').filter({ hasText: '#' + order.id.slice(0, 6) })
  await visible(receipt, 'Received')
  await receipt.filter({ hasText: order.name }).filter({ hasText: order.destination }).waitFor()
  await shopScreen(page)
  return order
}

async function weddingShop(page) {
  const captions = {
    Kurkure: 'For your midnight cravings.',
    'Dairy Milk': 'Kuch meetha ho jaaye!',
    Bhujia: 'A little taste of Rajasthan.',
    'Aam Panna': 'Sip, sip, baraat!',
    'Good Day': 'Good day, better wedding.',
    Coffee: 'Because the baraat is at 9 AM!',
    'Tic Tac': 'For those close-up conversations.',
    'Wet Wipes': 'Haldi happens.',
    'Lip Balm': 'Udaipur winters are no joke.',
    'Band-Aid': 'For when your juttis betray you.',
    Crocin: 'Takes care of them all, paracetamol.',
    ORS: 'Thank us later.',
    'Drinking Water': 'Hydrate between dances.',
    'Dental Kit': 'Ready for the close-up.',
    'Sanitary Pads': 'A little backup.',
    'Hair Ties': 'For the dance floor.',
    'Safety Pins': 'Keep the pleats in place.',
    'Fashion Tape': 'For a secure fit.',
    'Sewing Kit': 'A stitch in time.',
    'Charging Cable': 'Stay connected.',
    Powerbank: 'On loan for the celebrations.',
  }
  for (const [name, caption] of Object.entries(captions)) {
    const card = page.locator('.rs-item').filter({ has: button(page, 'View ' + name) })
    assert.equal(await card.locator('.shop-sticker').innerText(), caption)
    assert.ok(await card.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0))
    const add = button(card, 'Add ' + name)
    assert.ok(await add.isEnabled())
    assert.equal(await add.innerText(), '')
    const box = await add.boundingBox()
    assert.ok(box && Math.abs(box.width - box.height) <= 1, 'Square add button for ' + name)
    assert.ok(box.width >= 44, 'Large enough touch target for ' + name)
  }
  await cartCount(page, 0)
  const add = await button(page, 'Add Kurkure').boundingBox()
  await tap(page, 'Add Kurkure')
  assert.equal(await page.locator('.shop-flight').count(), 0)
  await cartCount(page, 1)
  const increase = await button(page, 'Increase Kurkure').boundingBox()
  assert.ok(Math.abs(add.x - increase.x) < 1 && Math.abs(add.y - increase.y) < 1)
  await tap(page, 'Increase Kurkure')
  await cartCount(page, 2)
  await expectLimit(page, 'Increase Kurkure', '2 max per item')
  await cartCount(page, 2)
  await tap(page, 'Decrease Kurkure')
  await cartCount(page, 1)
  await tap(page, 'Increase Kurkure')
  await cartCount(page, 2)
  await tap(page, 'Decrease Kurkure')
  await tap(page, 'Decrease Kurkure')
  await cartCount(page, 0)
  await button(page, 'Add Kurkure').waitFor()
  await tap(page, 'View Kurkure')
  const detail = page.getByRole('dialog', { name: 'Kurkure', exact: true })
  await visible(detail, captions.Kurkure)
  await shot(page, 'item')
  await noPricing(detail)
  await tap(detail, 'Add Kurkure')
  await detail.waitFor({ state: 'hidden' })
  await cartCount(page, 1)
  await tap(page, 'Add Dairy Milk')
  await cartCount(page, 2)
  await tap(page, 'Add Bhujia')
  await cartCount(page, 3)
  await tap(page, /View cart/)
  await visible(page, '3 items')
  await shopScreen(page)
  await shot(page, 'snack-cart')
  for (const item of ['Kurkure', 'Dairy Milk', 'Bhujia']) await tap(page, 'Decrease ' + item)
  await visible(page, 'Your cart is empty')
  await tap(page, 'Add More Items')
  await tap(page, 'Essentials')
  const crocin = page.locator('.rs-item').filter({ has: button(page, 'View Crocin') })
  await tap(crocin, 'View Crocin')
  const detailSheet = page.getByRole('dialog', { name: 'Crocin', exact: true })
  await visible(detailSheet, captions.Crocin)
  assert.equal(await button(detailSheet, 'Medical help').count(), 0)
  assert.equal(await detailSheet.locator('a[href^="tel:"]').count(), 0)
  await shot(page, 'crocin')
  await tap(detailSheet, 'Add Crocin')
  await detailSheet.waitFor({ state: 'hidden' })
  await cartCount(page, 1)
  await tap(crocin, 'Increase Crocin')
  await cartCount(page, 2)
  assert.equal(await crocin.locator('.rs-quantity strong').innerText(), '2')
  await tap(page, /View cart/)
  await visible(page, '2 items')
  await expectLimit(page, 'Increase Crocin', '2 max per item')
  assert.equal(await page.locator('.shop-cart .rs-quantity strong').innerText(), '2')
  await tap(page, 'Decrease Crocin')
  await tap(page, 'Decrease Crocin')
  await visible(page, 'Your cart is empty')
  await tap(page, 'Add More Items')
  await tap(page, 'Essentials')
  await button(page, 'Add ORS').scrollIntoViewIfNeeded()
  await shot(page, 'essentials')
  await tap(page, 'Search')
  const search = field(page, 'Search MJ Mart')
  await search.fill('paracetamol')
  await button(page, 'Add Crocin').waitFor()
  assert.equal(await page.locator('.rs-item').count(), 1)
  assert.equal(await button(page, 'Medical help').count(), 0)
  await shot(page, 'crocin-search')
  await search.fill('power bank')
  await button(page, 'Add Powerbank').waitFor()
  await shot(page, 'powerbank')
  await search.fill('band aid')
  await button(page, 'Add Band-Aid').waitFor()
  await search.fill('chocolate')
  await button(page, 'Add Dairy Milk').waitFor()
  assert.equal(await page.locator('.rs-item').count(), 1)
  await tap(page, 'Close search')
  await tap(page, 'My Stay')
  await tap(page, 'Medical help')
  await field(page, 'Note to medical').waitFor()
  assert.equal(await page.locator('.help-form select').inputValue(), 'medical')
  const help = page.getByRole('link', { name: /medical/i })
  assert.match(await help.getAttribute('href'), /^tel:\+91\d+/)
  await tap(page, 'MJ Mart')
  await tap(page, 'All Items')
  console.log(
    'Wedding stickers, cart counts, Crocin quantities, Powerbank lookup and separate My Stay help passed.',
  )
}

async function favourites(page) {
  await tap(page, 'Save Dairy Milk')
  await button(page, 'Unsave Dairy Milk').waitFor()
  await page.reload()
  await tap(page, 'Favourites')
  await button(page, 'Unsave Dairy Milk').waitFor()
  assert.equal(await button(page, 'Add Masala Chai').count(), 0)
  await shopScreen(page)
  await shot(page, 'favourites')
  await tap(page, 'Unsave Dairy Milk')
  await button(page, 'Add Dairy Milk').waitFor({ state: 'hidden' })
  await tap(page, 'Back to menu')
  await page.reload()
  await button(page, 'Save Dairy Milk').waitFor()
}

async function cartRecovery(engine) {
  const page = await screen(engine, 320, 568)
  await addOne(page, 'Kurkure')
  const note = page.locator('.shop-cart textarea')
  await note.fill('Bring with lunch')
  await tap(page, 'Schedule')
  await page.getByRole('radio').nth(2).check()
  await tap(page, 'Confirm time')
  const time = await page.locator('.shop-delivering p').innerText()
  assert.match(time, /IST/)
  await tap(page, 'My Stay')
  await login(page, '204')
  await page.locator('.stay-page').waitFor()
  await tap(page, 'MJ Mart')
  await cartCount(page, 1)
  await button(page.locator('.shop-head'), 'Orders').waitFor()
  await tap(page, /View cart/)
  await button(page, 'Place order').waitFor()
  await page.goBack()
  await cartCount(page, 1)
  await tap(page, /View cart/)
  await page.reload()
  await button(page, 'Place order').waitFor()
  assert.equal(await note.inputValue(), 'Bring with lunch')
  assert.equal(await page.locator('.shop-delivering p').innerText(), time)
  await checkRoom(page, 'Anaya Mehta', 'Room 204')
  await fits(page)
  await tap(page, 'Back to menu')
  await tap(page, 'Orders')
  await page.getByText(/No orders in this session/).waitFor()
  await tap(page, 'Back to menu')
  await signOutFromMart(page)
  assert.equal(
    await page.evaluate(() => JSON.stringify(sessionStorage).includes('Bring with lunch')),
    false,
  )
  await tap(page, 'Sign in')
  await login(page, '307')
  await checkHeader(page, 'Kabir Rao', 'Suite 307')
  await cartCount(page, 0)
  await addOne(page, 'Dairy Milk')
  assert.equal(await note.inputValue(), '')
  await visible(page, 'Room delivery')
  await button(page, 'Schedule').waitFor()
  await page.context().close()
}

async function cartScrollRecovery(page) {
  const list = page.locator('.shop-list')
  const rail = page.locator('.shop-rail')
  const cart = page.locator('.shop-cart')
  const offset = (pane) => pane.evaluate((node) => node.scrollTop)
  const move = async (pane, top) => {
    await pane.evaluate((node, top) => node.scrollTo({ top, behavior: 'instant' }), top)
    const actual = await offset(pane)
    assert.ok(actual > 0, 'Expected a scrollable pane on the narrow phone')
    return actual
  }
  const listTop = await move(list, 600)
  const railTop = await move(rail, 80)
  await tap(page, /View cart/)
  const cartTop = await move(cart, 100)
  await tap(page, 'Back to menu')
  await button(page, /View cart/).waitFor()
  assert.equal(await offset(list), listTop)
  assert.equal(await offset(rail), railTop)
  await tap(page, /View cart/)
  assert.equal(await offset(cart), cartTop)
  await tap(page, 'Sign in to order')
  await tap(page, 'Back to cart')
  assert.equal(await offset(cart), cartTop)
  return cartTop
}

async function availableTimes() {
  const staff = await screen(browser, 390, 844, '#admin')
  await login(staff, 'ROYAL-DESK')
  await button(staff, 'Products').waitFor()
  async function hours(martOpen, martClose) {
    const res = await staff.request.post(base + 'api/service', {
      headers: { Origin: base.slice(0, -1), 'X-Service-Actor': 'admin' },
      data: { action: 'settings', settings: { martOpen, martClose } },
    })
    assert.ok(res.ok())
  }
  await hours('22:00', '03:00')
  const page = await screen(browser, 320, 568)
  await page.clock.setFixedTime(new Date('2027-02-15T21:15:00+05:30'))
  await page.reload()
  await addOne(page, 'Dairy Milk')
  await tap(page, 'Choose an available time')
  const options = page.getByRole('radio')
  await options.first().waitFor()
  assert.equal(await options.count(), 10)
  assert.match(await page.locator('.shop-slots label').first().innerText(), /10:00 pm/i)
  assert.match(await page.locator('.shop-slots label').last().innerText(), /2:30 am/i)
  assert.ok(await button(page, 'Confirm time').isDisabled())
  await options.last().check()
  await tap(page, 'Confirm time')
  await button(page, 'Sign in to order').waitFor()
  await tap(page, 'Change time')
  assert.ok(await options.last().isChecked())
  assert.ok(
    await page.locator('.shop-slots').evaluate((pane) => {
      const selected = pane.querySelector('input:checked').parentElement.getBoundingClientRect()
      const bounds = pane.getBoundingClientRect()
      return selected.top >= bounds.top && selected.bottom <= bounds.bottom
    }),
    'The selected delivery time should be visible on reopening the sheet',
  )
  await page.context().close()
  await hours('', '')
  await staff.context().close()
}

async function unifiedSignIn() {
  const page = await screen(browser, 390, 844, '#service')
  const go = (hash) =>
    page.evaluate((next) => {
      location.hash = next
    }, hash)
  const submit = async (code, expected) => {
    const reply = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/api/service'),
    )
    await login(page, code)
    const response = await reply
    assert.equal(response.status(), expected)
    assert.deepEqual(response.request().postDataJSON(), loginData(code))
    return response.json()
  }
  const guestOnly = async () => {
    await page.waitForURL('**/#stay')
    await page.locator('.stay-room').filter({ hasText: 'Room 204' }).waitFor()
    assert.equal(await page.locator('.desk,.rs-login,.rs-shop').count(), 0)
  }
  const staffOnly = async () => {
    await page.waitForURL('**/#admin')
    await button(page, 'Guests').waitFor()
    assert.equal(await page.locator('.stay-page,.rs-login,.rs-shop').count(), 0)
  }

  // A guest opening a staff link keeps their own session without a staff prompt.
  await publicMenu(page)
  await tap(page, 'Sign in')
  assert.equal((await submit('204', 200)).role, 'guest')
  await checkHeader(page, 'Anaya Mehta', 'Room 204')
  await go('#admin')
  await guestOnly()
  await go('#mart')
  await checkHeader(page, 'Anaya Mehta', 'Room 204')
  await signOutFromMart(page)

  // Direct admin entry accepts either kind of credential. The server chooses the role.
  await go('#admin')
  await mobileField(page).waitFor()
  assert.equal(new URL(page.url()).hash, '#admin')
  for (const code of ['incorrect', 'ROYAL-204']) {
    await submit(code, 401)
    await visible(page, 'Check your staff access code and try again.')
    await tap(page, 'Dismiss message')
  }
  assert.equal((await submit('204', 200)).role, 'guest')
  await guestOnly()
  await tap(page, 'Sign out')
  await mobileField(page).waitFor()

  // Old links discard pairing tokens without submitting them.
  await go('#admin/retired-link')
  await page.waitForURL('**/#admin')
  assert.equal((await submit('ROYAL-DESK', 200)).role, 'admin')
  await staffOnly()
  for (const hash of ['#stay', '#mart', '#buggy', '#directory']) {
    await go(hash)
    await staffOnly()
  }
  await tap(page, 'Sign out')
  await mobileField(page).waitFor()

  // Staff credentials at checkout open the desk and never place the guest order.
  await go('#mart')
  await publicMenu(page)
  await addOne(page, 'Kurkure')
  await tap(page, 'Sign in to order')
  const staff = await submit('ROYAL-DESK', 200)
  assert.equal(staff.role, 'admin')
  assert.equal(staff.orders.length, 0)
  await staffOnly()
  await tap(page, 'Sign out')
  await mobileField(page).waitFor()
  await go('#mart')
  await publicMenu(page)
  await page.context().close()
  console.log('Unified sign-in, role separation, guest session recovery and bookmark cleanup passed.')
}

async function run() {
  await unifiedSignIn()
  await availableTimes()
  for (const engine of [browser, safari]) await cartRecovery(engine)
  const guest = await screen(browser, 390, 844)
  const staff = await screen(browser, 390, 844, '#admin')
  const suite = await screen(safari, 320, 640)
  await publicMenu(guest)
  await shot(guest, 'public-menu')
  await checkCategories(guest)
  await tap(guest, 'Sign in')
  await mobileField(guest).waitFor()
  await guest.evaluate(() => document.fonts.ready)
  await shot(guest, 'login')
  await login(guest, 'ROYAL-204')
  await guest.locator('.rs-alert').waitFor()
  await login(guest, '204')
  await login(staff, 'ROYAL-DESK')
  await checkHeader(guest, 'Anaya Mehta', 'Room 204')
  // Decode off-screen catalogue images too, without waiting for a user scroll.
  await guest.locator('.rs-shop img').evaluateAll((nodes) =>
    Promise.all(
      nodes.map((image) => {
        image.loading = 'eager'
        return image.decode()
      }),
    ),
  )
  await shopScreen(guest)
  await shot(guest, 'menu')
  await weddingShop(guest)
  await checkCategories(guest)
  await favourites(guest)
  await tap(staff, 'Guests')
  await button(staff, /Anaya Mehta/).waitFor()
  await shot(staff, 'assignments')
  await tap(staff, 'Add guest')
  await field(staff, 'Guest name').fill('Test Guest')
  await field(staff, 'Registered mobile').fill(loginData('509').mobile)
  await tap(staff, 'Save guest')
  await button(staff, /Test Guest/).waitFor()
  assert.equal(await staff.locator('.desk-issued').count(), 0)
  await publicMenu(suite)
  await addOne(suite, 'Kurkure')
  await tap(suite, 'Sign in to order')
  await login(suite, '509')
  await checkRoom(suite, 'Room delivery', 'Room pending')
  assert.ok(await button(suite, 'Awaiting room assignment').isDisabled())
  assert.equal(await button(suite, 'Place order').count(), 0)
  // A newly registered guest keeps the same cart and session when the desk assigns a room.
  await tap(staff, /Test Guest/)
  await field(staff, 'Room or suite').fill('Suite 509')
  await tap(staff, 'Save guest')
  await button(staff, /Test Guest/).filter({ hasText: 'Suite 509' }).waitFor()
  await refresh(suite)
  await checkRoom(suite, 'Test Guest', 'Suite 509')
  await tap(suite, 'Confirm room')
  assert.ok(await button(suite, 'Place order').isEnabled())
  await tap(suite, 'Decrease Kurkure')
  await tap(suite, 'Add More Items')
  await checkHeader(suite, 'Test Guest', 'Suite 509')
  await fits(suite)
  await tap(suite, 'My Stay')
  await suite.locator('.stay-row').filter({ hasText: 'My transfers' }).tap()
  await approvePrivateDetails(suite, staff)
  await visible(suite, 'Test Guest')
  assert.equal(await suite.getByText('Anaya Mehta').count(), 0)
  await tap(guest, 'Add Kurkure')
  await tap(guest, 'My Stay')
  await guest.locator('.stay-row').filter({ hasText: 'My transfers' }).tap()
  await approvePrivateDetails(guest, staff)
  await refresh(suite)
  assert.equal(await suite.getByText('Anaya Mehta').count(), 0)
  assert.equal(await guest.getByText('Test Guest').count(), 0)
  assert.equal(await guest.getByText('Guest directory').count(), 0)
  await fits(suite)
  await shot(guest, 'private-stay')
  await tap(guest, 'MJ Mart')
  // Staff approval should preserve this device's existing basket.
  await cartCount(guest, 1)
  await tap(guest, 'Decrease Kurkure')
  await cartCount(guest, 0)
  await tap(suite, 'MJ Mart')
  await refresh(guest)
  assert.equal(await refresh(guest), 304)
  console.log(
    'Room sign-in, private transfer approval, room isolation and conditional refresh passed.',
  )
  await tap(staff, 'Products')
  await tap(staff, 'Add product')
  await field(staff, 'Product name').fill('Fresh lime soda')
  await field(staff, 'Category').selectOption('Drinks')
  assert.equal(await staff.locator('input[name=price]').count(), 0)
  await staff.locator('textarea[name=description]').fill('Sweet or salted')
  await tap(staff, 'Save product')
  const toggle = staff.getByRole('switch', { name: 'Available · Fresh lime soda' })
  await toggle.waitFor()
  await noPricing(staff.locator('.desk-product').filter({ has: toggle }))
  await shot(staff, 'products')
  await refresh(guest)
  await tap(guest, 'Drinks')
  await tap(guest, 'Search')
  await field(guest, 'Search MJ Mart').fill('lime')
  assert.equal(await button(guest, 'Add Masala Chai').count(), 0)
  await addOne(guest, 'Fresh lime soda')
  await checkRoom(guest, 'Anaya Mehta', 'Room 204')
  await toggle.tap()
  await staff.locator('[aria-label="Available · Fresh lime soda"][aria-checked=false]').waitFor()
  await tap(guest, 'Place order')
  await guest.locator('.rs-alert').waitFor()
  await tap(guest, 'Unavailable · Remove')
  await tap(guest, 'Dismiss message')
  await toggle.tap()
  await staff.locator('[aria-label="Available · Fresh lime soda"][aria-checked=true]').waitFor()
  await guest.reload()
  await tap(guest, 'Search')
  await field(guest, 'Search MJ Mart').fill('lime')
  await tap(guest, 'Close search')
  await button(guest, 'Add Masala Chai').waitFor()
  await tap(guest, 'Add Fresh lime soda')
  await tap(guest, /View cart/)
  await tap(guest, 'Add More Items')
  await tap(guest, 'Snacks')
  await tap(guest, 'Add Bhujia')
  await tap(guest, 'Increase Bhujia')
  await cartCount(guest, 3)
  await tap(guest, /View cart/)
  await tap(guest, 'Decrease Bhujia')
  await visible(guest, '2 items')
  await tap(guest, 'Increase Bhujia')
  await visible(guest, '3 items')
  await shopScreen(guest)
  await shot(guest, 'cart')
  await tap(guest, 'Schedule')
  assert.ok(await guest.getByRole('radio', { name: 'As soon as possible' }).isChecked())
  await guest.getByRole('radio').nth(2).check()
  await shot(guest, 'schedule')
  await tap(guest, 'Confirm time')
  await checkRoom(guest, 'Anaya Mehta', 'Room 204')
  await visible(guest, 'Scheduled request')
  await guest.locator('.rs-shop textarea').fill('No ice please')
  await fits(guest)
  await shot(guest, 'checkout')
  await tap(staff, 'Orders')
  const order = await placeFreeOrder(guest)
  assert.ok(
    order.scheduledFor > order.createdAt && order.scheduledFor <= order.createdAt + 86_400_000,
  )
  assert.equal(order.destination, 'Room 204')
  assert.deepEqual(Object.fromEntries(order.items.map((item) => [item.name, item.quantity])), {
    'Fresh lime soda': 1,
    Bhujia: 2,
  })
  await shot(guest, 'orders')
  const ticket = staff.getByRole('article', {
    name: 'Order #' + order.id.slice(0, 6).toUpperCase(),
  })
  await visible(ticket, 'Room 204')
  await visible(ticket, 'Anaya Mehta')
  await visible(ticket, 'No ice please')
  assert.equal(
    await ticket.locator('time').getAttribute('datetime'),
    new Date(order.scheduledFor).toISOString(),
  )
  await noPricing(ticket)
  await fits(staff)
  await shot(staff, 'queue')
  await tap(staff, 'Assign delivery')
  await field(staff, 'Delivery staff').fill('Test runner')
  await tap(staff, 'Assign')
  await visible(ticket, 'Assigned to Test runner')
  await tap(staff, 'Start packing')
  await tap(staff, 'Confirm early')
  await tap(staff, 'Send for delivery')
  await tap(staff, 'Confirm early')
  await visible(staff, 'Out for delivery')
  await refresh(guest)
  await visible(guest, 'Out for delivery')
  await tap(staff, 'Mark delivered')
  await tap(staff, 'Confirm early')
  await ticket.waitFor({ state: 'hidden' })
  await refresh(guest)
  await visible(guest, 'Delivered')
  console.log(
    'Favourites, search, availability, cart, scheduled room delivery and staff queue passed.',
  )
  await tap(suite, /^Orders/)
  await suite.getByText(/You haven’t ordered yet/).waitFor()
  assert.equal(await suite.locator('.rs-order').count(), 0)
  await tap(suite, 'Back to menu')
  await tap(suite, 'Essentials')
  await addOne(suite, 'Fresh Towels')
  await fits(suite)
  await checkRoom(suite, 'Test Guest', 'Suite 509')
  const towels = await placeFreeOrder(suite)
  assert.equal(towels.destination, 'Suite 509')
  await refresh(staff)
  await visible(staff, 'Suite 509')
  await visible(staff, 'Test Guest')
  await tap(suite, 'Cancel order')
  await tap(suite, 'Confirm cancellation')
  await visible(suite, 'Cancelled')
  assert.doesNotMatch(await suite.locator('.rs-shop').innerText(), /received by MJ Mart/i)
  await tap(guest, 'Back to menu')
  await guestMenuActions(guest)
  await tap(guest, 'Snacks')
  await button(guest, 'Add Kurkure').waitFor()
  assert.equal(await button(guest, 'Add Fresh Towels').count(), 0)
  assert.equal(await button(guest, 'Add Fresh lime soda').count(), 0)
  await button(guest, 'Add Bhujia').waitFor()
  await addOne(guest, 'Bhujia')
  await checkRoom(guest, 'Anaya Mehta', 'Room 204')
  const repeat = await placeFreeOrder(guest)
  assert.equal(repeat.scheduledFor, undefined)
  assert.equal(repeat.destination, 'Room 204')
  assert.equal(repeat.note, '')
  await refresh(staff)
  await visible(staff, 'Room 204')
  await tap(staff, 'Guests')
  await tap(staff, /Test Guest/)
  await tap(staff, 'Revoke access')
  await tap(staff, 'Yes, revoke')
  await visible(staff, 'Revoked')
  await refresh(suite)
  await publicMenu(suite)
  await tap(staff, 'Sign out')
  await mobileField(staff).waitFor()
  await guest.reload()
  await checkHeader(guest, 'Anaya Mehta', 'Room 204')
  const resources = await guest.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => e.name),
  )
  assert.ok(
    !resources.some((u) => /Admin-.*js|world\.worker|webgpu-|webgl-/.test(u)),
    'Room service should not load staff code or the renderer',
  )
  // A guest's selections and favourites must not appear in the public shop.
  await tap(guest, 'Add ORS')
  await tap(guest, 'Save ORS')
  await signOutFromMart(guest)
  await button(guest, 'Save ORS').waitFor()
  await tap(guest, 'Explore')
  await guest.locator('.model.loaded').waitFor({ timeout: 45000 })
  await shot(guest, 'map')
  await tap(guest, 'MJ Mart')
  await publicMenu(guest)
  await tap(guest, 'Events')
  await tap(guest, 'Meals')
  await tap(guest, 'Open MJ Mart')
  await publicMenu(guest)
  await tap(guest, 'Events')
  await tap(guest, 'Meals')
  await tap(guest, 'Event details for Mexican Lunch')
  await tap(guest, /Santorini Gardens/)
  await button(guest, 'View route').waitFor()
  await shot(guest, 'venue')
  await tap(guest, 'Close place')
  await button(guest, 'Event details for Mexican Lunch').waitFor()
  await tap(guest, 'Open MJ Mart')
  await publicMenu(guest)
  await tap(guest, 'Search')
  await field(guest, 'Search MJ Mart').fill('masala')
  await tap(guest, 'Save Masala Chai')
  await tap(guest, 'Close search')
  await tap(guest, 'Favourites')
  await button(guest, 'Unsave Masala Chai').waitFor()
  await addOne(guest, 'Masala Chai')
  await tap(guest, 'Increase Masala Chai')
  await visible(guest, '2 items')
  assert.equal(await button(guest, /Place order/).count(), 0)
  await shopScreen(guest)
  await shot(guest, 'public-cart')
  await tap(guest, 'Sign in to order')
  await mobileField(guest).waitFor()
  assert.equal(await guest.locator('.rs-login input').count(), 2)
  assert.equal(await button(guest, /Use mobile number|Use a private guest code/).count(), 0)
  await tap(guest, 'Back to cart')
  await visible(guest, '2 items')
  await tap(guest, 'Sign in to order')
  await login(guest, '204')
  await button(guest, 'Place order').waitFor()
  await button(guest, 'Decrease Masala Chai').waitFor()
  await checkRoom(guest, 'Anaya Mehta', 'Room 204')
  await tap(guest, 'Back to menu')
  await tap(guest, 'Close MJ Mart')
  // Start signed out on narrow WebKit. Only explicit confirmation after
  // authentication may send the order.
  const phone = await screen(safari, 320, 640)
  await publicMenu(phone)
  const submitted = []
  phone.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/service')) {
      const payload = request.postDataJSON()
      if (payload.action === 'order') submitted.push(payload)
    }
  })
  // Order all 21 standard items across three checkouts, skipping the two demo products.
  const names = Object.values(categories)
    .flat()
    .filter((n) => n !== 'Masala Chai' && n !== 'Fresh Towels')
  const batches = [names.slice(0, 8), names.slice(8, 16), names.slice(16)]
  // Seven distinct products plus a repeat already fill the cart.
  for (const name of names.slice(0, 7)) await tap(phone, 'Add ' + name)
  await tap(phone, 'Increase Kurkure')
  await cartCount(phone, 8)
  await expectLimit(phone, 'Add Dairy Milk', 'Cart full · 8 items max')
  await cartCount(phone, 8)
  await tap(phone, /View cart/)
  await expectLimit(phone, 'Increase Bhujia', 'Cart full · 8 items max')
  await visible(phone, '8 items')
  await tap(phone, 'Decrease Kurkure')
  await visible(phone, '7 items')
  await tap(phone, 'Add More Items')
  await tap(phone, 'Add Dairy Milk')
  await cartCount(phone, 8)
  const cartTop = await cartScrollRecovery(phone)
  await visible(phone, '8 items')
  await tap(phone, 'Sign in to order')
  await fillLogin(phone, '307')
  assert.equal(await field(phone, 'Guest name').count(), 0)
  await fits(phone)
  await shot(phone, 'room-login')
  await tap(phone, 'Sign in')
  await button(phone, 'Place order').waitFor()
  assert.equal(await phone.locator('.shop-cart').evaluate((node) => node.scrollTop), cartTop)
  await visible(phone, '8 items')
  await checkRoom(phone, 'Kabir Rao', 'Suite 307')
  assert.equal(submitted.length, 0)
  const orders = []
  for (const batch of batches) {
    if (orders.length) {
      await tap(phone, 'Back to menu')
      for (const name of batch) await tap(phone, 'Add ' + name)
      await cartCount(phone, batch.length)
      await tap(phone, /View cart/)
    }
    const order = await placeFreeOrder(phone)
    orders.push(order)
    assert.equal(submitted.length, orders.length)
    assert.deepEqual(order.items.map((i) => i.name), batch)
    assert.equal(order.destination, 'Suite 307')
  }
  await login(staff, 'ROYAL-DESK')
  for (const [index, order] of orders.entries()) {
    const receipt = staff.getByRole('article', {
      name: 'Order #' + order.id.slice(0, 6).toUpperCase(),
    })
    await visible(receipt, 'Suite 307')
    await visible(receipt, 'Kabir Rao')
    assert.deepEqual(
      await receipt.locator('li').allTextContents(),
      batches[index].map((n) => '1 × ' + n),
    )
    await noPricing(receipt)
  }
  await shot(staff, 'wedding-queue')
  await tap(phone, 'Back to menu')
  await guestMenuActions(phone)
  await tap(phone, 'Drinks')
  await button(phone, 'Add Coffee').waitFor()
  await button(phone, 'Add Masala Chai').waitFor()
  assert.equal(await button(phone, 'Add Kurkure').count(), 0)
  await shot(phone, 'drinks-after-order')
  await tap(phone, 'My Stay')
  await phone.locator('.stay-room').filter({ hasText: 'Suite 307' }).waitFor()
  assert.equal(await phone.locator('.rs-login').count(), 0)
  assert.equal(await phone.locator('.stay-name').textContent(), 'Kabir Rao')
  await phone.locator('summary.stay-row').filter({ hasText: 'Requests & orders' }).tap()
  await visible(phone, 'Received')
  await signOutFromStay(phone)

  await tap(staff, 'Guests')
  await tap(staff, 'Add guest')
  await field(staff, 'Guest name').fill('Second Guest')
  await field(staff, 'Registered mobile').fill(loginData('shared').mobile)
  await field(staff, 'Room or suite').fill('Suite 307')
  await tap(staff, 'Save guest')
  await button(staff, /Second Guest/).waitFor()
  await addOne(phone, 'Kurkure')
  await tap(phone, 'Sign in to order')
  await fillLogin(phone, 'shared')
  await fits(phone)
  await shot(phone, 'shared-room-login')
  assert.doesNotMatch(await phone.locator('.rs-login').innerText(), /Kabir Rao|Second Guest/)
  // The other resident's password cannot unlock the first 307 account.
  await mobileField(phone).fill(loginData('307').mobile)
  await tap(phone, 'Sign in')
  await phone.locator('.rs-alert').waitFor()
  assert.equal(await button(phone, 'Place order').count(), 0)
  assert.doesNotMatch(await phone.locator('.rs').innerText(), /Kabir Rao|Second Guest/)
  await login(phone, 'shared')
  assert.equal(await field(phone, 'Guest name').count(), 0)
  await checkRoom(phone, 'Second Guest', 'Suite 307')
  assert.doesNotMatch(await phone.locator('.shop-recipient').innerText(), /Kabir Rao/)
  assert.equal(submitted.length, batches.length)
  console.log('Mobile checkout and independent sign-in for a shared room passed.')
  console.log(
    'MJ Mart limits passed. All 21 items reached the staff queue in three ₹0 orders from 320px WebKit.',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Isolated guest history, room and suite delivery, cancellation, revocation, logout, map and meal shortcuts passed.',
  )
}

try {
  await run()
} catch (error) {
  for (const [i, ctx] of [...browser.contexts(), ...safari.contexts()].entries()) {
    const page = ctx.pages()[0]
    if (page) await shot(page, 'failure-' + i)
  }
  console.error(errors)
  throw error
} finally {
  await Promise.all([browser.close(), safari.close()])
  await server.close()
  rmSync(dir, { recursive: true, force: true })
}
