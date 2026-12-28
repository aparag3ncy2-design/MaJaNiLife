// Run against a production build. Shut down the origin to exercise the
// service worker in both mobile WebKit and Chromium.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { serveBuild } from './asset-server.mjs'

const { CHROMIUM, WEBKIT, RENDERER } = process.env
const browser = await (RENDERER === 'webkit'
  ? webkit.launch({ executablePath: WEBKIT })
  : chromium.launch({ executablePath: CHROMIUM, args: ['--enable-unsafe-swiftshader'] }))
const { server, url } = await serveBuild(process.argv[2] || 'dist', 0)
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  await page.goto(url + '#map')
  await button('Save map offline').tap()
  await button('Map saved offline').waitFor()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const saved = await page.evaluate(async () => {
    const cache = await caches.open('mj-property-map-v1')
    return (await cache.keys()).map((request) => new URL(request.url).pathname)
  })
  assert.ok(saved.includes('/'))
  for (const icon of ['majanilife.svg', 'icon-32.png', 'icon-180.png', 'icon-192.png', 'icon-512.png'])
    assert.ok(saved.includes('/' + icon), icon)
  assert.ok(saved.some((key) => /^\/assets\/blair-medium-[\w-]+\.(woff2|ttf)$/.test(key)))
  assert.ok(saved.some((key) => /^\/assets\/inter-latin-[\w-]+\.woff2$/.test(key)))
  for (const theme of ['day', 'night']) assert.ok(saved.includes('/flight/first-' + theme + '.webp'))
  for (const name of ['blockAEntry', 'blockBEntry', 'amphitheatre', 'necklace'])
    assert.ok(saved.includes('/guide/' + name + '.webp'), name)
  assert.ok(!saved.includes('/guide/kids.webp'))
  assert.ok(!saved.some((key) => /^\/flight\/(royal|overhead)-/.test(key)))
  for (const name of ['aravalli-sky', 'scrub', 'neem']) {
    assert.ok(saved.includes('/flight/' + name + '-small.webp'))
    assert.ok(saved.includes('/flight/' + name + '.webp'))
  }
  assert.ok(saved.some((key) => key.startsWith('/assets/world.worker-')))
  assert.ok(saved.every((key) => !/^\/(?:api|service|assets\/(?:Walk|Admin|GuestShop)-)/.test(key)))
  await new Promise((resolve) => server.close(resolve))
  // The origin is shut down. WebKit's network emulation can also disable
  // service worker navigations, so signal the offline state separately there.
  if (RENDERER === 'webkit')
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { value: false }))
  else await page.context().setOffline(true)
  await page.evaluate(() => history.replaceState(null, '', '/'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await button('Open resort map').waitFor()
  assert.equal(await page.locator('.world').count(), 0, 'offline launch opens Home')
  await button('Open resort map').tap()
  await page.locator('.model.loaded .world[data-renderer]').waitFor()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.model.loaded .world[data-renderer]').waitFor()
  await button('Map saved offline').waitFor()
  await button('Rooms & Suites').waitFor()
  for (const width of [390, 320, 430]) {
    const transform = await button('Reception').evaluate((el) => el.style.transform)
    const previousWidth = page.viewportSize().width
    await page.setViewportSize({ width, height: width === 320 ? 608 : 844 })
    if (width !== previousWidth)
      await page.waitForFunction(
        (previous) =>
          document.querySelector('.pin[aria-label="Reception"]').style.transform !== previous,
        transform,
      )
    const labels = await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return [...document.querySelectorAll('.pin-label')]
        .filter((el) => getComputedStyle(el).visibility === 'visible')
        .map((el) => {
          const { left, right, top, bottom } = el.getBoundingClientRect()
          return { left, right, top, bottom, font: getComputedStyle(el).fontFamily }
        })
    })
    assert.ok(labels.length >= 3)
    for (const pin of labels) {
      assert.match(pin.font, /Wedding Titles/)
      assert.ok(pin.left >= 0 && pin.right <= width)
      assert.ok(
        !labels.some(
          (other) =>
            other !== pin &&
            pin.left < other.right &&
            pin.right > other.left &&
            pin.top < other.bottom &&
            pin.bottom > other.top,
        ),
      )
    }
  }
  // The public plan works offline. No guest assignments are cached.
  await button('Room Number').tap()
  await page.locator('.room-prompt').waitFor()
  assert.equal(await page.locator('.room-pin').count(), 0)
  await page.getByRole('textbox', { name: 'Room number' }).fill('114')
  await button('Find room').tap()
  await button('Room 114').waitFor()
  await button('View route').tap()
  await page.locator('.from select').selectOption('gate')
  await page.locator('#ground-route[d^="M"]').waitFor({ state: 'attached' })
  assert.match(await page.locator('.room-detail').innerText(), /Room Block B · First floor/)
  await button('Venues').tap()
  for (const room of ['101', '314', '1111']) {
    await button('Search the resort').tap()
    await page.locator('[data-search-focus]').fill(room)
    await page.getByText('No matching places').waitFor()
    assert.equal(await page.locator('.result').count(), 0)
    await button('Close').tap()
  }
  await button('Search the resort').tap()
  await page.locator('[data-search-focus]').fill('toilet')
  await page.locator('.item').filter({ hasText: 'Washrooms' }).first().tap()
  await button('Reception for Washrooms').waitFor()
  await button('View route').tap()
  await page.locator('.from select').selectOption('rooms')
  await page.locator('#ground-route[d^="M"]').waitFor({ state: 'attached' })
  assert.match(await page.locator('.walk').textContent(), /\d+ min/)
  assert.deepEqual(errors, [])
  console.log('Offline 3D map, labels, search, room wing and estimated walking route passed')
} finally {
  if (server.listening) server.close()
  await browser.close()
}
