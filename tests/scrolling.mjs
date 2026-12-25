import { fillLogin } from './guest-login.mjs'
// Run after a build. Browser input drives the native scrollers on a disposable preview.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const folder = mkdtempSync(join(tmpdir(), 'rr-scroll-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'test.db')
let browser, server
try {
  server = await preview({
    preview: { host: '127.0.0.1', port: 5417 },
    build: { outDir: process.env.TEST_DIST || 'dist' },
    logLevel: 'error',
  })
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 760 },
      isMobile: true,
      hasTouch: true,
      reducedMotion,
    })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const input = await page.context().newCDPSession(page)
    const tap = (name) => page.getByRole('button', { name, exact: true }).tap()
    async function signIn(code) {
      await fillLogin(page, code)
      await tap('Sign in')
    }
    async function swipe(selector, ...controls) {
      const list = page.locator(selector)
      await list.waitFor()
      await page.evaluate(async () => {
        await document.fonts.ready
        const finite = document.getAnimations().filter((a) => a.effect.getTiming().iterations === 1)
        await Promise.allSettled(finite.map((a) => a.finished))
      })
      const { x, y, width, height } = await list.boundingBox()
      const top = (control) =>
        page.locator(control).evaluate((el) => el.getBoundingClientRect().top)
      const before = await Promise.all(controls.map(top))
      const touch = (type, fraction) =>
        input.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: fraction ? [{ x: x + width / 2, y: y + height * fraction }] : [],
        })
      // Wait out browser momentum so it cannot consume the next tap.
      const start = await list.evaluate((el) => {
        el.addEventListener('scrollend', () => (el.scrollFinished = true), { once: true })
        return el.scrollTop
      })
      await touch('touchStart', 0.8)
      for (const fraction of [0.74, 0.65, 0.54, 0.45, 0.39, 0.36, 0.35]) {
        await touch('touchMove', fraction)
        await page.evaluate(() => new Promise(requestAnimationFrame))
      }
      await touch('touchEnd')
      await page.waitForFunction((el) => el.scrollFinished, await list.elementHandle())
      assert.ok(
        (await list.evaluate((el) => el.scrollTop)) > start + 100,
        selector + ' did not scroll',
      )
      for (const [index, control] of controls.entries()) {
        const after = await top(control)
        const previous = before[index]
        assert.ok(
          after >= 0 && Math.abs(previous - after) <= 1,
          `${control} moved from ${previous} to ${after}`,
        )
      }
      assert.equal(await page.evaluate(() => window.scrollY), 0)
    }

    await page.goto(server.resolvedUrls.local[0])
    await tap('MJ Mart')
    await page.locator('.shop-list .rs-item').first().waitFor()
    await swipe('.shop-list', '.shop-head', '.wedding-dock')
    await tap('My Stay')
    await signIn('204')
    // The compact overview can fit on one screen. Expand the list before swiping.
    await page.locator('.stay-page summary').filter({ hasText: 'Room requests' }).tap()
    await page.getByRole('button', { name: 'Extra towels' }).waitFor()
    await swipe('.stay-page', '.stay-page .guide-head', '.wedding-dock')
    await tap('My Stay')
    await page.waitForFunction(() => document.querySelector('.stay-page')?.scrollTop === 0)
    await tap('Sign out')
    await signIn('ROYAL-DESK')
    await tap('Products')
    await swipe('.desk-scroll[aria-label="Products"]', '.rs-head', '.desk-tabs')
    const desk = page.locator('.desk-scroll')
    const offset = () => desk.evaluate((el) => el.scrollTop)
    const beforeEdit = await offset()
    const product = await desk.evaluate((pane) => {
      const { top, height } = pane.getBoundingClientRect()
      const edit = Array.from(pane.querySelectorAll('.desk-edit')).find((button) => {
        const box = button.getBoundingClientRect()
        return box.top > top + 68 && box.bottom < top + height
      })
      return edit?.getAttribute('aria-label')
    })
    assert.ok(product)
    await tap(product)
    await page.getByRole('button', { name: 'Save product' }).waitFor()
    assert.equal(await offset(), 0)
    await tap('Cancel')
    assert.ok(Math.abs((await offset()) - beforeEdit) <= 1, 'Lost position after editing')
    const search = page.getByLabel('Find a product')
    await search.fill('Kurkure')
    const match = await page.getByRole('button', { name: 'Edit Kurkure' }).boundingBox()
    const field = await search.boundingBox()
    assert.ok(match.y >= field.y + field.height, 'Search covered the first result')
    await tap('Products')
    await page.waitForFunction(() => document.querySelector('.desk-scroll')?.scrollTop === 0)
    assert.deepEqual(errors, [])
    console.log(
      reducedMotion,
      'native list swipes, pinned controls and My Stay return to top passed',
    )
    await page.close()
  }
} finally {
  await browser?.close()
  await server?.close()
  rmSync(folder, { recursive: true, force: true })
}
