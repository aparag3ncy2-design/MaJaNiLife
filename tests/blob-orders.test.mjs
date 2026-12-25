import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { BlobPathnameMismatchError, BlobPreconditionFailedError } from '@vercel/blob'
import { createBlobDatabase } from '../server/blob-database.mjs'
import { createService } from '../server/http.mjs'

// Each instance has its own database and cache. Only the private object and
// secrets survive a cold start. Never contact a configured store from this test.
function fixture(options) {
  const key = randomBytes(32).toString('hex')
  const adminSecret = randomUUID()
  const path = 'orders.sqlite'
  const store = { writes: 0, conflicts: 0, collisions: 0, unchanged: 0 }
  async function get(name, options) {
    assert.equal(name, path)
    assert.equal(options.access, 'private')
    assert.equal(options.useCache, false)
    if (!store.bytes) return null
    const identity = options.headers?.['accept-encoding'] === 'identity'
    const blob = { etag: identity && !store.weak ? store.etag : 'W/' + store.etag }
    if (options.ifNoneMatch === blob.etag) {
      store.unchanged++
      return { statusCode: 304, blob, stream: null }
    }
    return { statusCode: 200, blob, stream: new Blob([store.bytes]).stream() }
  }
  async function put(name, data, options) {
    assert.equal(name, path)
    assert.equal(options.access, 'private')
    assert.ok(!options.addRandomSuffix)
    await store.beforePut?.()
    if (options.ifMatch) {
      assert.notEqual(options.allowOverwrite, false)
      if (options.ifMatch !== store.etag) {
        store.conflicts++
        throw new BlobPreconditionFailedError()
      }
    } else {
      assert.equal(options.allowOverwrite, false)
      if (store.bytes) {
        store.collisions++
        throw new BlobPathnameMismatchError('Blob already exists')
      }
    }
    store.bytes = Buffer.from(data)
    store.etag = '"' + randomUUID() + '"'
    store.writes++
    return { etag: store.etag }
  }
  const instance = (secret = key) =>
    createService({
      db: createBlobDatabase({ get, put, key: secret, path }),
      adminSecret,
      ...options,
    })
  return { instance, store, adminSecret }
}

// Force both writers to start on the same version, regardless of timing.
function raceNextWrites(store) {
  const gate = Promise.withResolvers()
  let waiting = 0
  store.beforePut = () => {
    if (++waiting === 2) gate.resolve()
    return gate.promise
  }
}

function client() {
  let cookie, actor
  return async (handler, body, status = 200) => {
    const req = {
      method: body ? 'POST' : 'GET',
      body,
      socket: { remoteAddress: '192.0.2.1' },
      headers: {
        host: 'wedding.example',
        origin: 'https://wedding.example',
        'content-type': 'application/json',
        'x-service-actor': actor,
        cookie,
      },
    }
    let result
    const res = {
      setHeader(name, value) {
        if (name === 'Set-Cookie') cookie = value.split(';')[0]
      },
      end(value) {
        result = JSON.parse(value)
      },
    }
    await handler(req, res)
    assert.ok([status].flat().includes(res.statusCode), JSON.stringify(result))
    if (res.statusCode !== 200) assert.deepEqual(Object.keys(result), ['error'])
    if (result.role) actor = result.guest?.id || result.role
    return result
  }
}

const signIn = { action: 'login', mobile: '+919000000204', password: 'guest choice' }
const provision = { stay: { mobile: signIn.mobile } }

test('simultaneous cold starts initialize one store and retain both logins', async () => {
  const { instance, adminSecret, store } = fixture()
  const login = { action: 'login', staff: true, code: adminSecret }
  const first = client()
  const second = client()
  raceNextWrites(store)
  await Promise.all([first(instance(), login), second(instance(), login)])
  assert.equal(store.collisions, 1)
  const { writes } = store
  const cold = instance()
  assert.equal((await first(cold)).role, 'admin')
  assert.equal((await second(cold)).role, 'admin')
  assert.equal(store.writes, writes, 'Reading an initialized database must not rewrite it')
})

test('concurrent mobile assignments cannot grant access to two rooms across cold starts', async () => {
  const { instance, adminSecret, store } = fixture()
  const phone = client(), first = client(), second = client()
  const login = { action: 'login', staff: true, code: adminSecret }
  await first(instance(), login)
  await second(instance(), login)
  const a = instance(), b = instance()
  await Promise.all([first(a), second(b)])
  const assign = { action: 'saveGuest', name: 'Invited guest', ...provision }
  raceNextWrites(store)
  const results = await Promise.all([
    first(a, { ...assign, room: '204' }, [200, 409]),
    second(b, { ...assign, room: '205' }, [200, 409]),
  ])
  assert.equal(results.filter(r => r.role === 'admin').length, 1)
  const { guests } = await first(instance())
  assert.equal(guests.length, 1)
  const room = guests[0].room
  await phone(instance(), { ...signIn, room: room === '204' ? '205' : '204' }, 401)
  assert.equal((await phone(instance(), signIn)).guest.room, room)
  assert.equal((await phone(instance())).guest.room, room)
})

