import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { createClient } from '@libsql/client'
import { generateVAPIDKeys } from 'web-push'
import { RoomService } from '../server/room-service.mjs'
import { deliverPush } from '../server/delivery.mjs'

// Synthetic identities and mock push endpoints exist for this test only.
// Never open the preview database or contact any notification service.
async function fixture(t) {
  const db = createClient({ url: ':memory:' })
  t.after(() => db.close())
  const owner = randomUUID()
  const staff = { delivery: [randomUUID(), randomUUID()], eventOwner: [randomUUID()] }
  const store = new RoomService(db, owner, undefined, {}, undefined, staff)
  const jobs = []
  const enqueue = async (id) => jobs.push({ id, hop: 0 })
  const session = async (data) => {
    const token = randomUUID()
    await store.login(data, 'fixture', token, '')
    const snapshot = async () => (await store.snapshot(token)).body
    const actor = (await snapshot()).guest?.id ?? 'admin'
    return {
      snapshot, token,
      send: (data) => store.write(token, data, actor, enqueue),
      alerts: (data) => store.manageAlerts(token, data, actor, enqueue),
    }
  }
  const admin = (code) => session({ code, unified: true })
  const full = await admin(owner)
  const mobile = '+12025550104'
  await full.send({
    action: 'saveGuest', name: 'Test Guest', room: '1101',
    stay: { mobile, wifi: 'Private wifi', arrival: { time: '3 PM', driver: 'Private driver', pickup: 'Private address' } },
  })
  const guest = await session({ mobile, password: randomUUID() })
  const delivery = await admin(staff.delivery[0])
  const second = await admin(staff.delivery[1])
  const eventOwner = await admin(staff.eventOwner[0])
  return { db, store, owner, staff, full, delivery, second, eventOwner, guest, enqueue, jobs }
}

test('limited wedding teams receive summaries and cannot perform full desk actions', async (t) => {
  const { db, delivery, eventOwner, full, guest } = await fixture(t)
  for (const kind of ['medical', 'towels'])
    await guest.send({ action: 'request', request: { kind, note: 'Private note' } })
  await db.execute(`INSERT INTO eventUpdates(id,event) VALUES('test','{"id":"test","venue":"Garden"}')`)
  assert.equal((await full.snapshot()).requests.length, 2)
  for (const viewer of [delivery, eventOwner]) {
    const data = await viewer.snapshot()
    assert.equal(data.team, viewer === delivery ? 'delivery' : 'eventOwner')
    assert.equal(data.guests.length, 1)
    assert.equal(data.guests[0].room, '1101')
    assert.equal(data.guests[0].stay.arrival.time, '3 PM')
    assert.deepEqual(data.requests.map((item) => item.kind), ['towels'])
    assert.doesNotMatch(JSON.stringify(data), /Private|12025550104/)
    assert.equal(data.updates.length, viewer === delivery ? 0 : 1)
    assert.equal(data.canTestPush, undefined)
    for (const action of [
      'status', 'assign', 'updateRequest', 'saveStay', 'importGuests', 'saveGuest',
      'revoke', 'settings', 'saveEvent', 'announce', 'saveProduct', 'deleteProduct',
    ]) await assert.rejects(viewer.send({ action, team: 'owner' }), { status: 403 }, action)
  }
})

test('event owner can change availability and categories without other product edits', async (t) => {
  const { eventOwner, delivery, guest } = await fixture(t)
  const id = 'kurkure'
  const initial = (await eventOwner.snapshot()).products.find((p) => p.id === id)
  const hide = { action: 'setAvailability', id, previous: true, available: false }
  const add = { action: 'addCategory', name: 'Test category' }
  for (const user of [guest, delivery]) {
    await assert.rejects(user.send(hide), { status: 403 })
    await assert.rejects(user.send(add), { status: 403 })
  }
  await eventOwner.send({ ...hide, name: 'Wrong name', price: 10 })
  await assert.rejects(eventOwner.send(hide), { status: 409 })
  assert.ok(!(await guest.snapshot()).products.some((p) => p.id === id))
  assert.deepEqual((await delivery.snapshot()).products.find((p) => p.id === id),
    { ...initial, available: false })
  await eventOwner.send({ ...hide, previous: false, available: true })
  await eventOwner.send(add)
  const previous = (await eventOwner.snapshot()).categories
  await eventOwner.send({ action: 'updateCategory', name: add.name, nextName: 'Other', position: 1, previous })
  assert.equal((await delivery.snapshot()).categories[0], 'Other')
  await eventOwner.send({ action: 'removeCategory', name: 'Other' })
  assert.ok(!(await delivery.snapshot()).categories.includes('Other'))
})

