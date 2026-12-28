import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader'],
})
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:5173'
const errors = []
try {
  const c = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Kolkata',
    isMobile: true,
    hasTouch: true,
    geolocation: { latitude: 24.4941136, longitude: 73.654232, accuracy: 6 },
    permissions: ['geolocation'],
    reducedMotion: 'reduce',
  })
  const p = await c.newPage()
  await p.addInitScript(() => localStorage.setItem('royal.setup.v1', 'done'))
  // Keep the confirmed starts in the future so reminders can be exercised year-round.
  await p.clock.setFixedTime(new Date('2026-12-16T06:45:00Z'))
  p.setDefaultTimeout(35000)
  p.on('pageerror', (e) => errors.push(String(e)))
  const shot = async (n) => {
    await p.waitForTimeout(100)
    await p.screenshot({ path: '/private/tmp/royal-' + n + '.png' })
  }
  const tap = (name) => p.getByRole('button', { name, exact: true }).first().tap()
  const wait = (sel) => p.locator(sel).first().waitFor()
  p.on('requestfailed', (r) => console.warn('network', r.url(), r.failure()))
  p.on('console', (m) => console.log(m.text().slice(0, 180)))
  await p.goto(new URL('#map', url).href)
  await wait('.model.loaded')
  await tap('Infinity Pool')
  await wait('.detail')
  await shot('pool')
  await tap('Save Infinity Pool')
  await tap('View route')
  await p.locator('.from select').selectOption('reception')
  await wait('.path')
  await shot('route')
  await p.locator('select').selectOption('gate')
  await shot('longroute')
  await tap('End route')
  await tap('Close place')
  await tap('Search the resort')
  await tap('Saved')
  await wait('.result')
  assert.equal(await p.locator('.result').count(), 1)
  assert.match(await p.locator('.result .item').innerText(), /INFINITY POOL/)
  await tap('Close')
  console.log('Saved and route OK')
  const agenda = p.getByRole('dialog', { name: 'Wedding itinerary' })
  const schedule = agenda.locator('article.event')
  const action = (name) => agenda.getByRole('button', { name, exact: true }).first().tap()
  await p.locator('.wedding-dock').getByRole('button', { name: 'Events', exact: true }).tap()
  await schedule.getByRole('button', { name: 'Event details for Fiesta de Haldi' }).waitFor()
  assert.equal(await schedule.count(), 12)
  assert.doesNotMatch(await agenda.innerText(), /sample schedule|14(?:th)?\s*Feb/i)
  await shot('events')
  const closeDetails = () => p.locator('dialog:modal').getByRole('button', { name: 'Close' }).tap()
  await action('Event details for Fiesta de Haldi')
  await tap('Remind me')
  await tap('Reminder on')
  await closeDetails()
  await action('Meals')
  await schedule.getByRole('button', { name: 'Event details for Mexican Lunch' }).waitFor()
  assert.equal(await schedule.count(), 6)
  await action('Event details for Lunch')
  assert.match(await p.locator('.event-details').innerText(), /Imperial Hall.*to be confirmed/is)
  await closeDetails()
  await shot('meals')
  await action('Close')
  await tap('Explore')
  await tap('Search the resort')
  await shot('search')
  await p.getByRole('textbox').fill('pearl')
  await p.locator('.item').first().tap()
  await wait('.detail')
  assert.match(await p.locator('.detail h2').innerText(), /PEARL/)
  await tap('Close place')
  console.log('Wedding events, meals, reminders and search OK')
  assert.equal(await p.getByRole('button', { name: /Map layers|Map view/i }).count(), 0)
  // Chromium stores the emulated fix timestamp when the context is created.
  // Refresh it after slow software rendering.
  await c.setGeolocation({ latitude: 24.4941136, longitude: 73.654232, accuracy: 6 })
  await tap('Locate me')
  await tap('Use my location')
  await wait('.you').catch(async (error) => {
    console.error('Location state', await p.locator('body').innerText())
    await shot('failure-gps')
    throw error
  })
  await shot('gps')
  const pos = await p.locator('.you').boundingBox()
  await p.waitForTimeout(1300)
  await c.setGeolocation({ latitude: 24.4924038, longitude: 73.653819, accuracy: 11 })
  await p.waitForTimeout(1250)

  await p.waitForSelector('.accuracy:has-text("11 m")', { timeout: 15000 })
  await shot('gpsmoved')
  assert.ok(pos && Math.abs((await p.locator('.you').boundingBox()).x - 195) < 25)
  await c.setGeolocation({ latitude: 19.08, longitude: 72.88, accuracy: 15 })
  await wait('dialog')
  assert.equal(await p.locator('.you').count(), 0)
  await shot('outside')
  await tap('Cancel')
  await tap('Reset map, north up')
  const art = () => p.locator('.pin[aria-label="Reception"]').getAttribute('style')
  await wait('.pin[aria-label="Reception"]')
  const base = await art()
  for (const key of ['=', '-', '=']) {
    const before = await art()
    await p.keyboard.press(key)
    await p.waitForFunction(
      (v) => document.querySelector('.pin[aria-label="Reception"]').getAttribute('style') !== v,
      before,
    )
    assert.notEqual(await art(), before)
  }
  await p.mouse.move(167, 301)
  await p.mouse.down()
  await p.mouse.move(155, 400, { steps: 8 })
  await p.mouse.up()
  await tap('Reset map, north up')
  await p.waitForFunction(
    (v) => document.querySelector('.pin[aria-label="Reception"]').getAttribute('style') === v,
    base,
  )
  assert.equal(await art(), base)
  await tap('Resort tour')
  const tour = p.getByRole('dialog', { name: 'Resort tour' })
  await tour.getByRole('button', { name: 'Play resort film' }).waitFor()
  await tour.getByRole('link', { name: 'Official photo gallery' }).waitFor()
  assert.equal(await tour.getByRole('switch').count(), 0)
  assert.doesNotMatch(
    await tour.innerText(),
    /Map view|\b(Auto|Day|Night|Satellite)\b|Map motion|Sound|Place markers/i,
  )
  await shot('tour')
  await tap('Close')
  assert.deepEqual(errors, [])
  console.log('GPS, offsite handling, zoom, drag, tour OK')
} finally {
  await browser.close()
}
