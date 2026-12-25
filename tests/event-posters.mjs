import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

const folder = mkdtempSync(join(tmpdir(), 'mj-posters-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'test.db')
const server = await preview({
  preview: { host: '127.0.0.1', port: 5427 },
  build: { outDir: process.env.TEST_DIST || 'dist' },
  logLevel: 'error',
})
const button = (root, name) => root.getByRole('button', { name, exact: true })

// Begin on the actual visible poster. Synthetic pointer events miss native scroll
// cancellation and the compatibility click that can accidentally open a dialog.
async function swipeLeft(page, poster) {
  const session = await page.context().newCDPSession(page)
  const { x, y, width, height } = await poster.boundingBox()
  const touch = (type, fraction) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: fraction ? [{ x: x + width * fraction, y: y + height / 2 }] : [],
    })
  try {
    await touch('touchStart', 0.8)
    for (const position of [0.72, 0.55, 0.4, 0.2]) await touch('touchMove', position)
    await touch('touchEnd')
  } finally {
    await session.detach()
  }
}

async function check(engine, width, height) {
  const mobile = width < 620
  const browser = await engine.launch({
    executablePath: engine === chromium ? process.env.CHROMIUM : process.env.WEBKIT,
  })
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
      timezoneId: 'Asia/Kolkata',
      reducedMotion: 'no-preference',
    })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const press = (control) => (mobile ? control.tap() : control.click())
    // WebKit can auto-scroll the parent pane on locator.tap(). Tap controls
    // where guests actually see them to verify the initial swipe and date bar.
    async function pressInPlace(control) {
      const { x, y, width, height } = await control.boundingBox()
      if (mobile) await page.touchscreen.tap(x + width / 2, y + height / 2)
      else await page.mouse.click(x + width / 2, y + height / 2)
    }
    const planner = page.getByRole('dialog', { name: 'Wedding itinerary' })
    const stage = (day) => planner.getByRole('group', { name: day + ' February invitations' })
    const first = stage(15)
    const second = stage(16)
    const scroll = () => planner.locator('.sheet-content').evaluate((pane) => pane.scrollTop)
    const motion = (locator) => locator.evaluate((el) => getComputedStyle(el).animationName)
    async function selected(deck, id, title) {
      const art = deck.locator('[data-centre][data-poster="' + id + '"] img')
      await art.evaluate((img) => img.decode())
      assert.equal(await art.getAttribute('src'), '/wardrobe/' + id + '-preview.webp')
      assert.equal(await deck.locator('.poster-caption strong').innerText(), title)
      assert.equal(await button(deck, 'Show ' + title).getAttribute('aria-pressed'), 'true')
      assert.equal(await deck.locator('.poster-dots [aria-pressed=true]').count(), 1)
    }
    async function jump(day) {
      const name = day + ' February'
      const date = button(planner, name)
      await pressInPlace(date)
      await page.waitForFunction((label) => {
        const bar = document.querySelector('.dates')
        const section = document.querySelector('.celebration-day[aria-label="' + label + '"]')
        return Math.abs(section.getBoundingClientRect().top - bar.getBoundingClientRect().bottom) <= 1
      }, name)
      assert.equal(await date.getAttribute('aria-pressed'), 'true')
    }

    await page.clock.setFixedTime(new Date('2027-02-15T03:00:00Z'))
    await page.goto(server.resolvedUrls.local[0] + '#events')
    await selected(first, 'haldi', 'Fiesta de Haldi')
    await page.evaluate(() => document.fonts.ready)
    const before = await scroll()
    if (mobile && engine === chromium) {
      await swipeLeft(page, button(first, 'Open Fiesta de Haldi'))
    } else {
      await pressInPlace(button(first, 'Next invitation'))
    }
    await selected(first, 'sangeet', 'Aaina-e-Ishq')
    assert.equal(await page.locator('dialog:modal').count(), 0)
    assert.ok(Math.abs((await scroll()) - before) <= 1)
    assert.notEqual(await motion(first.locator('[data-centre] img')), 'none')

    await press(button(first, 'Event details'))
    const details = page.getByRole('dialog', { name: 'Aaina-e-Ishq', exact: true })
    await button(details, 'Aravali Lawns').waitFor()
    assert.notEqual(await motion(details.locator('.sheet')), 'none')
    await page.goBack()
    await details.waitFor({ state: 'hidden' })
    await selected(first, 'sangeet', 'Aaina-e-Ishq')
    await press(button(first, 'Dress code'))
    const looks = page.getByRole('dialog', { name: 'Outfit ideas' })
    await button(looks, 'Enlarge Aaina-e-Ishq').waitFor()
    await page.goBack()
    await looks.waitFor({ state: 'hidden' })
    await selected(first, 'sangeet', 'Aaina-e-Ishq')

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await jump(16)
    await selected(second, 'mahima-baraat', 'Mahima Ki Baraat')
    await press(button(second, 'Previous invitation'))
    await selected(second, 'after-after-party', 'Bas Ab So Jao')
    await press(button(second, 'Next invitation'))
    await selected(second, 'mahima-baraat', 'Mahima Ki Baraat')
    await press(button(second, 'Show The Ever After'))
    await selected(second, 'pheras', 'The Ever After')
    assert.equal(await motion(second.locator('[data-centre] img')), 'none')
    assert.equal(await second.locator('[data-centre]').evaluate((el) => el.getAnimations().length), 0)
    await press(button(second, 'Open The Ever After'))
    const ceremony = page.getByRole('dialog', { name: 'The Ever After', exact: true })
    assert.equal(await motion(ceremony.locator('.sheet')), 'none')
    await press(button(ceremony, 'Close'))
    await ceremony.waitFor({ state: 'hidden' })
    await jump(17)
    assert.equal(await stage(17).count(), 0)
    await jump(15)
    await selected(first, 'sangeet', 'Aaina-e-Ishq')
    await jump(16)
    await selected(second, 'pheras', 'The Ever After')
    assert.deepEqual(errors, [])
    console.log(engine.name(), width, 'poster navigation, overlays, return and motion passed')
  } finally {
    await browser.close()
  }
}

try {
  await check(chromium, 390, 844)
  await check(webkit, 320, 568)
  await check(chromium, 1366, 850)
} finally {
  await server.close()
  rmSync(folder, { recursive: true, force: true })
}
