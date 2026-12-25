import assert from 'node:assert/strict'
import { webkit } from 'playwright'
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
const url = new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173/').href
const options = {
  viewport: { width: 393, height: 852 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: 'no-preference',
  deviceScaleFactor: 3,
  permissions: ['geolocation'],
  geolocation: { latitude: 24.4941136, longitude: 73.654232, accuracy: 6 },
}
try {
  const c = await browser.newContext(options)
  const p = await c.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.setFixedTime(new Date('2026-12-16T16:45:00Z'))
  await p.addInitScript(() => {
    localStorage.setItem('royal.theme', 'Day')
    localStorage.setItem('guide.motion', 'off')
  })
  await p.goto(url)
  const tap = (name) => p.getByRole('button', { name, exact: true }).first().tap()
  const camera = (theme) => p.locator('.' + theme + ' .model.loaded').waitFor()
  await camera('night')
  assert.equal(await p.locator('html').getAttribute('data-opening'), 'night')
  console.log(await p.locator('canvas.world').getAttribute('data-renderer'))
  await tap('Locate me')
  await tap('Use my location')
  const dot = p.getByRole('button', { name: 'Your live location' })
  await dot.waitFor()
  const atCentre = async () => {
    const { x, width } = await dot.boundingBox()
    return Math.abs(x + width / 2 - 196.5) < 5
  }
  await p.waitForTimeout(1100)
  assert.ok(await atCentre())
  await p.mouse.move(82, 345)
  await p.mouse.down()
  await p.mouse.move(143, 345, { steps: 9 })
  await p.waitForTimeout(140)
  await p.mouse.up()
  await p.waitForTimeout(400)
  assert.ok(!(await atCentre()), 'dragging should allow free-pan')
  await c.setGeolocation({ latitude: 24.494121, longitude: 73.654245, accuracy: 9 })
  await p.getByText('GPS ±9 m').waitFor()
  await p.waitForTimeout(700)
  assert.ok(!(await atCentre()), 'after pan, GPS moves without pulling the camera')
  await tap('Recenter on my location')
  await p.waitForTimeout(1000)
  assert.ok(await atCentre())
  const compass = p.getByRole('button', { name: 'Reset map, north up' })
  const initialHeading = await compass.getAttribute('style')
  // A saved motion-off preference must not turn a smooth rotation into one jump.
  await compass.evaluate((el) => {
    const angles = new Set()
    const observer = new MutationObserver(() => {
      angles.add(el.style.transform)
      if (angles.size > 1) observer.disconnect()
    })
    observer.observe(el, { attributeFilter: ['style'] })
    window.turnAngles = angles
  })
  await p.keyboard.press('ArrowRight')
  await p.waitForFunction(() => window.turnAngles.size > 1, null, { timeout: 4000 })
  await p.waitForTimeout(700)
  await p.keyboard.press('=')
  await p.waitForTimeout(600)
  assert.ok(await atCentre())
  const heading = await compass.getAttribute('style')
  assert.notEqual(heading, initialHeading)
  await p.clock.setFixedTime(new Date('2026-12-16T06:45:00Z'))
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await camera('day')
  await dot.waitFor()
  await p.waitForTimeout(500)
  assert.ok(await atCentre())
  assert.equal(await compass.getAttribute('style'), heading)
  await tap('Your live location')
  await tap('Stop location')
  assert.equal(await dot.count(), 0)
  await p.reload()
  await camera('day')
  assert.equal(await p.locator('.scene.still').count(), 0)
  assert.equal(await dot.count(), 0)
  assert.deepEqual(errors, [])
  console.log('DPR 3, free pan, follow, lighting, stop and reload OK')
  await c.close()
  // Use a new, real-time context so simulated daylight changes do not
  // interfere with the timestamps on new GPS readings.
  const routePage = await browser.newPage({
    ...options,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  })
  routePage.on('pageerror', (e) => errors.push(e.message))
  const pressRoute = (name) => routePage.getByRole('button', { name, exact: true }).first().tap()
  await routePage.goto(url)
  await routePage.locator('.model.loaded').waitFor()
  await pressRoute('Locate me')
  await pressRoute('Use my location')
  await routePage.locator('.you').waitFor()
  await pressRoute('Search the resort')
  await routePage.locator('[data-search-focus]').fill('Amritam Restaurant, First Floor')
  await routePage.locator('.result .item').filter({ hasText: 'Amritam' }).first().tap()
  await pressRoute('View route')
  const from = routePage.locator('.from select')
  assert.equal(await from.inputValue(), 'live')
  assert.match(await routePage.locator('.route-hint').innerText(), /first floor/i)
  await routePage.context().setGeolocation({ latitude: 19.076, longitude: 72.8777, accuracy: 10 })
  await routePage.getByText(/outside the resort/).waitFor()
  await pressRoute('Cancel')
  await routePage.getByText(/Choose a new starting point/).waitFor()
  assert.equal(await from.inputValue(), '')
  assert.equal(await routePage.locator('.walk').count(), 0)
  await from.selectOption('gate')
  await routePage.locator('.walk').waitFor()
  assert.deepEqual(errors, [])
  await routePage.close()
  console.log('Floor instructions and route pause after leaving the resort OK')
  const q = await browser.newPage({ ...options, deviceScaleFactor: 1 })
  q.on('pageerror', (e) => errors.push(e.message))
  const requests = []
  q.on('request', (request) => requests.push(new URL(request.url()).pathname))
  await q.addInitScript(() => {
    // Block the offscreen route too. WorkerNavigator has a separate GPU.
    HTMLCanvasElement.prototype.transferControlToOffscreen = undefined
    Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true })
    const get = HTMLCanvasElement.prototype.getContext
    window.restoreGraphics = () => {
      delete navigator.gpu
      HTMLCanvasElement.prototype.getContext = get
    }
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type.startsWith('webgl')) return null
      return get.call(this, type, ...args)
    }
  })
  await q.goto(url)
  await q.getByRole('button', { name: 'Retry 3D map' }).waitFor()
  assert.equal(await q.locator('.model, .pin, .path, .locate, .north').count(), 0)
  assert.ok(!requests.some((path) => /^\/flight\/(royal|overhead)-/.test(path)))
  await q.setViewportSize({ width: 700, height: 320 })
  assert.ok(
    await q.locator('.map-retry').evaluate((el) => el.scrollHeight <= el.clientHeight),
    'Retry is accessible without scrolling on a landscape phone',
  )
  await q.setViewportSize(options.viewport)
  const press = (name) => q.getByRole('button', { name, exact: true }).tap()
  await press('Search the resort')
  await q.locator('[data-search-focus]').fill('Amangiri Bagh')
  await q.locator('.result .item').first().tap()
  await q.locator('.detail h2').filter({ hasText: 'Amangiri Bagh' }).waitFor()
  assert.equal(await q.getByRole('button', { name: 'View route' }).count(), 0)
  await q.evaluate(() => window.restoreGraphics())
  await press('Retry 3D map')
  await q.locator('.model.loaded canvas.world[data-renderer]').waitFor()
  await q.getByRole('button', { name: 'Amangiri Bagh', exact: true }).waitFor()
  await press('View route')
  await q.locator('.detail select').selectOption('gate')
  await q.waitForFunction(() => {
    const card = document.querySelector('.detail').getBoundingClientRect()
    const tabs = document.querySelector('.wedding-dock').getBoundingClientRect()
    const ends = Array.from(document.querySelectorAll('.path circle'))
    return (
      card.bottom < tabs.top &&
      ends.length === 2 &&
      ends.every((el) => {
        const rect = el.getBoundingClientRect()
        return rect.top > 0 && rect.bottom < card.top
      })
    )
  })
  await q.locator('.wedding-dock').getByRole('button', { name: 'Explore' }).tap()
  await q.locator('.detail').waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log('3D failure, venue search, retry and restored 3D directions OK')
} finally {
  await browser.close()
}
