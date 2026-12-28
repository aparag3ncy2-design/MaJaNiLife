import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'

// Real browser geolocation events, on and off the driveway. No special map mode.
const position = (x, y) => ({
  longitude: ((x / 256 + 369408) * 360) / 524288 - 180,
  latitude:
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y / 256 + 225331)) / 524288))) * 180) / Math.PI,
  accuracy: 3,
})
const url = new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173/').href
const engine = process.env.RENDERER === 'webgl' ? chromium : webkit
const browser = await engine.launch({
  executablePath: process.env[engine.name().toUpperCase()],
  args: engine === chromium ? ['--enable-unsafe-swiftshader'] : [],
})
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    permissions: ['geolocation'],
    geolocation: position(556, 235),
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const tap = (name) => page.getByRole('button', { name, exact: true }).first().tap()
  const arrow = page.locator('.route-arrow')
  const marker = page.locator('.you')
  const shot = async (name) => {
    if (process.env.SHOTS) {
      await page.waitForTimeout(600)
      await page.screenshot({ path: process.env.SHOTS + '/' + engine.name() + '-' + name + '.png' })
    }
  }
  const noRoute = async () => {
    assert.equal(await page.locator('.path:visible,.route-ring,.uncertainty,.route-guide').count(), 0)
    await page.waitForFunction(() => !document.querySelector('.path path[d]'))
  }
  const checkRoute = async (live) => {
    await page.waitForFunction((live) => {
      const path = document.querySelector('#ground-route')
      const link = document.querySelector('.route-approach')
      if (!(path.getTotalLength() > 5) || live !== link.hasAttribute('d')) return false
      const [start, end] = document.querySelectorAll('.path circle')
      const at = el => ({ x: el.cx.baseVal.value, y: el.cy.baseVal.value })
      const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1
      if (!close(at(end), path.getPointAtLength(path.getTotalLength()))) return false
      const first = path.getPointAtLength(0)
      if (!live) return close(at(start), first)
      const box = document.querySelector('.you').getBoundingClientRect()
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      return close(center, at(start)) && close(center, link.getPointAtLength(0)) &&
        close(first, link.getPointAtLength(link.getTotalLength()))
    }, live)
  }
  page.setDefaultTimeout(16000)
  await page.goto(url)
  await page.locator('.model.loaded').waitFor()
  await marker.waitFor()
  await noRoute()
  // No course is available at rest. Never display an arbitrary north arrow.
  await marker.locator('.marker-core').waitFor()
  await page.evaluate(() => {
    const event = new Event('deviceorientation')
    Object.assign(event, { alpha: 80, absolute: false })
    window.dispatchEvent(event)
  })
  assert.equal(await arrow.isVisible(), false)
  await page.evaluate(() => {
    const event = new Event('deviceorientation')
    Object.assign(event, { webkitCompassHeading: 90, webkitCompassAccuracy: 5 })
    window.dispatchEvent(event)
  })
  await arrow.waitFor()
  assert.equal(await arrow.locator('path').getAttribute('fill'), 'white')
  const direction = await arrow.evaluate((el) => getComputedStyle(el).transform)
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(
    (prev) => getComputedStyle(document.querySelector('.route-arrow')).transform !== prev,
    direction,
  )
  await page.context().setGeolocation(position(566, 235))
  await page.locator('.you[data-moving="true"][data-bearing]').waitFor()
  await noRoute()
  await shot('walking')
  await tap('Search the resort')
  await page.locator('[data-search-focus]').fill('Infinity Pool')
  await page.locator('.result .item').first().tap()
  await noRoute()
  await tap('View route')
  await checkRoute(true)
  assert.equal(await page.locator('.from select').inputValue(), 'live')
  await page.context().setGeolocation(position(712, 341))
  await checkRoute(true)
  await page.context().setGeolocation(position(530, 410))
  await page.waitForFunction(() => document.querySelector('.route-approach').getTotalLength() > 8)
  await checkRoute(true)
  await arrow.waitFor()
  await shot('route')
  await page.locator('.from select').selectOption('gate')
  await checkRoute(false)
  await page.context().setGeolocation(position(535, 410))
  assert.equal(await page.locator('.from select').inputValue(), 'gate')
  await checkRoute(false)
  await tap('End route')
  await noRoute()
  await tap('Close place')
  await tap('Recenter on my location')
  await marker.waitFor()
  await noRoute()
  await tap('Home')
  await marker.waitFor({state:'detached'})
  assert.deepEqual(errors, [])
  console.log(engine.name(), 'granted GPS, compass, walking, live and manual path endpoints, end and exit OK')
} finally {
  await browser.close()
}
