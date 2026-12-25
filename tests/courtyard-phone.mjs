// Match the reported phone angle through normal pan, twist and pinch input.
import { webkit, chromium } from 'playwright'
import assert from 'node:assert/strict'
import { overview, perspective } from '../src/flight/projection.ts'
import { world } from '../src/flight/registration.ts'
const gl = process.env.RENDERER === 'webgl'
const browser = await (gl ? chromium : webkit).launch({
  executablePath: gl ? process.env.CHROMIUM : process.env.WEBKIT,
  args: gl ? ['--enable-unsafe-swiftshader'] : [],
})
const url = new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173').href
const w = 360,
  h = 682
const [x, z] = world([536, 997])
const view = { w, h, fov: 57, offsetX: 0, offsetY: 0 }
const focus = perspective(view, overview(view))(x + 6.35, z + 1.01)
try {
  const page = await browser.newPage({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const night of [false, true]) {
    const phase = night ? 'night' : 'day'
    await page.clock.setFixedTime(new Date(night ? '2027-02-15T15:30:00Z' : '2027-02-15T06:00:00Z'))
    await page.goto(url)
    await page.locator('.' + phase + ' .model.loaded canvas[data-renderer]').waitFor()
    await page.evaluate(async ({ x, y }) => {
      const surface = document.querySelector('.terrain.model')
      const point = (type, id, clientX, clientY) =>
        surface.dispatchEvent(
          new PointerEvent('pointer' + type, {
            bubbles: true,
            pointerType: 'touch',
            pointerId: id,
            clientX,
            clientY,
          }),
        )
      const next = () => new Promise(requestAnimationFrame)
      const midX = innerWidth / 2,
        midY = innerHeight / 2
      point('down', 1, x, y)
      point('move', 1, midX, midY)
      point('up', 1, midX, midY)
      await next()
      for (const turn of [-70, 0]) {
        const a = (turn * Math.PI) / 180
        for (const id of [1, 2]) point('down', id, midX + (id === 1 ? -38 : 38), midY)
        for (const type of ['move', 'up']) {
          for (const id of [1, 2]) {
            const r = id === 1 ? -124 : 124
            point(type, id, midX + Math.cos(a) * r, midY + Math.sin(a) * r)
          }
          await next()
        }
      }
      await next()
    }, focus)
    await page.waitForTimeout(850)
    const heading = await page
      .locator('.north')
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).b)
    assert.ok(Math.abs(heading) > 0.95, 'Rotation should match the west-facing courtyard')
    await page.screenshot({ path: '/private/tmp/rr-zoom-' + (gl ? 'gl-' : '') + phase + '.png' })
    console.log(
      phase,
      await page.locator('canvas.world').getAttribute('data-renderer'),
      'pan, twist, zoom OK',
    )
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
