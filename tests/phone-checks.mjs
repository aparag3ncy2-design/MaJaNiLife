import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:5173'
const chromiumPath = process.env.CHROMIUM
const launch = {
  ...(chromiumPath ? { executablePath: chromiumPath } : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader'],
}
const phone = {
  isMobile: true,
  hasTouch: true,
  timezoneId: 'America/Los_Angeles',
  viewport: { width: 390, height: 844 },
}
async function checks(engine, options) {
  const browser = await engine.launch(options)
  try {
    const guest = await browser.newContext(phone)
    const p = await guest.newPage()
    p.setDefaultTimeout(28000)
    const tap = (label) => p.getByRole('button', { name: label, exact: true }).first().tap()
    const shot = (name) => p.screenshot({ path: '/private/tmp/royal-' + name + '.png' })
    await p.clock.setFixedTime(new Date('2026-12-16T06:45:00Z'))
    await p.goto(new URL('#map', url).href)
    await p.locator('.day .model.loaded').first().waitFor()
    await p.evaluate(() => document.fonts.ready)
    await p.waitForTimeout(1500)
    await shot(engine.name() + '-main')
    await tap('Aravali Lawn')
    await tap('Save Aravali Lawn')
    await tap('Close place')
    await tap('Search the resort')
    const thumbnails = p.locator('.result .item img')
    await thumbnails.evaluateAll((images) =>
      Promise.all(
        images.map((image) => {
          image.loading = 'eager'
          return image.decode()
        }),
      ),
    )
    await tap('Gardens')
    const views = await thumbnails.evaluateAll((images) => images.map((image) => image.src))
    assert.ok(views.length >= 5)
    assert.equal(new Set(views).size, views.length, 'Give every garden its own view')
    await tap('Halls')
    assert.equal(await p.locator('.item').count(), 4)
    await tap('Close')
    await p.clock.setFixedTime(new Date('2026-12-16T16:45:00Z'))
    await p.reload()
    await p.locator('.night .model.loaded').first().waitFor()
    await tap('Search the resort')
    await tap('Saved')
    assert.equal(await p.locator('.item').count(), 1)
    await tap('Close')
    await p.waitForTimeout(1500)
    await shot(engine.name() + '-night')
    console.log(engine.name(), 'day, night, filters, taps, bookmarks OK')
    const other = await browser.newContext({ ...phone, permissions: [] })
    const q = await other.newPage()
    q.setDefaultTimeout(25000)
    await q.goto(new URL('#map', url).href)
    const tap2 = (name) => q.getByRole('button', { name, exact: true }).first().tap()
    await tap2('Search the resort')
    await tap2('Saved')
    await q.getByText('No saved places yet').waitFor()
    await tap2('Close')
    await tap2('Locate me')
    await tap2('Use my location')
    await q.getByText(/Location is off/).waitFor()
    assert.equal(await q.locator('.you').count(), 0)
    console.log(engine.name(), 'separate guest and blocked GPS OK')
    await other.close()
    if (engine === chromium) {
      const session = await guest.newCDPSession(p)
      const touch = (type, touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints })
      const positions = (n) => [
        { x: 180 - n, y: 430, id: 1 },
        { x: 220 + n, y: 430, id: 2 },
      ]
      const transform = () => p.locator('.pin[aria-label="Aravali Lawn"]').getAttribute('style')
      const before = await transform()
      await touch('touchStart', positions(0))
      for (const n of [10, 24, 38]) await touch('touchMove', positions(n))
      await touch('touchEnd', [])
      await p.waitForTimeout(300)
      assert.notEqual(await transform(), before)
      await tap('Reset map, north up')
      await p.waitForTimeout(1450)
      await p.setViewportSize({ width: 320, height: 568 })
      await p.waitForTimeout(1450)
      await tap('Infinity Pool')
      await tap('View route')
      await p.locator('select').selectOption('gate')
      await p.waitForTimeout(1250)
      await shot('short-route')
      const weak = await browser.newContext({
        ...phone,
        permissions: ['geolocation'],
        geolocation: { latitude: 24.494, longitude: 73.654, accuracy: 240 },
      })
      const r = await weak.newPage()
      await r.clock.install()
      await r.goto(new URL('#map', url).href)
      await r.getByRole('button', { name: 'Locate me' }).tap()
      await r.getByRole('button', { name: 'Use my location' }).tap()
      await r.waitForTimeout(500)
      await r.clock.fastForward(21000)
      await r.getByText(/GPS accuracy is low/).waitFor({ timeout: 3000 })
      assert.equal(await r.locator('.you').count(), 0)
      console.log('Pinch, short route and weak GPS checks OK')
    }
  } finally {
    await browser.close()
  }
}
await checks(chromium, launch)
if (process.env.WEBKIT) await checks(webkit, { executablePath: process.env.WEBKIT })
