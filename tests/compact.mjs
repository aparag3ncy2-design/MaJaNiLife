import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
const engine = process.env.RENDERER === 'webgl' ? chromium : webkit
const browser = await engine.launch(
  engine === webkit
    ? { executablePath: process.env.WEBKIT }
    : { executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] },
)
try {
  const p = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  })
  const tap = (name) => p.getByRole('button', { name, exact: true }).first().tap()
  const shot = (name) =>
    p.screenshot({ path: '/private/tmp/royal-' + engine.name() + '-' + name + '.png' })
  await p.goto(new URL('#map', process.env.PREVIEW_URL || 'http://127.0.0.1:4173').href)
  await p.locator('.model.loaded').waitFor()
  await tap('Infinity Pool')
  await tap('View route')
  await p.locator('select').selectOption('gate')
  await p.waitForTimeout(1350)
  await shot('route')
  await p.waitForFunction(
    () => Number(document.querySelector('.path circle').getAttribute('cy')) >= 83,
    {},
    { timeout: 4500 },
  )
  await shot('fit')
  console.log('fitted', await p.locator('.path circle').first().getAttribute('cy'))
  await tap('End route')
  await tap('Close place')
  assert.equal(await p.getByRole('button', { name: 'Map layers' }).count(), 0)
  for (const width of [320, 390]) {
    await p.setViewportSize({ width, height: width === 320 ? 568 : 844 })
    await p.waitForTimeout(350)
    const tools = p.getByRole('complementary', { name: 'Map tools' })
    const download = await tools.getByRole('button', { name: 'Save map offline' }).boundingBox()
    const search = tools.getByRole('button', { name: 'Search the resort' })
    const icon = await search.boundingBox()
    assert.equal(await search.textContent(), '')
    assert.ok(icon.width === icon.height && icon.width >= 44)
    assert.equal(icon.x, download.x)
    assert.ok(icon.y > download.y + download.height && icon.x > width / 2)
    await search.tap()
    const input = p.getByRole('textbox', { name: 'Search places' })
    await input.waitFor()
    assert.ok(await input.evaluate((el) => el === document.activeElement))
    await tap('Close')
    const tour = await p.getByRole('button', { name: 'Resort tour' }).boundingBox()
    const gps = await p.getByRole('button', { name: 'Locate me' }).boundingBox()
    assert.ok(tour.width >= 44 && tour.height >= 44)
    assert.ok(tour.x + tour.width <= gps.x && gps.x + gps.width <= width)
    await tap('Resort tour')
    const sheet = p.getByRole('dialog', { name: 'Resort tour' })
    await sheet.getByRole('button', { name: 'Play resort film' }).waitFor()
    assert.equal(await sheet.getByRole('switch').count(), 0)
    await shot('tour' + width)
    await tap('Close')
  }
  console.log('Compact map search, resort tour and location controls clear')
} finally {
  await browser.close()
}
