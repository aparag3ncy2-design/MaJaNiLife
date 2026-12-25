import { fillLogin } from './guest-login.mjs'
// Exercise the admin and guest views against a disposable localhost database.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { webkit, chromium } from 'playwright'
import { preview } from 'vite'

const dir = mkdtempSync(join(tmpdir(), 'mj-catalog-'))
process.env.ROOM_SERVICE_TEST_DB = join(dir, 'products.db')
const site = await preview({ preview: { host: '127.0.0.1', port: 4573 }, logLevel: 'error' })
const base = site.resolvedUrls.local[0]

async function check(engine, width) {
  const browser = await engine.launch({ executablePath: process.env[engine.name().toUpperCase()] })
  try {
    const options = { isMobile: true, hasTouch: true, viewport: { width, height: 760 } }
    const admin = await browser.newPage(options)
    const guest = await browser.newPage(options)
    admin.setDefaultTimeout(10000)
    guest.setDefaultTimeout(10000)
    const errors = []
    for (const page of [admin, guest]) page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => admin.getByRole('button', { name, exact: true })
    const tap = (name) => button(name).tap()
    const field = (name) => admin.getByLabel(name, { exact: true })
    const fit = async (label) => {
      assert.equal(await admin.locator('.desk-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true, label)
      if (process.env.SHOTS)
        await admin.screenshot({ path: join(process.env.SHOTS, label + '-' + width + '.png') })
    }
    const upload = async (path) => {
      await field('Product photo').setInputFiles(path)
      await admin.locator('.desk-photo-tools img[src^="data:image/jpeg"]').evaluate((img) => img.decode())
    }
    const submit = async (name) => {
      const done = admin.waitForResponse((r) =>
        r.url().includes('/api/service') && r.request().method() === 'POST',
      )
      await tap(name)
      const response = await done
      assert.equal(response.status(), 200, name)
      return (await response.json()).products
    }
    await admin.goto(base + '#admin')
    await fillLogin(admin, 'ROYAL-MART')
    await submit('Sign in')
    await tap('Products')
    await button('Add product').waitFor()
    await fit('products')
    await tap('Add product')
    const name = 'Iced Latte ' + width
    const next = 'Chocolate Bar ' + width
    await field('Product name').fill(name)
    assert.deepEqual(await field('Category').locator('option:not(:disabled)').allTextContents(), [
      'Snacks', 'Drinks', 'Chocolates', 'Essentials',
    ])
    await field('Category').selectOption('Drinks')
    await field('Description').fill('One glass')
    await field('Product photo').setInputFiles({
      name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('Invalid'),
    })
    await admin.locator('.desk-photo-tools [role=alert]').waitFor()
    await upload('public/service/shop/coffee.webp')
    const created = (await submit('Save product')).find((p) => p.name === name)
    assert.ok(created?.photo.startsWith('upload-'))
    const verifyGuest = async (title, id, description) => {
      if (guest.url() === 'about:blank') await guest.goto(base + '#mart')
      else await guest.reload()
      const image = guest.getByRole('button', { name: 'View ' + title, exact: true }).locator('img')
      await image.scrollIntoViewIfNeeded()
      await image.evaluate((el) => el.decode())
      assert.equal(await image.getAttribute('src'), '/api/service?photo=' + id)
      const card = guest.locator('.rs-item').filter({ has: guest.getByRole('button', { name: 'View ' + title, exact: true }) })
      assert.deepEqual(await card.locator('.rs-product-info p').allTextContents(), [description])
      assert.equal(await card.locator('.shop-sticker').innerText(), description)
    }
    await verifyGuest(name, created.photo, 'One glass')
    await tap('Edit ' + name)
    await field('Product name').fill(next)
    await admin.locator('textarea[name=description]').fill('One bar')
    await field('Category').selectOption('Chocolates')
    await upload('public/service/shop/dairymilk.webp')
    await fit('editor')
    const changed = (await submit('Save product')).find((p) => p.id === created.id)
    assert.equal(changed.name, next)
    assert.equal(changed.description, 'One bar')
    assert.notEqual(changed.photo, created.photo)
    assert.equal(changed.category, 'Chocolates')
    await verifyGuest(next, changed.photo, 'One bar')
    await guest.getByRole('button', { name: 'Chocolates', exact: true }).tap()
    await guest.getByRole('button', { name: 'View Dairy Milk', exact: true }).tap()
    const detail = guest.getByRole('dialog', { name: 'Dairy Milk', exact: true })
    await detail.waitFor()
    assert.deepEqual(await detail.locator('p').allTextContents(), ['Kuch meetha ho jaaye!'])
    const [photo, heading, note] = await Promise.all(
      ['.shop-detail-photo', 'h3', '.shop-sticker'].map((s) => detail.locator(s).boundingBox()),
    )
    assert.ok(photo.y + photo.height <= heading.y && heading.y + heading.height <= note.y)
    const left = await detail.locator('.shop-detail').evaluate(
      (el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft),
    )
    assert.ok(Math.abs(heading.x - left) < 1 && Math.abs(note.x - left) < 1)
    if (process.env.SHOTS)
      await guest.screenshot({ path: join(process.env.SHOTS, 'dairy-milk-' + width + '.png'), animations: 'disabled' })
    await detail.getByRole('button', { name: 'Close', exact: true }).tap()
    await guest.getByRole('button', { name: 'View ' + next, exact: true }).waitFor()
    assert.equal(await guest.getByRole('button', { name: 'View Coffee', exact: true }).count(), 0)
    const manage = admin.getByText('Manage categories', { exact: true })
    await manage.tap()
    await field('Category name').fill('Guest Gifts')
    await submit('Add category')
    await button('Remove Guest Gifts').waitFor()
    await tap('Edit category Guest Gifts')
    await field('Category name').fill('Gifts')
    await field('Display position').selectOption('1')
    await submit('Save category')
    await tap('Edit category Gifts')
    await field('Category name').fill('Guest Gifts')
    await field('Display position').selectOption('5')
    await submit('Save category')
    await fit('categories')
    await tap('Edit ' + next)
    await field('Category').selectOption('Guest Gifts')
    await submit('Save product')
    await verifyGuest(next, changed.photo, 'One bar')
    const gifts = guest.getByRole('button', { name: 'Guest Gifts', exact: true })
    await gifts.tap()
    assert.equal(await guest.locator('.rs-item').count(), 1)
    if (process.env.SHOTS)
      await guest.screenshot({ path: join(process.env.SHOTS, 'guest-gifts-' + width + '.png') })
    await manage.tap()
    await tap('Remove Guest Gifts')
    await admin.getByRole('dialog', { name: 'Remove Guest Gifts?' }).waitFor()
    await tap('Keep category')
    await tap('Remove Guest Gifts')
    await field('Move products to').selectOption('Chocolates')
    await fit('category-confirm')
    const moved = await submit('Remove category')
    assert.equal(moved.find((p) => p.id === created.id).category, 'Chocolates')
    await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await gifts.waitFor({ state: 'detached' })
    assert.equal(await guest.locator('.shop-rail [aria-pressed=true]').innerText(), 'All Items')
    await guest.getByRole('button', { name: 'Chocolates', exact: true }).tap()
    await guest.getByRole('button', { name: 'View ' + next, exact: true }).waitFor()
    await tap('Edit ' + next)
    assert.equal(await field('Description').inputValue(), 'One bar')
    await tap('Clear description')
    await tap('Remove photo')
    const cleared = (await submit('Save product')).find((p) => p.id === created.id)
    assert.equal(cleared.photo, 'none')
    assert.equal(cleared.description, '')
    await guest.reload()
    const noDescription = guest.locator('.rs-item').filter({ has: guest.getByRole('button', { name: 'View ' + next, exact: true }) })
    await noDescription.waitFor()
    assert.equal(await noDescription.locator('p, .shop-sticker, img').count(), 0)
    await tap('Edit ' + next)
    assert.equal(await field('Description').inputValue(), '')
    await tap('Delete product')
    await admin.getByRole('dialog', { name: 'Delete ' + next + '?' }).waitFor()
    await fit('confirm')
    await tap('Keep product')
    await tap('Delete product')
    const final = await submit('Confirm delete')
    assert.ok(!final.some((p) => p.id === created.id))
    await guest.reload()
    await guest.locator('.rs-item').first().waitFor()
    assert.equal(await guest.getByText(next, { exact: true }).count(), 0)
    assert.deepEqual(errors, [])
    console.log(engine.name(), width, 'product editor and guest photo checks passed')
  } finally {
    await browser.close()
  }
}
try {
  await check(webkit, 320)
  await check(chromium, 390)
} finally {
  await site.close()
  rmSync(dir, { recursive: true, force: true })
}
