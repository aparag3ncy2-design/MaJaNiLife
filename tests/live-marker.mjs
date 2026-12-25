import assert from 'node:assert/strict'
import { webkit } from 'playwright'

const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
const east = (metres, accuracy = 3) => ({
  latitude: 24.4941136,
  longitude: 73.654232 + metres / 101300,
  accuracy,
})
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
try {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'no-preference',
    permissions: ['geolocation'],
    geolocation: east(0),
  })
  const page = await context.newPage()
  await page.addInitScript(() => localStorage.setItem('royal.marker', 'Compass'))
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const tap = (name) => page.getByRole('button', { name, exact: true }).first().tap()
  const dot = page.getByRole('button', { name: 'Your live location', exact: true })
  async function checkLocationSheet() {
    const sheet = page.getByRole('dialog', { name: 'My location' })
    await sheet.waitFor()
    assert.equal(await sheet.getByRole('radio').count(), 0)
    assert.doesNotMatch(await sheet.innerText(), /Location marker|Beacon|Compass|Trail/i)
  }
  const centred = () =>
    page.waitForFunction(() => {
      const rect = document.querySelector('.you')?.getBoundingClientRect()
      return rect && Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 2
    })
  await page.goto(new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173/').href)
  await page.locator('.model.loaded .world[data-renderer]').waitFor()
  await tap('Locate me')
  await checkLocationSheet()
  await tap('Use my location')
  await dot.waitFor()
  const fill = await dot.locator('.marker-core').evaluate((el) => getComputedStyle(el).backgroundImage)
  assert.match(fill, /rgb\(8,? 110,? 255\)|#086eff/i, 'old preferences must keep the blue beacon')
  await centred()
  await page.waitForTimeout(300)
  // Free the camera so the dot moves across the screen as the guest walks.
  await page.mouse.move(82, 345)
  await page.mouse.down()
  await page.mouse.move(134, 345, { steps: 8 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(300)

  async function observe(location) {
    // Record each rendered frame, including short-lived intermediate positions
    // that polling from the test process would miss on a fast phone.
    await dot.evaluate((el) => {
      window.framesOfWalk = new Promise((resolve) => {
        const frames = []
        const start = performance.now()
        function record() {
          const { x, y, width, height } = el.getBoundingClientRect()
          const bearing = parseFloat(getComputedStyle(el).getPropertyValue('--bearing'))
          frames.push({ x: x + width / 2, y: y + height / 2, bearing })
          if (performance.now() - start < 1400) requestAnimationFrame(record)
          else resolve(frames)
        }
        record()
      })
    })
    await context.setGeolocation(location)
    return page.evaluate(() => window.framesOfWalk)
  }
  const jitter = await observe(east(0.2, 4))
  await page.getByText('GPS ±4 m').waitFor()
  assert.ok(jitter[0].x > 225, 'pan must disengage follow')
  assert.ok(jitter.every((p) => distance(p, jitter[0]) < 0.5), 'stationary GPS noise moved the dot')

  async function step(metres, vertical, reduced = false) {
    const frames = await observe(east(metres))
    const a = frames[0]
    const b = frames.at(-1)
    const dx = b.x - a.x
    const dy = b.y - a.y
    assert.ok(dx > 10 && dy * vertical > 4, 'eastward steps must follow the rotated ground')
    const between = frames.filter((p) => distance(p, a) > 1 && distance(p, b) > 1)
    if (reduced) {
      assert.equal(between.length, 0, 'reduced motion should snap to the next fix')
      return
    }
    assert.ok(between.length >= 2, 'a walking fix must glide through intermediate positions')
    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
    assert.ok(
      between.some((p) => Math.abs(((p.bearing - angle + 540) % 360) - 180) < 12),
      'direction indicator should align with the projected walk',
    )
  }
  await step(4, -1)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(750)
  await step(8, 1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await step(12, 1, true)
  await tap('Recenter on my location')
  await centred()
  const follow = await observe(east(16, 4))
  await page.getByText('GPS ±4 m').waitFor()
  assert.ok(Math.abs(follow.at(-1).x - 196.5) < 2, 'follow should remain centred at the next fix')
  await tap('Your live location')
  await checkLocationSheet()
  await tap('Stop location')
  await context.setGeolocation(east(20))
  await page.waitForTimeout(200)
  await page.getByRole('button', { name: 'Locate me', exact: true }).waitFor()
  assert.equal(await dot.count(), 0, 'a position update after stopping must not restore the marker')
  assert.deepEqual(errors, [])
  console.log('GPS noise, free pan, walking, rotation, reduced motion, follow and stop OK')
} finally {
  await browser.close()
}
