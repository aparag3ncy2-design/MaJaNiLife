import { fillLogin, loginData } from './guest-login.mjs'
// Exercise the real #admin entry with disposable local demo data.
// Set PREVIEW=1 after a build or ENGINE=safari to use WebKit.
import { createServer, preview } from 'vite'
import { webkit, chromium } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const testFolder = mkdtempSync(join(tmpdir(), 'rr-staff-'))
process.env.ROOM_SERVICE_TEST_DB = join(testFolder, 'orders.db')
const address = { host: '127.0.0.1', port: 4497 }
const server = process.env.PREVIEW
  ? await preview({ preview: address, logLevel: 'error' })
  : await createServer({ server: { ...address, hmr: false, watch: null }, logLevel: 'error' })
if ('listen' in server) await server.listen()
const base = server.resolvedUrls.local[0]
const safari = process.env.ENGINE === 'safari'
const errors = []
let engine
let page
const fits = async (label) => {
  await page.evaluate(() => document.fonts.ready)
  const overflow = await page
    .locator(
      '.rs,.rs-head,.desk,.desk-scroll,.desk-tabs,.desk-ticket,.desk fieldset,.desk-row,.desk-bar,.desk-fields,.desk-fold,.desk select,.desk button',
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 2)
        .map((n) => [n.className, n.scrollWidth, n.clientWidth, n.textContent.slice(0, 30)]),
    )
  assert.deepEqual(overflow, [], label + ' overflows the viewport')
  if (process.env.SHOTS)
    await page.screenshot({
      path: join(process.env.SHOTS, 'staff-' + label + '.png'),
      animations: 'disabled',
    })
}
const tap = async (name) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).tap()
const fill = async (name, val) => page.getByLabel(name, { exact: true }).fill(val)
const save = async (name) => {
  const done = page.waitForResponse(
    (r) => r.url().endsWith('/api/service') && r.request().method() === 'POST',
  )
  await tap(name)
  const response = await done
  const body = await response.json()
  if (!response.ok()) throw Error(JSON.stringify(body))
  return body
}
const expected = {
  desk: ['Orders', 'Products', 'Guests', 'Requests', 'Transfers', 'Events'],
  transport: ['Requests', 'Transfers'],
  hospitality: ['Requests', 'Guests'],
  mart: ['Orders', 'Products'],
  planner: [],
  hotel: [],
  medical: [],
}
const role = async (team, width = 320) => {
  if (page) await page.close()
  page = await engine.newPage({
    viewport: { width, height: team === 'desk' ? 568 : 720 },
    isMobile: true,
    hasTouch: true,
    timezoneId: team === 'planner' ? 'America/Los_Angeles' : 'Asia/Kolkata',
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  if (team === 'desk') {
    await page.goto(base)
    const entry = page.getByRole('button', { name: 'Sign in', exact: true })
    await entry.waitFor()
    await page.evaluate(() => document.fonts.ready)
    const box = await entry.boundingBox()
    const dock = await page.locator('.wedding-dock').boundingBox()
    assert.ok(box.height >= 43.9 && box.y + box.height <= dock.y, 'Sign-in clears the dock')
    assert.equal(await page.getByRole('button', { name: /admin sign in|guest sign in/i }).count(), 0)
    await tap('Sign in')
    await page.waitForURL('**/#stay')
    await page.setViewportSize({ width, height: 720 })
  } else await page.goto(base + '#admin')
  await fillLogin(page, 'ROYAL-' + team.toUpperCase())
  assert.equal(await page.locator('.rs-login input[type=password]').count(), 1)
  assert.equal(await page.getByRole('button', { name: /Try as/ }).count(), 0)
  const body = await save('Sign in')
  assert.equal(body.role, 'admin')
  await page.waitForURL('**/#admin')
  await page.locator('.desk-scroll').waitFor()
  assert.equal(await page.locator('.stay-page,.rs-shop').count(), 0)
  const font = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => getComputedStyle(node).fontFamily)
  assert.match(await font('.rs-head h2'), /^["']?Wedding Titles/)
  assert.match(await font('.desk'), /^["']?SF UI Display/)
  assert.equal(body.team, team === 'desk' ? 'owner' : team)
  const tabs = await page
    .locator('.desk-tabs button')
    .evaluateAll((nodes) => nodes.map((node) => node.firstChild.textContent))
  assert.deepEqual(tabs, expected[team])
  if (team === 'desk') {
    await tap('Close')
    await page.waitForURL('**/#home')
    await tap('Admin dashboard')
    await page.locator('.desk-scroll').waitFor()
  }
  if (team !== 'desk') assert.ok(body.requests.every((r) => r.team === team))
  if (team === 'planner')
    await page.getByText('Fiesta de Haldi', { exact: false }).first().waitFor()
  if (['hotel', 'medical'].includes(team))
    await page.getByRole('button', { name: 'Manage' }).waitFor()
  await fits(team)
}
try {
  engine = await (safari ? webkit : chromium).launch({
    executablePath: safari ? process.env.WEBKIT : process.env.CHROMIUM,
  })
  const guest = await engine.newContext()
  let actor = ''
  const request = async (data) => {
    const res = await guest.request.post(base + 'api/service', {
      data,
      headers: { Origin: base.slice(0, -1), 'X-Service-Actor': actor },
    })
    const result = await res.json()
    if (!res.ok()) throw Error(JSON.stringify(result))
    actor = result.guest.id
    return result
  }
  const guestData = await request(loginData('204'))
  assert.equal(guestData.roomOnly, true)
  assert.equal(guestData.guest.name, '')
  const { name, id } = guestData.products.find((p) => p.available)
  await request({
    action: 'order',
    room: '204',
    destination: 'room',
    items: [{ id, name, quantity: 2, price: 0 }],
    key: 'test-order-123456780',
    note: 'Deliver to our room',
  })
  for (const kind of ['buggy', 'housekeeping', 'special', 'medical'])
    await request({
      action: 'request',
      request: { kind, note: 'Test fixture', pickup: 'pool', destination: 'garden' },
    })
  await role('desk')
  await tap('Requests')
  assert.equal(await page.locator('.desk-ticket h3').first().textContent(), 'Medical help')
  await tap('Orders')
  await tap('Assign delivery')
  await fill('Delivery staff', 'Driver Test')
  assert.equal((await save('Assign')).orders[0].assignee, 'Driver Test')
  await save('Start packing')
  await page.getByText('Packing', { exact: true }).waitFor()
  await save('Send for delivery')
  await page.getByText('Out for delivery', { exact: true }).waitFor()
  await fits('assigned')
  await save('Mark delivered')
  await tap('History')
  await fits('orderHistory')
  await tap('Undo delivery')
  await fill('Why reopen this delivery? · Staff only', 'Selected by mistake')
  const reopened = await save('Reopen delivery')
  assert.equal(reopened.orders[0].status, 'On the way')
  await tap('View active')
  await save('Mark delivered')
  await tap('Products')
  await fits('products')
  const stock = page.getByRole('switch', { name: 'Available · ' + name, exact: true })
  await stock.tap()
  await page
    .getByRole('switch', { name: 'Available · ' + name, checked: false, exact: true })
    .waitFor()
  await stock.tap()
  await page
    .getByRole('switch', { name: 'Available · ' + name, checked: true, exact: true })
    .waitFor()
  await page.getByText(/Delivery · 24 hours/).tap()
  await page.getByLabel('Daily service').selectOption('set')
  await fill('Opens · IST', '22:00')
  await fill('Closes · IST', '06:00')
  await fits('hours')
  assert.equal((await save('Save hours')).settings.martClose, '06:00')
  await tap('Guests')
  await tap('Add guest')
  await fill('Guest name', 'anaya mehta')
  await fill('Room or suite', '204')
  assert.ok(await page.getByRole('button', { name: 'Save guest' }).isDisabled())
  await fill('Guest name', 'Test User')
  await fill('Room or suite', 'Suite 126')
  await fill('Registered mobile', '90000')
  await page.getByText(/Room Block B · First floor · Rear side/).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Save guest' }).isDisabled())
  await fill('Registered mobile', '+12025550112')
  assert.equal(await page.getByLabel(/Set password|Reset password/).count(), 0)
  await fits('guest')
  await page.getByText('Stay details', { exact: true }).tap()
  await fill('Wing', 'West')
  await page.getByText('Directory profile', { exact: true }).tap()
  await fill('Family', 'Test')
  await page.getByLabel('Side', { exact: true }).selectOption('groom')
  await fill('Introduction', 'Friend of Jay')
  const newGuest = await save('Save guest')
  assert.equal(newGuest.guests.find((g) => g.name === 'Test User').stay.family, 'Test')
  assert.equal(newGuest.issuedCode, undefined)
  assert.equal(newGuest.guests.find((g) => g.name === 'Test User').stay.mobile, '+12025550112')
  await tap(/Test User/)
  assert.equal(await page.locator('.desk-issued').count(), 0)
  await page.getByText('Directory profile', { exact: true }).tap()
  await fill('Family', 'New family')
  await save('Save guest')
  await tap(/Test User/)
  await tap('Revoke access')
  await save('Yes, revoke')
  await tap(/Test User/)
  await tap('Restore access')
  const restored = await save('Restore')
  assert.equal(restored.guests.find((g) => g.name === 'Test User').active, true)
  assert.equal(restored.issuedCode, undefined)
  await tap('Events')
  await tap(/Aaina-e-Ishq/)
  await fits('planner')
  await fill('Start · IST', '19:30')
  await fill('End · IST', '9pm')
  await fill('Menu', 'Fresh mocktails')
  const dressCode = page.getByRole('textbox', { name: 'Dress code and colours', exact: true })
  assert.match(await dressCode.inputValue(), /Super-Glam Mirrors/)
  await dressCode.fill('Sapphire')
  await fill('Wardrobe planner link', 'https://example.org/outfits')
  const updated = await save('Save and announce')
  assert.equal(updated.updates[0].timeLabel, '7:30 PM')
  assert.equal(updated.updates[0].endLabel, '9:00 PM')
  assert.equal(updated.updates[0].dressCode, 'Sapphire')
  assert.ok(updated.announcements[0].message.includes('7:30 PM'))
  await fits('events')
  await page.getByText('Announcements', { exact: true }).tap()
  assert.equal(await page.getByRole('button', { name: 'Send now' }).getAttribute('aria-pressed'), 'true')
  await fill('Message to all guests', 'Welcome')
  const immediate = await save('Send announcement')
  assert.equal(immediate.announcements[0].message, 'Welcome')
  assert.equal(immediate.pushSubscribers, 0)
  await tap('Requests')
  await fits('requests')
  await role('transport', 390)
  await tap('Manage')
  await fill('Assigned to', 'Driver One')
  await fill('Pickup time · IST', '16 Feb, 9 AM')
  await fill('Driver phone', '+12025550127')
  await fill('Vehicle and number', 'Car no. 16')
  await page.getByLabel('Status', { exact: true }).selectOption('Confirmed')
  const confirmed = await save('Save update')
  assert.equal(confirmed.requests[0].status, 'Confirmed')
  await tap('Manage')
  await page.getByLabel('Status', { exact: true }).selectOption('Completed')
  await save('Mark complete')
  await tap('History')
  await fits('closed')
  await tap('Transfers')
  await tap(/Anaya Mehta/)
  await page.locator('input[name="arrivaldriver"]').fill('Driver Two')
  const arrival = await save('Save transfers')
  assert.equal(
    arrival.guests.find((g) => g.name === 'Anaya Mehta').stay.arrival.driver,
    'Driver Two',
  )
  await role('hospitality')
  await tap('Guests')
  await tap(/Anaya Mehta/)
  await fill('Guest name', 'Draft while waiting for approval')
  const limited = await request({ action: 'requestAccess' })
  assert.equal(limited.roomOnly, true)
  assert.equal(limited.guest.stay?.arrival, undefined)
  assert.equal(limited.requests.find((r) => r.kind === 'buggy').status, 'Completed')
  assert.equal(limited.orders[0].status, 'Delivered')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.getByText(/Device approval pending/).waitFor()
  assert.equal(await page.getByLabel('Guest name', { exact: true }).inputValue(), 'Draft while waiting for approval')
  await tap('Cancel')
  await page.setViewportSize({ width: 568, height: 320 })
  await fits('approval-short')
  await page.setViewportSize({ width: 320, height: 720 })
  await tap(/Anaya Mehta/)
  await tap('Approve device')
  await fits('confirm-device')
  await save('Confirm approval')
  await page.getByText('Duty contacts', { exact: true }).tap()
  await fill('Hospitality', '+12025550115')
  assert.equal((await save('Save contacts')).settings.contacts.hospitality, '+12025550115')
  await role('mart')
  await role('planner')
  await page.getByText('Announcements', { exact: true }).tap()
  await tap('Schedule')
  const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
  await fill('Date · IST', date)
  await fill('Time · IST', '00:05')
  await fill('Message to all guests', 'Midnight festivities')
  await fits('schedule')
  // Lose the first reply. A second tap must not duplicate the scheduled message.
  let first
  const loseReply = async (route) => {
    const req = route.request()
    if (req.method() !== 'POST' || req.postDataJSON()?.action !== 'announce') return route.continue()
    first = req.postDataJSON()
    await route.fetch()
    await route.abort()
  }
  await page.route('**/api/service', loseReply)
  await tap('Schedule announcement')
  await page.getByText(/Couldn’t connect/).waitFor()
  await page.unroute('**/api/service', loseReply)
  assert.ok(first.requestId)
  assert.equal(first.scheduledFor, Date.parse(date + 'T00:05:00+05:30'))
  const scheduled = await save('Schedule announcement')
  assert.equal(scheduled.scheduledAnnouncements.length, 1)
  assert.equal(scheduled.scheduledAnnouncements[0].scheduledFor, first.scheduledFor)
  assert.equal(scheduled.announcements[0].message, 'Welcome')
  await fits('scheduled')
  await tap('Cancel announcement')
  await tap('Keep')
  await tap('Cancel announcement')
  assert.equal((await save('Confirm cancellation')).scheduledAnnouncements.length, 0)
  await role('hotel')
  await role('medical')
  const verify = await (await guest.request.get(base + 'api/service')).json()
  assert.equal(verify.guest.name, 'Anaya Mehta')
  assert.equal(verify.guest.stay.arrival.driver, 'Driver Two')
  assert.equal(verify.announcements[0].message, 'Welcome')
  assert.equal(verify.updates[0].timeLabel, '7:30 PM')
  assert.equal(verify.updates[0].menu, 'Fresh mocktails')
  assert.equal(verify.requests.find((r) => r.kind === 'buggy').status, 'Completed')
  assert.equal(verify.orders[0].status, 'Delivered')
  assert.deepEqual(errors, [])
  console.log(
    'Staff permissions, room delivery, device approval, guest details and private transfers passed.',
  )
} finally {
  await engine?.close()
  await server.close()
  rmSync(testFolder, { recursive: true, force: true })
}
