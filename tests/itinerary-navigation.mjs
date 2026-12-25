import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'rr-itinerary-'))
process.env.ROOM_SERVICE_TEST_DB = join(folder, 'test.db')
const server = await preview({
  preview: { host: '127.0.0.1', port: 5416 },
  build: { outDir: process.env.TEST_DIST || 'dist' },
  logLevel: 'error',
})
const url = server.resolvedUrls.local[0]

async function check(engine, width, height) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.WEBKIT : process.env.CHROMIUM,
    args: engine === webkit ? [] : ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      timezoneId: 'America/Los_Angeles',
      reducedMotion: 'reduce',
    })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.setDefaultTimeout(10000)
    const tap = (name) => page.getByRole('button', { name, exact: true }).first().tap()
    const shot = async (key) => {
      if (process.env.SHOTS)
        await page.screenshot({
          path: join(process.env.SHOTS, key + '-' + width + '.png'),
          animations: 'disabled',
        })
    }
    const selected = async (date, first) => {
      await page.locator('.dates [aria-pressed=true][aria-label="' + date + ' February"]').waitFor()
      const visible = await page.locator('.planner').evaluate((sheet) => {
        const start = sheet.querySelector('.dates').getBoundingClientRect().bottom
        const entries = [...sheet.querySelectorAll('.event-body')].filter(
          (el) => el.getBoundingClientRect().bottom > start + 1,
        )
        return entries[0].closest('.event').dataset.event
      })
      assert.equal(visible, first)
    }
    // 9:05 AM in Udaipur, even though the phone is still on the 15th.
    await page.clock.setFixedTime(new Date('2027-02-16T03:35:00Z'))
    await page.goto(url)
    await tap('Events')
    await selected('16', 'mahima-baraat')
    await page.getByText('Happening now').first().waitFor()
    await shot('baraat')
    await tap('Meals')
    await selected('16', 'breakfast')
    const offset = () => page.locator('.planner .sheet-content').evaluate((el) => el.scrollTop)
    const before = await offset()
    await tap('Event details for Breakfast')
    await page.locator('.event-details').waitFor()
    await tap('What to wear')
    await page.locator('.lookbook').waitFor()
    await page.goBack()
    await page.locator('.lookbook').waitFor({ state: 'hidden' })
    await page.locator('.event-details').waitFor()
    await page.goBack()
    await page.locator('.event-details').waitFor({ state: 'hidden' })
    await selected('16', 'breakfast')
    assert.ok(Math.abs(before - (await offset())) <= 1)
    await tap('17 February')
    await selected('17', 'farewell-breakfast')
    await shot('farewell')
    await page.locator('.planner-tabs').getByText('Events').tap()
    await selected('17', 'checkout')
    await tap('15 February')
    await selected('15', 'haldi')
    // The carousel now leads each day. Check the agenda thumbnail in view too.
    const poster = page.locator('[data-poster="haldi"][data-centre] img')
    await poster.evaluate(img => img.decode())
    assert.equal(await poster.evaluate(img => getComputedStyle(img).animationName), 'none')
    await page.locator('.event[data-event="haldi"]').evaluate(el =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    )
    const card = page.locator('.event[data-event="haldi"].in-view')
    await card.waitFor()
    const cover = card.locator('.event-cover')
    assert.equal(await cover.evaluate((img) => getComputedStyle(img).animationName), 'none')
    // With motion enabled, redirect an in-flight jump without stopping on
    // the first destination or letting the bar drift away from the content.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.waitForFunction(() =>
      document.querySelector('.event[data-event="haldi"] .event-cover')
        ?.getAnimations().some((animation) => animation.playState === 'running'),
    )
    const aligned = (day) =>
      page.waitForFunction((day) => {
        const bar = document.querySelector('.dates')
        const pane = bar.closest('.sheet-content')
        const section = document.querySelector('.celebration-day[aria-label="' + day + ' February"]')
        const gap = section.getBoundingClientRect().top - bar.getBoundingClientRect().bottom
        return (
          Math.abs(bar.getBoundingClientRect().top - pane.getBoundingClientRect().top) <= 1 &&
          (day === 15 ? pane.scrollTop <= 1 : Math.abs(gap) <= 1)
        )
      }, day)
    await tap('17 February')
    await page.waitForFunction(() => document.querySelector('.planner .sheet-content').scrollTop > 0)
    await tap('15 February')
    await tap('16 February')
    await aligned(16)
    await selected('16', 'mahima-baraat')
    await tap('17 February')
    await aligned(17)
    await selected('17', 'checkout')
    if (engine === chromium) {
      // Start moving to the 15th, then take control with a real touch scroll.
      const session = await page.context().newCDPSession(page)
      const touch = (type, y) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 180, y }] : [] })
      const last = await offset()
      await tap('15 February')
      await page.waitForFunction(
        (last) => document.querySelector('.planner .sheet-content').scrollTop < last - 80,
        last,
      )
      await touch('touchStart', 300)
      const start = await offset()
      for (const y of [350, 430, 540]) await touch('touchMove', y)
      await page.waitForFunction(
        (start) => document.querySelector('.planner .sheet-content').scrollTop < start - 100,
        start,
      )
      await page.locator('.dates [aria-pressed=true][aria-label="16 February"]').waitFor()
      await touch('touchEnd')
      await session.detach()
    }
    await page.locator('.wedding-dock').getByText('Events').tap()
    await aligned(15)
    await selected('15', 'haldi')
    await page.locator('.planner-tabs').getByText('Meals').tap()
    await tap('17 February')
    await aligned(17)
    await tap('15 February')
    await aligned(15)
    await selected('15', 'mexican-lunch')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tap('Explore')
    await tap('Search the resort')
    const search = page.getByLabel('Search places')
    for (const [term, venue] of [
      ['Hotel Reception', 'Reception'],
      ['Aravali Lawns Entrance', 'Aravali Lawn'],
      ['Amritam Restaurant, First Floor', 'Amritam'],
      ['Haldi', 'Santorini Garden'],
      ['Sangeet', 'Aravali Lawn'],
    ]) {
      await search.fill(term)
      await page.locator('.result .item').filter({ hasText: venue }).first().waitFor()
    }
    await search.fill('Baraat')
    for (const guest of ['Mahima', 'Jay'])
      await page.locator('.result .item').filter({ hasText: guest }).waitFor()
    await shot('baraats')
    assert.deepEqual(errors, [])
    console.log(engine.name(), width, 'IST, Back, smooth date jumps, dock and venue search passed')
  } finally {
    await browser.close()
  }
}
try {
  await check(chromium, 390, 844)
  await check(webkit, 320, 568)
} finally {
  await server.close()
  rmSync(folder, { recursive: true, force: true })
}