async function firstPasswordRace(room) {
  const { instance, adminSecret, store } = fixture()
  const desk = client()
  await desk(instance(), { action: 'login', staff: true, code: adminSecret })
  if (room) await desk(instance(), { action: 'saveGuest', name: 'Invited guest', room, ...provision })
  const phones = [client(), client()]
  const workers = [instance(), instance()]
  const logins = [signIn, { ...signIn, mobile: '9000000204', password: 'second choice' }]
  await Promise.all(phones.map((phone, i) => phone(workers[i])))
  raceNextWrites(store)
  const results = await Promise.all(phones.map((phone, i) => phone(workers[i], logins[i], [200, 401])))
  assert.equal(store.conflicts, 1)
  assert.equal(results.filter(r => r.role === 'guest').length, 1)
  const winner = results.findIndex(r => r.role === 'guest')
  const loser = 1 - winner
  assert.equal((await desk(instance())).guests.length, 1)
  assert.equal((await phones[winner](instance())).guest.room, room)
  assert.deepEqual(await phones[loser](instance()), { role: null })
  await client()(instance(), logins[loser], 401)
  assert.equal((await client()(instance(), logins[winner])).guest.room, room)
}

test('two devices setting different first passwords across workers get only one winner',
  () => firstPasswordRace('204'))
test('two devices registering one new mobile across workers create one guest and one password',
  () => firstPasswordRace(''))

test('encrypted storage preserves room checkout and isolates receipts across sign-ins', async () => {
  const { instance, adminSecret } = fixture()
  const desk = client()
  await desk(instance(), { action: 'login', staff: true, code: adminSecret })
  await desk(instance(), { action: 'saveGuest', name: 'Kept private', room: 'A-007', ...provision })
  const phone = client()
  await phone(instance(), { action: 'login', roomLogin: true, code: 'a007' }, 401)
  await phone(instance(), { ...signIn, room: '007' }, 401)
  const { guest, products } = await phone(instance(), signIn)
  assert.equal(guest.room, 'A-007')
  const { id, name, price } = products[0]
  const result = await phone(instance(), {
    action: 'order',
    key: randomUUID(),
    room: guest.room,
    items: [{ id, name, price, quantity: 1 }],
    note: '',
  })
  const ticket = (await desk(instance())).orders[0]
  assert.equal(ticket.name, 'Kept private')
  assert.equal(ticket.id, result.orderId)
  await desk(instance(), { action: 'status', id: ticket.id, status: 'Preparing' })
  const current = await phone(instance())
  assert.equal(current.orders[0].status, 'Preparing')
  assert.equal(current.guest.name, ticket.name)
  assert.deepEqual(current.sharedWith, [])
  assert.deepEqual(current.directory, [])
  assert.ok(!JSON.stringify(current.orders).includes(ticket.name))
  await phone(instance(), { action: 'logout' })
  assert.deepEqual((await phone(instance(), signIn)).orders, [])
  assert.equal((await desk(instance())).orders[0].id, ticket.id)
})

test('the first free order and later menu edits survive a cold start of the encrypted store', async () => {
  const { instance, adminSecret, store } = fixture()
  const staff = client()
  const guest = client()
  const first = instance()
  const signedIn = await staff(first, { action: 'login', staff: true, code: adminSecret })
  assert.equal(signedIn.products.length, 21)
  const saved = await staff(first, {
    action: 'saveGuest',
    name: 'Test guest',
    room: '101',
    ...provision,
  })
  assert.equal(saved.issuedCode, undefined)
  const { products } = await guest(instance(), signIn)
  assert.deepEqual(products, signedIn.products)
  const items = products.map(({ id, name, price }) => ({ id, name, price, quantity: 1 }))
  assert.equal(items.length, 21)
  assert.ok(items.some((item) => item.name === 'Crocin'))
  const receipts = new Map()
  for (let i = 0; i < items.length; i += 8) {
    const batch = items.slice(i, i + 8)
    const { orderId } = await guest(first, {
      action: 'order',
      key: randomUUID(),
      room: '101',
      destination: 'room',
      note: '',
      items: batch,
    })
    receipts.set(orderId, batch)
  }
  const after = await staff(instance())
  assert.equal(after.orders.length, 3)
  for (const receipt of after.orders) {
    assert.deepEqual(receipt.items, receipts.get(receipt.id))
    assert.equal(receipt.total, 0)
  }
  const hidden = { ...products[0], name: 'Alternate snack', available: false }
  await staff(first, { action: 'saveProduct', product: hidden })
  const { writes } = store
  const cold = instance()
  assert.deepEqual((await guest(cold)).products, products.slice(1))
  assert.deepEqual((await staff(cold)).products, [hidden, ...products.slice(1)])
  assert.deepEqual((await staff(cold)).orders, after.orders)
  assert.equal(store.writes, writes)
})

