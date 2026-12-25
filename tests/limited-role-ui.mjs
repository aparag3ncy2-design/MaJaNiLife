// Exercise the actual admin desk and room map with isolated mock API responses.
// PREVIEW_URL points at a running local Vite server. No staff sign-ins are created.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { webkit } from 'playwright'

const url = new URL('#admin', process.env.PREVIEW_URL || 'http://127.0.0.1:5196/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const width = Number(process.env.PHONE_WIDTH || 390)
const browser = await webkit.launch({ executablePath: process.env.WEBKIT })
try {
  for (const team of ['eventOwner', 'delivery']) {
    const page = await browser.newPage({
      isMobile: true, hasTouch: true, viewport: { width, height: width < 360 ? 568 : 844 },
      serviceWorkers: 'block', reducedMotion: 'reduce',
    })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const delivery = team === 'delivery'
    const guest = {
      id: 'guest', name: 'Test Guest', room: '1101', active: true, listed: false,
      stay: { arrival: { time: '3 PM' } },
    }
    const products = [
      { id: 'kurkure', name: 'Kurkure', category: 'Snacks' },
      { id: 'dairymilk', name: 'Dairy Milk', category: 'Chocolates' },
      { id: 'water', name: 'Drinking Water', category: 'Drinks' },
    ].map(p => ({ ...p, photo: p.id, available: true, price: 0, description: '' }))
    const now = Date.now()
    const data = {
      role: 'admin', team, demo: true, guests: [guest], products, announcements: [],
      categories: ['Snacks', 'Drinks', 'Chocolates', 'Essentials'],
      requests: [{
        id: 'request', kind: 'towels', name: guest.name, room: guest.room,
        status: 'Received', team: 'hotel', createdAt: now,
      }],
      orders: [{
        id: '123abc', guestId: guest.id, name: guest.name, room: guest.room,
        createdAt: now, status: 'Placed', destination: 'Room ' + guest.room,
        items: products.map(({ id, name }) => ({ id, name, quantity: 1, price: 0 })),
      }],
    }
    await page.route('**/api/**', async route => {
      const req = route.request()
      if (new URL(req.url()).pathname !== '/api/service') return route.fulfill({ json: {} })
      if (req.method() === 'POST') {
        const command = req.postDataJSON()
        if (command.action === 'status' && command.id === data.orders[0].id)
          data.orders[0].status = command.status
        else if (!delivery && command.action === 'setAvailability')
          products.find(p => p.id === command.id).available = command.available
        else errors.push(command.action)
      }
      await route.fulfill({ json: data })
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const shot = async name => {
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page.locator('.desk,.desk-scroll,.desk-tabs,.desk button,.desk-guest')
        .evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth + 2).map(n => n.className))
      assert.deepEqual(overflow, [], name)
      if (process.env.SHOTS)
        await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), animations: 'disabled' })
    }
    await page.addInitScript(() => localStorage.setItem('royal.orders.muted', '1'))
    await page.goto(url.href)
    if (delivery) {
      const check = button('Enable order sound')
      await check.or(page.locator('.desk-tabs')).first().waitFor()
      if (await check.isVisible()) await check.tap()
    }
    await page.locator('.desk-tabs').waitFor()
    assert.equal(await button('Events').count(), delivery ? 0 : 1)
    assert.equal(await button('Explore').count(), delivery ? 1 : 0)
    const sound = button('Order sound')
    if (delivery) {
      if (await sound.isEnabled()) await sound.tap()
      await page.getByRole('button', { name: 'Order sound', pressed: true, disabled: true }).waitFor()
    } else {
      assert.equal(await sound.getAttribute('aria-pressed'), 'false')
      await sound.tap()
      await page.getByRole('button', { name: 'Order sound', pressed: true }).waitFor()
      await sound.tap()
      assert.equal(await sound.getAttribute('aria-pressed'), 'false')
    }
    await page.locator('.desk-photo').evaluateAll(nodes => Promise.all(nodes.map(n => n.decode())))
    assert.equal(await button('Cancel order').count(), 0)
    assert.equal(await button('Assign delivery').count(), 0)
    await shot(delivery ? team : team + 'Orders')
    await button('Started packing').tap()
    await button('Delivered').tap()
    await page.getByText('New orders will appear here.').waitFor()
    await button('History').tap()
    await page.locator('.desk-state[data-state="Delivered"]').waitFor()
    assert.equal(await button('Undo delivery').count(), 0)
    for (const tab of ['Guests', 'Requests', 'Transfers']) {
      await button(tab).tap()
      await page.locator('.desk-scroll').getByText(/Test Guest/).filter({ visible: true }).first().waitFor()
      if (delivery || tab !== 'Guests')
        assert.equal(await page.locator('.desk-scroll form,.desk-scroll [type=file],button.desk-guest').count(), 0)
      assert.equal(await button('Add guest').count(), 0)
      assert.equal(await button('Manage').count(), 0)
      await shot(team + tab)
      if (!delivery && tab === 'Guests') {
        await page.locator('.room-assignments summary').first().tap()
        await button('Edit assignment for Test Guest · Room 1101').tap()
        await page.getByRole('textbox', { name: 'Room or suite' }).waitFor()
        assert.equal(await page.locator('.desk-scroll [type=tel]').count(), 0)
        await button('Back to rooms').tap()
      }
    }
    await button('Products').tap()
    assert.equal(await button('Add product').count(), 0)
    assert.equal(await page.locator('.desk-categories').count(), delivery ? 0 : 1)
    const available = page.getByRole('switch', { name: /Dairy Milk/ })
    if (delivery) {
      assert.equal(await available.count(), 0)
      await button('Orders').tap()
      await button('Explore').tap()
      await page.locator('.model.loaded').waitFor({ timeout: 90000 })
      await button('Room Number').tap()
      await page.getByRole('textbox', { name: 'Room number', exact: true }).fill('1101')
      await button('Find room').tap()
      await page.locator('.room-pin[aria-label*="1101"]').waitFor()
      await page.waitForTimeout(700)
      await shot('deliveryMap')
      // The map's gesture surface covers the viewport. The return action
      // must actually receive touch input above it, even in reduced motion.
      assert.ok(await button('Back to orders').evaluate(element => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return element === document.elementFromPoint(x + width / 2, y + height / 2)
      }))
      await button('Back to orders').tap()
      await page.locator('.desk-tabs').waitFor()
    } else {
      await available.tap()
      await page.getByRole('switch', { name: /Dairy Milk/, checked: false }).waitFor()
      await page.locator('.desk-categories summary').tap()
      await shot(team)
      await button('Events').tap()
      await page.locator('.desk-guest').first().waitFor()
      assert.equal(await page.locator('.desk-scroll form,button.desk-guest').count(), 0)
    }
    assert.deepEqual(errors, [])
    console.log(team, 'desk controls and access checks passed')
    await page.close()
  }
} finally {
  await browser.close()
}
