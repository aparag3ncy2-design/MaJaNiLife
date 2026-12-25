import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createClient } from '@libsql/client'
import { createService } from '../server/http.mjs'
import { localPhotos } from '../server/product-photos.mjs'

const tea = {
  name: 'Iced Tea', category: 'Drinks', price: 0, description: 'One glass',
  photo: 'none', available: true,
}
// A one-pixel JPEG with a comment large enough to exercise the upload request limit.
const pixel = Buffer.from(
  '/9j/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAJgABAAAAAAAAAAAAAAAAAAAAABABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwA//9k=',
  'base64',
)
const jpeg = Buffer.concat([
  pixel.subarray(0, 2), Buffer.from([0xff, 0xfe, 0x40, 0x02]), Buffer.alloc(16384, 32), pixel.subarray(2),
])
const image = (bytes) => 'data:image/jpeg;base64,' + bytes.toString('base64')
const upload = { action: 'saveProduct', product: tea, image: image(jpeg) }
const remove = (previous) => ({ action: 'deleteProduct', id: previous.id, previous })
const find = (body, id) => body.products.find((item) => item.id === id)

// Share only the disposable database and photo directory across simulated cold starts.
async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mj-products-'))
  const db = createClient({ url: pathToFileURL(join(dir, 'test.db')).href })
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const adminSecret = randomUUID()
  const teamSecrets = { mart: randomUUID(), planner: randomUUID() }
  const photos = localPhotos(join(dir, 'images'))
  const restart = () => createService({ db, adminSecret, teamSecrets, productPhotos: photos })
  let handler = restart()

  function client() {
    let cookie, actor
    return async (data, expected = 200, query = data?.image ? '?image=1' : '') => {
      const req = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : [])
      req.url = '/api/service' + query
      req.method = data ? 'POST' : 'GET'
      req.socket = { remoteAddress: '127.0.0.1' }
      req.headers = {
        host: 'wedding.example', origin: 'https://wedding.example',
        'content-type': 'application/json', cookie, 'x-service-actor': actor,
      }
      const headers = new Headers()
      let raw
      const res = {
        setHeader: (name, value) => headers.set(name, value),
        end: (bytes) => { raw = bytes },
      }
      await handler(req, res)
      assert.equal(res.statusCode, expected, data?.action || query || 'snapshot')
      if (query.startsWith('?photo=') && expected === 200) {
        assert.equal(headers.get('content-type'), 'image/jpeg')
        assert.equal(Number(headers.get('content-length')), raw.length)
        assert.equal(headers.get('x-content-type-options'), 'nosniff')
        return raw
      }
      if (headers.has('set-cookie')) cookie = headers.get('set-cookie').split(';')[0]
      if (!raw) return
      const body = JSON.parse(raw)
      if (body.role) actor = body.guest?.id || body.role
      return body
    }
  }
  const owner = client()
  await owner({ action: 'login', staff: true, code: adminSecret })
  const guest = client()
  const mobile = '+919000000204'
  await owner({ action: 'saveGuest', room: '204', name: 'Test Guest', stay: { mobile } })
  await guest({ action: 'login', mobile, password: 'guest choice' })
  const anonymous = client()
  return {
    owner, guest, client, teamSecrets, photos,
    catalog: () => anonymous(null, 200, '?catalog=1'),
    photo: (id, status = 200) => anonymous(null, status, '?photo=' + id),
    restart: () => { handler = restart() },
  }
}

