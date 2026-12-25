import assert from 'node:assert/strict'
import { webkit } from 'playwright'
import feed from '../public/events.json' with { type: 'json' }

const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4173/'
const button = (root, name) => root.getByRole('button', { name, exact: true })
const invitations = feed.events.filter((event) => event.dressCode)
assert.equal(invitations.length, 7)

async function check(width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    reducedMotion: width === 320 ? 'reduce' : 'no-preference',
    timezoneId: 'Asia/Kolkata',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  const images = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/^\/(looks|itinerary|wardrobe)\//.test(path)) images.push(path)
  })
  const sheet = page.getByRole('dialog', { name: 'Wedding itinerary' })
  const looks = page.getByRole('dialog', { name: 'Outfit ideas' })
  const selected = looks.locator('.look-tab[aria-pressed="true"]')
  const board = looks.locator('.look-stage .look-board')
  const guide = button(looks, 'Style guide')
  const invitation = button(looks, 'Invitation')
  const poster = looks.locator('.look-page img')
  const offset = () => sheet.locator('.sheet-content').evaluate((el) => el.scrollTop)
  async function tapSticky(name) {
    // Locator auto-scrolling on WebKit can move the itinerary to another day.
    const rect = await button(sheet, name).boundingBox()
    await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2)
  }

  async function checkGuide(event) {
    await board.waitFor()
    assert.equal(await guide.getAttribute('aria-pressed'), 'true')
    assert.equal(await invitation.getAttribute('aria-pressed'), 'false')
    assert.equal(await selected.getAttribute('aria-label'), event.title)
    const art = button(board, 'Enlarge ' + event.title).locator('img')
    await art.evaluate((img) => img.decode())
    assert.equal(await art.getAttribute('src'), '/wardrobe/' + event.id + '.webp')
    await button(looks, 'Zoom in').waitFor()
    for (const part of [event.title, ...event.dressCode.split(' · ')]) {
      await board.getByText(part).first().waitFor()
    }
    const colours = await board.locator('.look-palette li').allInnerTexts()
    assert.equal(colours.length, 3)
    assert.ok(colours.every((name) => name.trim()), 'Each colour should have a visible name')
    assert.equal(new Set(colours).size, 3)
    assert.ok(
      await looks.locator('.look-stage').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Style guide should fit the screen width for ' + event.title,
    )
  }

  async function checkPoster(event) {
    await poster.waitFor()
    assert.equal(await guide.getAttribute('aria-pressed'), 'false')
    assert.equal(await invitation.getAttribute('aria-pressed'), 'true')
    await poster.evaluate((img) => img.decode())
    assert.equal(await selected.getAttribute('aria-label'), event.title)
    assert.equal(await poster.getAttribute('src'), '/wardrobe/' + event.id + '.webp')
    assert.ok((await poster.getAttribute('alt')).includes(event.dressCode))
    const fit = await poster.evaluate((img) => {
      const frame = img.closest('.look-stage').getBoundingClientRect()
      const art = img.getBoundingClientRect()
      return (
        img.naturalWidth === 1080 &&
        img.naturalHeight === 1920 &&
        Math.abs(art.height - (art.width * 16) / 9) < 1 &&
        art.top >= frame.top - 1 &&
        art.bottom <= frame.bottom + 1 &&
        art.left >= frame.left - 1 &&
        art.right <= frame.right + 1
      )
    })
    assert.ok(fit, 'Complete invitation should fit on screen for ' + event.title)
  }

  async function checkBothViews(event) {
    await checkGuide(event)
    await invitation.tap()
    await checkPoster(event)
  }

  async function checkSuggestion(title, event) {
    const trigger = button(sheet, 'Event details for ' + title)
    await trigger.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const before = await offset()
    await trigger.tap()
    const details = page.getByRole('dialog', { name: title, exact: true })
    await button(details, 'What to wear').tap()
    await checkBothViews(event)
    await page.keyboard.press('Escape')
    await looks.waitFor({ state: 'hidden' })
    await button(details, 'Close').tap()
    await details.waitFor({ state: 'hidden' })
    assert.ok(Math.abs((await offset()) - before) <= 1, 'Lost itinerary position at ' + title)
  }

  async function jump(name) {
    await tapSticky(name)
    const first = sheet.getByRole('region', { name, exact: true }).locator('.poster-view, .event').first()
    await page.waitForFunction(
      (row) => {
        const rect = row.getBoundingClientRect()
        return row.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
        )
      },
      await first.elementHandle(),
    )
    await sheet.getByRole('button', { name, exact: true, pressed: true }).waitFor()
  }

  try {
    await page.clock.setFixedTime(new Date('2027-02-15T03:00:00Z'))
    await page.goto(new URL('#map', url).href)
    await page.locator('.model.loaded').waitFor()
    assert.deepEqual(images, [], 'Opening the map should not fetch invitation or meal images')
    await page.goto(new URL('#events', url).href)
    await sheet.locator('.event').first().waitFor()
    await sheet.getByRole('button', { name: '15 February', pressed: true }).waitFor()
    assert.equal(await sheet.locator('header img').count(), 0)
    assert.ok(!images.some((src) => src.startsWith('/wardrobe/') && !src.endsWith('-preview.webp')))
    await tapSticky('Outfit ideas')
    await checkGuide(invitations[0])
    const thumbs = looks.locator('.look-tab')
    assert.equal(await thumbs.count(), 7)
    await thumbs.locator('img').evaluateAll((photos) => Promise.all(photos.map((p) => p.decode())))
    for (const tab of await thumbs.all()) {
      const box = await tab.boundingBox()
      assert.ok(box.width >= 44 && box.height >= 44, 'Each look has a reachable touch target')
    }
    await page.screenshot({
      path: '/private/tmp/mj-style-guide-' + width + '.png',
      animations: 'disabled',
    })
    await button(board, 'Enlarge ' + invitations[0].title).tap()
    await button(looks, 'Fit invitation').waitFor()
    await page.keyboard.press('Escape')
    await checkGuide(invitations[0])
    await button(looks, invitations[1].title).tap()
    await checkGuide(invitations[1])
    await page.keyboard.press('ArrowLeft')
    await checkBothViews(invitations[0])
    await page.screenshot({
      path: '/private/tmp/mj-outfits-' + width + '.png',
      animations: 'disabled',
    })
    const original = await poster.boundingBox()
    await button(looks, 'Zoom in').tap()
    assert.ok((await poster.boundingBox()).width > original.width)
    await page.keyboard.press('Escape')
    await checkPoster(invitations[0])
    await page.keyboard.press('ArrowRight')
    await checkPoster(invitations[1])
    await button(looks, invitations[6].title).tap()
    await checkPoster(invitations[6])
    await page.keyboard.press('ArrowRight')
    await checkPoster(invitations[0])
    await guide.tap()
    await checkGuide(invitations[0])
    await button(looks, 'Back to itinerary').tap()
    await looks.waitFor({ state: 'hidden' })
    await checkSuggestion('Fiesta de Haldi', invitations[0])
    await checkSuggestion('Aaina-e-Ishq', invitations[1])
    // Fail one full image only. The smaller itinerary art should still work.
    await page.route(
      '**/wardrobe/pheras.webp',
      (route) => route.fulfill({ status: 503, headers: { 'Cache-Control': 'no-store' } }),
      { times: 1 },
    )
    for (const event of invitations) {
      const open = button(sheet, 'Dress code for ' + event.title)
      await open.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await sheet.locator('[data-event="' + event.id + '"] .event-cover[src]').waitFor()
      const before = await offset()
      await open.tap()
      if (event.id === 'pheras') {
        await looks.locator('.look-note').getByText(event.dressCode, { exact: true }).waitFor()
        await button(looks, 'Retry image').tap()
      }
      await checkBothViews(event)
      await page.goBack()
      await looks.waitFor({ state: 'hidden' })
      assert.ok(Math.abs((await offset()) - before) <= 1, event.id + ' lost scroll position')
    }
    await jump('16 February')
    await tapSticky('Outfit ideas')
    await checkBothViews(invitations[2])
    await button(looks, 'Back to itinerary').tap()
    await jump('17 February')
    await tapSticky('Outfit ideas')
    await looks.getByText('Resort mornings', { exact: true }).first().waitFor()
    assert.equal(await looks.locator('.look-stage img').count(), 0)
    assert.equal(await guide.count(), 0)
    assert.equal(await invitation.count(), 0)
    assert.equal(await button(looks, 'Zoom in').count(), 0)
    await button(looks, 'Back to itinerary').tap()
    await button(sheet, 'Meals').tap()
    await checkSuggestion('Mexican Lunch', invitations[0])
    assert.deepEqual(
      [...new Set(images.filter((path) => !path.startsWith('/wardrobe/')))],
      ['/itinerary/checkout.webp'],
      'Checkout should be the only original photo in the planner',
    )
    assert.deepEqual(errors, [])
    console.log(width + 'px seven style guides, complete invitations, zoom and navigation OK')
  } finally {
    await page.close()
  }
}

try {
  await check(320, 568)
  await check(390, 844)
} finally {
  await browser.close()
}
