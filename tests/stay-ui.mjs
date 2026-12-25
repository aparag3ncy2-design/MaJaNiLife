// Exercise My Stay with a synthetic local service. No logins or data writes.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { webkit } from 'playwright'

const origin = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:5196/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  for (const width of [390, 320, 820, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 320 ? 640 : 844 }, isMobile: width < 1024,
      hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block',
    })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const guest = { id: 'demo', name: 'Anaya Mehta', room: '1101', active: true }
    const data = {
      role: 'guest', guest, deviceId: 'mock', roomOnly: true,
      products: [], orders: [], requests: [], sharedWith: ['Riya Mehta', 'Aarav Mehta'],
      settings: { contacts: { reception: '+12025550101', hospitality: '+12025550102' } },
    }
    await page.route('**/api/**', r => {
      if (r.request().method() !== 'GET') errors.push('Unexpected action')
      return r.fulfill({ json: new URL(r.request().url()).pathname === '/api/service' ? data : {} })
    })
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page.locator('.stay-page,.stay-room,.stay-assignment,.stay-list button,.stay-list a')
        .evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className))
      assert.deepEqual(overflow, [])
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') })
    }
    await page.goto(new URL('#directory', origin).href)
    await page.getByRole('heading', { name: 'Welcome to the MaJaNi wedding' }).waitFor()
    const bodyFont = await page.locator('.stay-name').evaluate(el => getComputedStyle(el).fontFamily)
    for (const el of await page.locator('.stay-welcome, .stay-welcome *').all()) {
      assert.equal(await el.evaluate(n => getComputedStyle(n).fontFamily), bodyFont)
      assert.equal(await el.evaluate(n => getComputedStyle(n).fontStyle), 'normal')
    }
    assert.equal(await page.locator('.stay-assignment strong').textContent(), 'Room 1101')
    assert.equal(await page.locator('.stay-room button, .stay-room a').count(), 0)
    assert.equal(await page.getByText('View on map').count(), 0)
    assert.deepEqual(await page.locator('.room-shares li').allTextContents(), data.sharedWith)
    assert.equal(await page.locator('.stay-name').textContent(), guest.name)
    assert.equal(await page.getByText('Guest directory').count(), 0)
    await shot('stay-' + width)
    const section = text => page.locator('summary').filter({ hasText: text })
    for (const title of ['Room requests', 'Call the team']) {
      assert.ok(await section(title).locator('svg[aria-hidden=true]').count() > 1)
      await section(title).tap()
    }
    assert.equal(await page.getByRole('link', { name: 'Call hospitality' }).getAttribute('href'), 'tel:+12025550102')
    await page.locator('.stay-menus').evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}))
    await shot('services-' + width)
    await page.getByRole('button', { name: 'Extra towels' }).tap()
    assert.equal(await page.locator('.help-form select').inputValue(), 'towels')
    await page.getByRole('button', { name: 'Back to my stay' }).tap()
    await page.locator('.stay-assignment').tap()
    assert.ok(await page.locator('.stay-room').isVisible())
    guest.room = ''
    guest.name = ''
    data.sharedWith = []
    await page.goto(new URL('?pending#stay', origin).href)
    await page.locator('.stay-pending').waitFor()
    assert.equal(await page.locator('.room-shares,.stay-assignment').count(), 0)
    await shot('pending-' + width)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('My Stay passed at', width)
  }
} finally {
  await browser.close()
}