test('owner and Mart can add, edit, replace and remove a photo without leaking it into the menu JSON', async (t) => {
  const { owner, client, teamSecrets, catalog, photo, photos, restart } = await fixture(t)
  const mart = client()
  await mart({ action: 'login', staff: true, code: teamSecrets.mart })
  const item = (await owner(upload)).products.find((p) => p.name === tea.name)
  assert.match(item.photo, /^upload-[a-f0-9-]{36}$/)
  restart()
  const menu = await catalog()
  assert.deepEqual(find(menu, item.id), item)
  assert.ok(!JSON.stringify(menu).includes('data:image'))
  assert.deepEqual(await photo(item.photo), jpeg)
  // No other product may borrow an upload that will be retired on replacement.
  const water = find(menu, 'water')
  await mart({ action: 'saveProduct', product: { ...water, photo: item.photo }, previous: water }, 400)

  const hidden = { ...item, available: false, name: 'Lemon Iced Tea', description: 'With fresh mint' }
  await mart({ action: 'saveProduct', product: hidden, previous: item })
  assert.equal(find(await catalog(), item.id), undefined)
  assert.deepEqual(find(await owner(), item.id), hidden)
  await owner(remove(item), 409)
  await owner({ ...upload, product: { ...tea, id: item.id }, previous: item }, 409)
  assert.deepEqual(await photos.read(item.photo), jpeg)

  const replaced = find(await mart({
    action: 'saveProduct', previous: hidden, image: image(pixel),
    product: { ...hidden, photo: 'none', available: true },
  }), item.id)
  assert.notEqual(replaced.photo, item.photo)
  assert.deepEqual(await photo(replaced.photo), pixel)
  assert.equal(await photos.read(item.photo), null)
  await photo(item.photo, 404)
  await owner({ action: 'saveProduct', product: { ...replaced, photo: 'none' }, previous: replaced })
  assert.equal(find(await catalog(), item.id).photo, 'none')
  assert.equal(await photos.read(replaced.photo), null)
  await mart(remove(find(await owner(), item.id)))
  assert.equal(find(await catalog(), item.id), undefined)
})

test('Mart category changes persist, including hidden products and empty categories', async (t) => {
  const { owner, guest, client, teamSecrets, catalog, restart } = await fixture(t)
  const mart = client()
  const initial = await mart({ action: 'login', staff: true, code: teamSecrets.mart })
  const names = ['Snacks', 'Drinks', 'Chocolates', 'Essentials']
  assert.deepEqual(initial.categories, names)
  const add = (name) => ({ action: 'addCategory', name })
  const drop = (name, moveTo) => ({ action: 'removeCategory', name, moveTo })
  await mart(add('  Guest   Gifts '))
  restart()
  assert.deepEqual((await owner()).categories, [...names, 'Guest Gifts'])
  assert.ok(!(await catalog()).products.some((p) => p.category === 'Guest Gifts'))
  await owner(add('guest gifts'), 409)
  for (const name of ['', '  ', 'fOoD', 'All Items', 'Buy Again', 'x'.repeat(33)])
    await mart(add(name), 400)
  const original = find(initial, 'dairymilk')
  await mart({ action: 'saveProduct', product: { ...original, available: false } })
  await owner(drop('Chocolates'), 409)
  await owner(drop('Chocolates', 'Chocolates'), 409)
  await owner(drop('Chocolates', 'Unknown'), 409)
  const moved = await mart(drop('Chocolates', 'Guest Gifts'))
  assert.deepEqual(moved.categories, ['Snacks', 'Drinks', 'Essentials', 'Guest Gifts'])
  const hidden = find(moved, original.id)
  assert.deepEqual(hidden, { ...original, category: 'Guest Gifts', available: false })
  await owner({ action: 'saveProduct', product: original }, 400)
  await owner({ action: 'saveProduct', product: { ...tea, category: 'Food' } }, 400)
  await owner({ action: 'saveProduct', previous: original, product: hidden }, 409)
  await owner({ action: 'saveProduct', product: { ...hidden, available: true } })
  restart()
  const visible = await catalog()
  assert.deepEqual(visible.products, (await guest()).products)
  assert.equal(visible.products.at(-1).category, 'Guest Gifts')
  assert.deepEqual((await owner(add('chocolates'))).categories, [...names, 'Guest Gifts'])
  const restored = await mart(drop('Guest Gifts', 'Chocolates'))
  assert.deepEqual(find(restored, original.id), original)
  await owner(add('Empty'))
  await mart(drop('Empty'))
  await owner(drop('Empty'), 409)
  for (const name of names.slice(1)) await mart(drop(name, 'Snacks'))
  await owner(drop('Snacks'), 409)
  restart()
  assert.deepEqual((await owner()).categories, ['Snacks'])
  assert.ok((await catalog()).products.every((p) => p.category === 'Snacks'))
})

