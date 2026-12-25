// Exercise My Stay with a synthetic local service. No logins or data writes.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'

const origin = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:5196/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
const browser = process.env.ENGINE === 'chromium'
  ? await chromium.launch({ executablePath: process.env.CHROMIUM })
  : await webkit.launch({ executablePath: process.env.WEBKIT })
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
      products: [], requests: [], sharedWith: ['Riya Mehta', 'Aarav Mehta'],
      orders: [{
        id: 'sample', destination: 'Room 1101', status: 'Placed', createdAt: Date.now(),
        items: [{ id: 'water', name: 'Water', quantity: 2 }],
      }],
      settings: { contacts: { reception: '+12025550101', hospitality: '+12025550102' } },
    }
    await page.route('**/api/**', r => {
      if (r.request().method() !== 'GET') errors.push('Unexpected action')
      const session = data.role ? data : { role: null }
      return r.fulfill({ json: new URL(r.request().url()).pathname === '/api/service' ? session : {} })
    })
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page.locator('.stay-page,.stay-room,.stay-name,.room-shares li,.stay-assignment,.stay-list button,.stay-list a')
        .evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className))
      assert.deepEqual(overflow, [])
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') })
    }
    // Measure the rendered text itself. A left-aligned flex container can still
    // center its label or push it away from the rest of the column.
    const checkTextEdge = async (selector, anchor = '.stay-assignment') => {
      await page.evaluate(() => document.fonts.ready)
      const offsets = await page.locator(selector).evaluateAll(elements => elements.map(el => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let node
        while ((node = walker.nextNode()) && !node.textContent.trim()) {}
        const range = document.createRange()
        range.selectNodeContents(node)
        return [node.textContent, range.getBoundingClientRect().left]
      }))
      const edge = await page.locator(anchor).boundingBox()
      assert.ok(offsets.length)
      for (const [label, left] of offsets)
        assert.ok(Math.abs(left - edge.x) <= 1, label + ' at ' + left + ', expected ' + edge.x)
    }
    const checkLayout = async () => {
      await page.evaluate(() => document.fonts.ready)
      const header = page.locator('.stay-overview > .guide-head')
      const signOut = await header.getByRole('button', { name: 'Sign out', exact: true }).boundingBox()
      const right = await header.evaluate(el =>
        el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight))
      assert.ok(Math.abs(signOut.x + signOut.width - right) <= 1, 'Sign out at the right edge of My Stay')
      await checkTextEdge('.stay-overview h1,.stay-welcome,.stay-name', '.stay-room')
      const key = await page.locator('.stay-assignment svg').boundingBox()
      const layout = await page.locator('.stay-page > .guide-head h1, .stay-welcome, .stay-name, .stay-assignment, .room-shares h3, .room-shares li')
        .evaluateAll(els => els.map(el => {
          const { left, top, bottom } = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          return { left, top, bottom, size: parseFloat(style.fontSize), align: style.textAlign, clipped: el.scrollHeight > el.clientHeight + 1 }
        }))
      assert.equal(layout.length, 5 + data.sharedWith.length)
      for (const [i, item] of layout.entries()) {
        const left = i < 3 ? key.x : layout[3].left
        assert.ok(Math.abs(item.left - left) <= 1)
        assert.ok(['left', 'start'].includes(item.align))
        assert.ok(!item.clipped)
        if (i) assert.ok(item.top >= layout[i - 1].bottom - 1)
      }
      assert.ok(layout[2].size > layout[1].size && layout[2].size > layout[3].size)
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
    await checkLayout()
    await shot('stay-' + width)
    const section = text => page.locator('summary').filter({ hasText: text })
    for (const title of ['Room requests', 'Call the team']) {
      assert.ok(await section(title).locator('svg[aria-hidden=true]').count() > 1)
      await section(title).tap()
    }
    assert.equal(await page.getByRole('link', { name: 'Call hospitality' }).getAttribute('href'), 'tel:+12025550102')
    await page.locator('.stay-menus').evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}))
    await checkTextEdge('.stay-assignment strong,.room-shares h3,.room-shares li,' +
      '.stay-shortcuts > *,.stay-row,.stay-row [role=status],.stay-services button,.stay-list .stay-contacts a,.stay-medical')
    await shot('services-' + width)
    await page.getByRole('button', { name: 'Extra towels' }).tap()
    assert.equal(await page.locator('.help-form select').inputValue(), 'towels')
    // Request and sign-in screens keep their original layout, even when opened from My Stay.
    assert.equal(await page.locator('.stay-overview').count(), 0)
    assert.equal(await page.locator('.help-form button').evaluate(el => getComputedStyle(el).justifyContent), 'center')
    assert.equal(await page.locator('.stay-page > .stay-contacts a').first().evaluate(el => getComputedStyle(el).flexDirection), 'column')
    await shot('form-' + width)
    await page.getByRole('button', { name: 'Back to my stay' }).tap()
    await page.locator('.stay-assignment').tap()
    assert.ok(await page.locator('.stay-room').isVisible())
    await section('Requests & orders').tap()
    await page.getByRole('button', { name: 'Cancel order' }).tap()
    await checkTextEdge('.stay-activity header strong,.stay-activity h3,.rs-location strong,.stay-activity li,.rs-confirm button')
    await shot('orders-' + width)
    await page.getByRole('button', { name: 'Keep order' }).tap()
    await section('My transfers').tap()
    await checkTextEdge('.private-details h2,.private-details p,.private-details button,.stay-section .quiet')
    await shot('transfers-' + width)
    if (await section('App permissions').count()) {
      await section('App permissions').tap()
      await checkTextEdge('.guest-setup strong,.setup-actions button')
      await shot('permissions-' + width)
    }
    await page.getByRole('button', { name: 'Medical help' }).tap()
    assert.equal(await page.locator('.help-form a').evaluate(el => getComputedStyle(el).justifyContent), 'center')
    await page.locator('.help-form select').first().selectOption('buggy')
    assert.equal(await page.locator('.help-form select').count(), 3)
    await shot('buggy-' + width)
    guest.name = 'Ananya Krishnamurthy Radhakrishnan'
    data.sharedWith = ['Riya Mehta', 'Aarav Krishnamurthy Radhakrishnan']
    const long = new URL('#stay', origin)
    long.searchParams.set('long', '1')
    await page.goto(long.href)
    await page.locator('.stay-name').waitFor()
    assert.equal(await page.locator('.stay-name').textContent(), guest.name)
    assert.deepEqual(await page.locator('.room-shares li').allTextContents(), data.sharedWith)
    await checkLayout()
    await shot('long-' + width)
    guest.room = ''
    guest.name = ''
    data.sharedWith = []
    await page.goto(new URL('?pending#stay', origin).href)
    await page.locator('.stay-pending').waitFor()
    await checkTextEdge('.stay-overview h1,.stay-welcome', '.stay-room')
    assert.equal(await page.locator('.room-shares,.stay-assignment').count(), 0)
    await shot('pending-' + width)
    data.role = null
    await page.goto(new URL('?signed-out#stay', origin).href)
    await page.locator('.rs-login .rs-login-hint').waitFor()
    assert.equal(await page.locator('.rs-login form').evaluate(el => getComputedStyle(el).textAlign), 'center')
    assert.equal(await page.locator('.rs-login .rs-action').evaluate(el => getComputedStyle(el).justifyContent), 'center')
    await shot('login-' + width)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('My Stay passed at', width)
  }
} finally {
  await browser.close()
}
