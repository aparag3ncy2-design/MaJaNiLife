import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
const isWebKit = !!process.env.WEBKIT && process.env.RENDERER !== 'webgl'
const browser = await (isWebKit ? webkit : chromium).launch({
  executablePath: isWebKit ? process.env.WEBKIT : process.env.CHROMIUM,
  args: isWebKit ? [] : ['--enable-unsafe-swiftshader'],
})
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce',
    geolocation: { latitude: 24.4941136, longitude: 73.654232, accuracy: 6 },
    permissions: ['geolocation'],
  })
  const p = await context.newPage()
  const errors = []
  p.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  p.on('console', (e) => {
    if (['error', 'warning'].includes(e.type())) console.log(e.text().slice(0, 250))
  })
  await p.clock.setFixedTime(new Date('2026-12-16T06:45:00Z'))
  await p.addInitScript(() => {
    localStorage.setItem('royal.theme', 'Night')
    localStorage.setItem('guide.motion', 'off')
    // Exercise manual location after declining it during setup.
    localStorage.setItem('royal.setup.v1', 'done')
    localStorage.setItem('royal.setup.v1.safari', 'done')
  })
  p.setDefaultTimeout(26000)
  const tap = (name) => p.getByRole('button', { name, exact: true }).first().tap()
  const shot = async (name) => {
    await p.waitForTimeout(process.env.MOTION ? 1180 : 320)
    await p.screenshot({
      path: '/private/tmp/royal-m' + (isWebKit ? 'wk' : 'gl') + '-' + name + '.png',
    })
    console.log('saved', name)
  }
  const ready = (theme) => p.locator('.' + theme + ' .model.loaded .world[data-renderer]').waitFor()
  const coords = (id) => p.getByRole('button', { name: id, exact: true }).boundingBox()
  await p.goto(new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173').href)
  await ready('day')
  assert.equal(await p.locator('html').getAttribute('data-opening'), 'day')
  assert.equal(await p.locator('.scene.still').count(), 0)
  console.log(
    'first draw',
    await p.locator('.world').getAttribute('data-renderer'),
    await p.evaluate(() => Math.round(performance.now())),
  )
  assert.equal(await p.getByText(/flyover/i).count(), 0)
  await shot('day')
  const heading = () =>
    p
      .locator('.north')
      .evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).b * 100))
  assert.notEqual(await heading(), 0)
  for (const name of ['Reset map, north up', 'Search the resort', 'Resort tour', 'Locate me']) {
    await p.getByRole('button', { name, exact: true }).waitFor()
  }
  for (const name of ['Events', 'Explore', 'MJ Mart', 'My Stay']) {
    await p.locator('.wedding-dock').getByRole('button', { name, exact: true }).waitFor()
  }
  await p.getByRole('button', { name: 'Imperial Hall', exact: true }).waitFor()
  const pinPositions = () =>
    p.locator('.pin').evaluateAll((pins) => pins.map((pin) => pin.style.transform))
  const initial = await pinPositions()
  await p.keyboard.press('ArrowRight')
  await shot('turn')
  const rotated = await pinPositions()
  assert.notDeepEqual(rotated, initial, 'ArrowRight should rotate the map')
  await p.keyboard.press('t')
  await shot('tilt')
  assert.notDeepEqual(await pinPositions(), rotated, 't should tilt the map')
  await tap('Reset map, north up')
  await p.waitForTimeout(process.env.MOTION ? 940 : 120)
  assert.equal(await heading(), 0, 'the compass should restore north')
  await tap('Infinity Pool')
  await shot('pool')
  await tap('View route')
  await p.locator('.from select').selectOption('reception')
  await shot('route')
  assert.equal(await p.locator('.pin:visible').count(), 0, 'keep route endpoints clear')
  await tap('End route')
  await tap('Close place')
  await p.clock.setFixedTime(new Date('2026-12-16T16:45:00Z'))
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await ready('night')
  await shot('night')
  await tap('Locate me')
  await tap('Use my location')
  await p.getByRole('button', { name: 'Your live location' }).waitFor()
  await shot('gps')
  const here = await coords('Your live location')
  assert.ok(Math.abs(here.x + here.width / 2 - 195) < 6, 'live fix should be centered')
  await p.keyboard.press('ArrowLeft')
  await shot('gps-turn')
  await context.setGeolocation({ latitude: 24.4924038, longitude: 73.653819, accuracy: 11 })
  await p.locator('.accuracy:has-text("11 m")').waitFor()
  await shot('moved')
  await tap('Search the resort')
  await p.locator('.item').filter({ hasText: 'Reception' }).first().tap()
  await tap('View route')
  await shot('walk')
  await tap('End route')
  await tap('Close place')
  await p.setViewportSize({ width: 320, height: 568 })
  await shot('small')
  await p.setViewportSize({ width: 339, height: 986 })
  await shot('narrow')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
