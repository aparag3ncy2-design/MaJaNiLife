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
  const aligned = () =>
    page.waitForFunction(() => {
      const dot = document.querySelector('.you[data-guided]')?.getBoundingClientRect()
      const arrow = document.querySelector('.route-arrow').getBoundingClientRect()
      return (
        dot &&
        arrow.width &&
        Math.hypot(
          dot.left + dot.width / 2 - arrow.left - arrow.width / 2,
          dot.top + dot.height / 2 - arrow.top - arrow.height / 2,
        ) < 1
      )
    })
  await page.goto(url)
  await page.locator('.model.loaded').waitFor()
  await tap('Locate me')
  await tap('Use my location')
  await marker.waitFor()
  await arrow.waitFor({ state: 'hidden' })
  await tap('Search the resort')
  await page.locator('[data-search-focus]').fill('Infinity Pool')
  await page.locator('.result .item').first().tap()
  await tap('View route')
  await aligned()
  assert.equal(await page.locator('.from select').inputValue(), 'live')
  await page.context().setGeolocation(position(712, 341))
  await page.waitForFunction(() => document.querySelector('.route-solid').getTotalLength() > 40)
  await aligned()
  const drawing = await page.evaluate(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector))
    return ['.route-solid', '.route-ahead', '.route-ring ellipse'].map((selector) => [
      style(selector).stroke,
      style(selector).strokeDasharray,
      parseFloat(style(selector).strokeWidth),
    ])
  })
  assert.ok(drawing.every(([stroke]) => stroke === 'rgb(255, 255, 255)'))
  assert.equal(drawing[0][1], 'none')
  assert.ok(drawing.slice(1).every(([, dash]) => dash !== 'none'))
  assert.ok(drawing[2][2] < drawing[1][2])
  const direction = await arrow.evaluate((el) => getComputedStyle(el).transform)
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(
    (prev) => getComputedStyle(document.querySelector('.route-arrow')).transform !== prev,
    direction,
  )
  await aligned()
  await page.context().setGeolocation(position(530, 410))
  await page.locator('.you:not([data-guided]) .marker-symbol').waitFor()
  await arrow.waitFor()
  await page.locator('.from select').selectOption('gate')
  await page.waitForFunction(() => {
    const length = (selector) => document.querySelector(selector).getTotalLength()
    return length('.route-solid') > 100 && length('.route-ahead') > 100
  })
  await tap('End route')
  await arrow.waitFor({ state: 'hidden' })
  await marker.locator('.marker-symbol').waitFor()
  assert.deepEqual(errors, [])
  console.log(engine.name(), 'live route, rotation, off-path fix, preview, and exit OK')
} finally {
  await browser.close()
}