test('category edits move and rename all items together and reject stale or invalid edits', async (t) => {
  const { owner, guest, client, teamSecrets, catalog, restart } = await fixture(t)
  const mart = client()
  const initial = await mart({ action: 'login', staff: true, code: teamSecrets.mart })
  const coffee = find(initial, 'coffee')
  await owner({ action: 'saveProduct', product: { ...coffee, available: false } })
  const update = {
    action: 'updateCategory', name: 'Drinks', nextName: '  Cool   Drinks ',
    position: 1, previous: initial.categories,
  }
  for (const nextName of ['', 'Food', 'All Items', 'x'.repeat(33)])
    await mart({ ...update, nextName }, 400)
  for (const position of [0, 1.2, 5, '2']) await mart({ ...update, position }, 400)
  await mart({ ...update, nextName: ' snacks ' }, 409)
  await mart({ ...update, previous: undefined }, 409)
  const current = await mart(update)
  assert.deepEqual(current.categories, ['Cool Drinks', 'Snacks', 'Chocolates', 'Essentials'])
  assert.deepEqual(find(current, 'coffee'), { ...coffee, category: 'Cool Drinks', available: false })
  assert.equal(find(current, 'water').category, 'Cool Drinks')
  assert.equal(current.products.length, initial.products.length)
  restart()
  assert.deepEqual((await owner()).categories, current.categories)
  assert.equal((await catalog()).products[0].category, 'Cool Drinks')
  assert.equal(find(await guest(), 'coffee'), undefined)
  await owner({ ...update, name: 'Snacks', nextName: 'Treats' }, 409)
  // The restored default slot now belongs to Snacks.
  const added = await owner({ action: 'addCategory', name: 'Drinks' })
  assert.deepEqual(added.categories, [...current.categories, 'Drinks'])
  await owner({ action: 'removeCategory', name: 'Chocolates', moveTo: 'Snacks' })
  const moved = await owner({
    ...update, name: 'Cool Drinks', position: 4, previous: (await owner()).categories,
  })
  assert.deepEqual(moved.categories, ['Snacks', 'Essentials', 'Drinks', 'Cool Drinks'])
  assert.equal((await guest()).products.at(-1).category, 'Cool Drinks')
})

test('catalog changes require Mart access and valid JPEGs', async (t) => {
  const { owner, guest, client, teamSecrets, catalog } = await fixture(t)
  const planner = client()
  await planner({ action: 'login', staff: true, code: teamSecrets.planner })
  const before = await catalog()
  const product = before.products[0]
  for (const command of [
    upload, remove(product),
    { action: 'addCategory', name: 'Gifts' },
    { action: 'updateCategory', name: 'Drinks', nextName: 'Juices', position: 1 },
    { action: 'removeCategory', name: 'Drinks', moveTo: 'Snacks' },
  ]) {
    await client()(command, 401)
    await guest(command, 403)
    await planner(command, 403)
  }
  await owner(upload, 413, '')
  await owner({ ...upload, product: { ...tea, description: 'a'.repeat(17000) } }, 413)
  await owner({ ...upload, image: image(Buffer.from('invalid JPEG')) }, 400)
  await owner({ ...upload, image: image(Buffer.alloc(301 * 1024)) }, 413)
  await owner({ action: 'saveProduct', product: { ...tea, photo: 'upload-' + randomUUID() } }, 400)
  assert.deepEqual(await catalog(), before)
})

test('deleting a seeded product keeps existing receipts but blocks future orders after a restart', async (t) => {
  const { owner, guest, catalog, photos, restart } = await fixture(t)
  const original = find(await owner(), 'water')
  const item = find(await owner({
    ...upload, previous: original, product: { ...original, photo: 'none' },
  }), original.id)
  const order = {
    action: 'order', key: randomUUID(), room: '204', note: '',
    items: [{ id: item.id, name: item.name, price: 0, quantity: 2 }],
  }
  const placed = await guest(order)
  await owner(remove(item))
  restart()
  assert.equal(find(await owner(), item.id), undefined)
  assert.equal(find(await catalog(), item.id), undefined)
  assert.equal(await photos.read(item.photo), null)
  assert.deepEqual((await guest()).orders, placed.orders)
  assert.equal((await guest(order)).orderId, placed.orderId)
  await guest({ ...order, key: randomUUID() }, 409)
})