test('only the event owner of the two limited roles can assign rooms and fill vacancies', async (t) => {
  const { guest, delivery, eventOwner, full } = await fixture(t)
  await full.send({ action: 'saveGuest', name: 'Test Roommate', room: '' })
  await full.send({ action: 'saveGuest', name: 'Another Guest', room: '' })
  const current = (await eventOwner.snapshot()).guests
  const id = name => current.find(g => g.name === name).id
  const first = { id: id('Test Roommate'), name: 'Test Roommate', room: '1101', previous: '' }
  const other = { id: id('Another Guest'), name: 'Another Guest', room: '1102', previous: '' }
  const batch = (...rows) => ({ action: 'importRooms', rows })
  const move = { action: 'setGuestRoom', id: first.id, previous: '1101', room: '1102' }
  for (const viewer of [guest, delivery]) {
    await assert.rejects(viewer.send(batch(first)), { status: 403 })
    await assert.rejects(viewer.send(move), { status: 403 })
  }
  for (const bad of [
    { ...other, id: 'new' }, { ...other, name: 'Changed' }, { ...other, mobile: '+12025550101' },
    { ...other, room: 'lobby' }, { ...other, previous: '1102' }, first,
  ]) {
    await assert.rejects(eventOwner.send(batch(first, bad)), e => [400, 409].includes(e.status))
    assert.equal((await eventOwner.snapshot()).guests.find(g => g.id === first.id).room, '')
  }
  await eventOwner.send(batch(first, other))
  await assert.rejects(eventOwner.send(batch(first)), { status: 409 })
  await assert.rejects(eventOwner.send({ ...move, name: 'Changed' }), { status: 403 })
  await assert.rejects(eventOwner.send({ ...move, stay: { mobile: '+12025550101' } }), { status: 403 })
  await eventOwner.send(move)
  await assert.rejects(eventOwner.send(move), { status: 409 })
  await eventOwner.send({ ...move, previous: '1102', room: '' })
  const updated = (await full.snapshot()).guests
  assert.equal(updated.length, 3)
  assert.equal(updated.find(g => g.id === first.id).room, '')
  assert.equal(updated.find(g => g.id === other.id).room, '1102')
})

test('event owner can fill 300 blank room assignments without replacing identities', async (t) => {
  const { db, eventOwner } = await fixture(t)
  const rows = Array.from({ length: 300 }, (_, index) => ({
    id: 'guest-' + index, name: 'Sample Guest ' + index, previous: '',
    room: String(201 + Math.floor(index / 3)),
  }))
  await db.batch(rows.map(({ id, name }) => ({
    sql: "INSERT INTO guests(id,name,room) VALUES(?,?,'')", args: [id, name],
  })))
  await eventOwner.send({ action: 'importRooms', rows })
  const guests = (await eventOwner.snapshot()).guests
  assert.equal(guests.length, 301)
  const byId = new Map(guests.map(g => [g.id, g]))
  for (const { id, name, room } of rows) {
    assert.equal(byId.get(id).name, name)
    assert.equal(byId.get(id).room, room)
  }
})

const orderCommand = () => ({
  action: 'order', key: randomUUID(), room: '1101', note: '',
  items: [{ id: 'kurkure', name: 'Kurkure', price: 0, quantity: 1 }],
})

test('delivery and event owner share two order steps and cannot skip, cancel, or reopen', async (t) => {
  const { guest, delivery, second, eventOwner, full } = await fixture(t)
  for (const [pack, finish] of [[delivery, eventOwner], [eventOwner, second]]) {
    const { orderId: id } = await guest.send(orderCommand())
    const update = status => ({ action: 'status', id, status })
    await assert.rejects(pack.send(update('Delivered')), { status: 409 })
    await assert.rejects(pack.send(update('Cancelled')), { status: 403 })
    await assert.rejects(eventOwner.send({
      action: 'setGuestRoom', id: (await guest.snapshot()).guest.id, previous: '1101', room: '1102',
    }), { status: 409 })
    await pack.send(update('Preparing'))
    await assert.rejects(finish.send(update('Preparing')), { status: 409 })
    await assert.rejects(finish.send(update('On the way')), { status: 403 })
    await assert.rejects(full.send(update('Delivered')), { status: 409 })
    await finish.send(update('Delivered'))
    assert.equal((await guest.snapshot()).orders.find(o => o.id === id).status, 'Delivered')
    await assert.rejects(pack.send(update('Delivered')), { status: 409 })
    await assert.rejects(finish.send({ ...update('On the way'), correction: true }), { status: 403 })
  }
  const { orderId: id } = await guest.send({ ...orderCommand(), scheduledFor: Date.now() + 3600000 })
  const early = { action: 'status', id, status: 'Preparing' }
  await assert.rejects(delivery.send(early), { status: 409 })
  await assert.rejects(eventOwner.send({ ...early, confirmEarly: true }), { status: 403 })
})

test('two delivery sessions see the same placed order, with one push per subscribed staff phone', async (t) => {
  const f = await fixture(t)
  const viewers = [f.delivery, f.second, f.eventOwner]
  const recipients = []
  for (const viewer of viewers) {
    await viewer.alerts({ action: 'orderConfig' })
    const endpoint = 'https://fcm.googleapis.com/fcm/send/' + randomUUID()
    const keys = { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') }
    await viewer.alerts({ action: 'subscribeOrders', subscription: { endpoint, keys } })
    recipients.push(endpoint)
  }
  const order = orderCommand()
  const { orderId } = await f.guest.send(order)
  await f.guest.send(order)
  assert.equal(f.jobs.length, 1)
  for (const viewer of viewers) assert.equal((await viewer.snapshot()).orders[0].id, orderId)
  const sent = []
  const capture = async ({ endpoint }, payload) => {
    sent.push(endpoint)
    assert.deepEqual(JSON.parse(payload), { id: orderId, order: true })
  }
  await deliverPush(f.store, f.jobs[0], f.enqueue, capture)
  await deliverPush(f.store, f.jobs[0], f.enqueue, capture)
  assert.deepEqual(sent.sort(), recipients.sort())
  const removed = new RoomService(f.db, f.owner, undefined, {}, undefined,
    { delivery: f.staff.delivery.slice(1), eventOwner: f.staff.eventOwner })
  assert.equal((await removed.snapshot(f.delivery.token)).body.role, null)
  assert.equal((await removed.snapshot(f.second.token)).body.team, 'delivery')
})