test('concurrent guest orders survive a version conflict and stay private across instances', async () => {
  const { instance, adminSecret, store } = fixture()
  const first = instance()
  const second = instance()
  const staff = client()
  await staff(first, { action: 'login', staff: true, code: adminSecret })
  const product = {
    name: 'Tea',
    category: 'Drinks',
    price: 0,
    description: 'One pot',
    photo: 'chai',
    available: true,
  }
  const { products } = await staff(second, { action: 'saveProduct', product })
  const { id } = products.find((p) => p.name === product.name)
  async function guest(handler, name, room) {
    const send = client()
    const mobile = '+919000000' + room
    await staff(handler, { action: 'saveGuest', name, room, stay: { mobile } })
    await send(handler, { ...signIn, mobile })
    const order = {
      action: 'order',
      key: randomUUID(),
      room,
      destination: 'room',
      note: 'Knock once',
      items: [{ id, name: product.name, price: product.price, quantity: 1 }],
    }
    return { send, order }
  }
  const a = await guest(first, 'Guest Alpha', '101')
  const b = await guest(second, 'Guest Beta', '102')
  a.order.scheduledFor = Date.now() + 600_000
  a.order.priority = true

  raceNextWrites(store)
  const [one, two] = await Promise.all([a.send(second, a.order), b.send(first, b.order)])
  assert.equal(store.conflicts, 1)
  assert.notEqual(one.orderId, two.orderId)
  assert.equal((await a.send(first, a.order)).orderId, one.orderId)
  const cold = instance()
  const ids = (snapshot) => snapshot.orders.map((order) => order.id).sort()
  const queue = await staff(cold)
  assert.deepEqual(ids(queue), [one.orderId, two.orderId].sort())
  assert.ok(queue.orders.every((o) => o.total === 0 && o.items[0].price === 0))
  const scheduled = queue.orders.find((o) => o.id === one.orderId)
  assert.equal(scheduled.scheduledFor, a.order.scheduledFor)
  assert.equal(scheduled.priority, true)
  const immediate = queue.orders.find((o) => o.id === two.orderId)
  assert.equal(immediate.scheduledFor, undefined)
  assert.equal(immediate.priority, false)
  assert.deepEqual(ids(await a.send(first)), [one.orderId])
  assert.deepEqual(ids(await b.send(second)), [two.orderId])
  const { writes, unchanged } = store
  await a.send(second, { action: 'status', id: two.orderId, status: 'Cancelled' }, 404)
  await b.send(first, { action: 'saveProduct', product }, 403)
  assert.deepEqual(ids(await staff(cold)), [one.orderId, two.orderId].sort())
  assert.equal(store.writes, writes)
  assert.ok(store.unchanged > unchanged)
  for (const value of ['SQLite format 3', 'Guest Alpha', 'Knock once', one.orderId]) {
    assert.equal(store.bytes.includes(value), false)
  }
  const alpha = queue.guests.find((guest) => guest.room === '101')
  assert.notEqual(alpha.id, one.guest.id)
  await staff(cold, { action: 'signOutGuest', id: alpha.id })
  assert.deepEqual(await a.send(first), { role: null })
  await a.send(second, a.order, 401)
})

test('cold writes use the original storage ETag and reject a weak transfer ETag', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { instance, adminSecret, store } = fixture()
  const staff = client()
  await staff(instance(), { action: 'login', staff: true, code: adminSecret })
  const previous = store.etag
  await staff(instance(), { action: 'saveGuest', name: 'Guest', room: '101' })
  assert.notEqual(store.etag, previous)
  const writes = store.writes
  store.weak = true
  await staff(instance(), { action: 'saveGuest', name: 'Other guest', room: '102' }, 503)
  assert.equal(store.writes, writes)
  store.weak = false
  assert.deepEqual(
    (await staff(instance())).guests.map((g) => g.room),
    ['101'],
  )
})

test('a wrong encryption key or modified ciphertext fails closed without replacing the database', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { instance, adminSecret, store } = fixture()
  const staff = client()
  const warm = instance()
  await staff(warm, { action: 'login', staff: true, code: adminSecret })
  const { writes, bytes } = store
  const wrongKey = instance(randomBytes(32).toString('hex'))
  await staff(wrongKey, { action: 'saveGuest', name: 'Guest', room: '201' }, 503)
  assert.equal(store.writes, writes)
  store.bytes = Buffer.from(bytes)
  store.bytes[Math.floor(bytes.length / 2)] ^= 1
  store.etag = randomUUID()
  await staff(warm, undefined, 503)
  await staff(instance(), { action: 'login', staff: true, code: adminSecret }, 503)
  assert.equal(store.writes, writes)
  store.bytes = bytes
  store.etag = randomUUID()
  assert.deepEqual((await staff(instance())).guests, [])
})

test('private stay records and per-device approvals persist across Blob workers', async () => {
  const mobile = '+12025550104'
  const teamSecrets = { transport: randomUUID(), planner: randomUUID() }
  const { instance, adminSecret, store } = fixture({ teamSecrets })
  const owner = client()
  await owner(instance(), { action: 'login', staff: true, code: adminSecret })
  const { guests } = await owner(instance(), {
    action: 'saveGuest',
    name: 'Test Guest',
    room: '101',
    stay: { mobile, wifi: 'Private Wi-Fi' },
  })
  const first = instance()
  const second = instance()
  const a = client()
  const b = client()
  const login = { ...signIn, mobile }
  const { guest: pending } = await a(first, login)
  await b(second, login)
  await a(second, { action: 'requestAccess' })
  const approve = { action: 'approveDevice', id: pending.id }
  raceNextWrites(store)
  const responses = await Promise.all([
    owner(first, approve, [200, 409]),
    owner(second, approve, [200, 409]),
  ])
  assert.equal(store.conflicts, 1)
  assert.equal(responses.filter((reply) => reply.role === 'admin').length, 1)
  assert.equal(responses.filter((reply) => reply.error).length, 1)
  assert.equal((await a(instance())).guest.stay.wifi, 'Private Wi-Fi')
  assert.equal((await b(instance())).guest.stay?.wifi, undefined)
  const transport = client()
  await transport(instance(), { action: 'login', staff: true, code: teamSecrets.transport })
  const { guests: visible } = await transport(instance())
  assert.deepEqual(visible[0].stay, {})
  const arrival = { driver: 'Assigned operator', phone: '+12025550111' }
  await transport(instance(), { action: 'saveStay', id: guests[0].id, stay: { arrival } })
  await a(instance(), {
    action: 'request',
    request: { kind: 'buggy', note: 'Private trip', pickup: 'rooms', destination: 'lawn' },
  })
  const { requests } = await transport(instance())
  await transport(instance(), {
    action: 'updateRequest',
    id: requests[0].id,
    status: 'Confirmed',
    transport: arrival,
  })
  const planner = client()
  await planner(instance(), { action: 'login', staff: true, code: teamSecrets.planner })
  const event = { id: 'sangeet', timeLabel: '8:00 PM' }
  const changed = await planner(instance(), { action: 'saveEvent', event, message: 'Running late' })
  assert.deepEqual(changed.requests, [])
  const guest = await a(instance())
  assert.equal(guest.announcements[0].message, 'Running late')
  assert.deepEqual(guest.updates, [event])
  assert.deepEqual(guest.guest.stay.arrival, arrival)
  assert.deepEqual(guest.requests[0].transport, arrival)
  const other = await b(instance())
  assert.deepEqual(other.requests, [])
  assert.equal(other.guest.stay?.arrival, undefined)
  assert.equal(other.guest.stay?.mobile, undefined)
  for (const value of [mobile, arrival.driver, arrival.phone, 'Private trip', 'Private Wi-Fi'])
    assert.equal(store.bytes.includes(value), false)
})

test('concurrent SMS workers send and redeem one code, including after a cold start', async () => {
  const { createSmsOtp } = await import('../server/smsOtp.mjs')
  const messages = []
  const options = { smsOtp: createSmsOtp({
    limit: 2,
    async sendCode(mobile, code) { messages.push({ action: 'verifyOtp', mobile, code }) },
  }) }
  const { instance, adminSecret, store } = fixture(options)
  const owner = client()
  const mobile = '+919000000204'
  await owner(instance(), { action: 'login', staff: true, code: adminSecret })
  await owner(instance(), { action: 'saveGuest', name: 'Demo', room: '204', stay: { mobile } })
  const a = client(), b = client()
  const worker = instance(), other = instance()
  await Promise.all([a(worker), b(other)])
  raceNextWrites(store)
  const send = { action: 'requestOtp', mobile }
  const responses = await Promise.all([a(worker, send, [200, 429]), b(other, send, [200, 429])])
  assert.equal(messages.length, 1)
  assert.equal(responses.filter(r => r.otpPending).length, 1)
  const phone = responses[0].otpPending ? a : b
  raceNextWrites(store)
  const logins = await Promise.all([phone(worker, messages[0], [200, 401]), phone(other, messages[0], [200, 401])])
  assert.equal(logins.filter(r => r.role === 'guest').length, 1)
  assert.equal((await phone(instance())).guest.room, '204')
  assert.ok(store.conflicts >= 2)
})
