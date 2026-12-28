import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createClient } from '@libsql/client'
import { createService } from '../server/http.mjs'
import production from '../api/service.mjs'
import { teams } from '../server/wedding.mjs'
import { RoomService } from '../server/room-service.mjs'
import { deliverPush, queueOptions } from '../server/delivery.mjs'
import { generateRequestDetails, generateVAPIDKeys } from 'web-push'

const host = 'wedding.example'
const origin = 'https://' + host
const guestLogin = { action: 'login', mobile: '+12025550104', password: 'blue lake garden 7' }
const otherLogin = { action: 'login', mobile: '9000000307', password: '🏖️' }
const provision = ({ mobile }) => ({ stay: { mobile } })
const tea = {
  name: 'Tea',
  price: 0,
  category: 'Drinks',
  description: 'One pot',
  photo: 'chai',
  available: true,
}
const staples = [
  ['kurkure', 'Kurkure', 'Snacks'],
  ['bhujia', 'Bhujia', 'Snacks'],
  ['goodday', 'Good Day', 'Snacks'],
  ['tictac', 'Tic Tac', 'Snacks'],
  ['aampanna', 'Aam Panna', 'Drinks'],
  ['coffee', 'Coffee', 'Drinks'],
  ['water', 'Drinking Water', 'Drinks'],
  ['dairymilk', 'Dairy Milk', 'Chocolates'],
  ['wipes', 'Wet Wipes', 'Essentials'],
  ['lipbalm', 'Lip Balm', 'Essentials'],
  ['bandaid', 'Band-Aid', 'Essentials'],
  ['crocin', 'Crocin', 'Essentials'],
  ['ors', 'ORS', 'Essentials'],
  ['dental', 'Dental Kit', 'Essentials'],
  ['pads', 'Sanitary Pads', 'Essentials'],
  ['hairties', 'Hair Ties', 'Essentials'],
  ['pins', 'Safety Pins', 'Essentials'],
  ['tape', 'Fashion Tape', 'Essentials'],
  ['sewing', 'Sewing Kit', 'Essentials'],
  ['cable', 'Charging Cable', 'Essentials'],
  ['powerbank', 'Powerbank', 'Essentials'],
]

async function request(handler, data, headers = {}, ip = '127.0.0.1', url = '/api/service') {
  const req = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : [])
  req.url = url
  req.body = undefined
  req.method = data ? 'POST' : 'GET'
  req.socket = { remoteAddress: ip }
  req.headers = { host, origin, 'content-type': 'application/json', ...headers }
  const meta = {}
  let body
  const response = {
    setHeader(name, value) {
      meta[name] = value
    },
    end(raw) {
      if (raw) body = JSON.parse(raw)
    },
  }
  await handler(req, response)
  assert.equal(meta['Cache-Control'], 'private, no-store')
  return { body, status: response.statusCode, cookie: meta['Set-Cookie'], etag: meta.ETag }
}

// Independent callers share the file, exactly as a guest and the desk do.
// Temporary data is isolated from the local demo and any configured remote service.
function fixture(t, options) {
  const path = mkdtempSync(join(tmpdir(), 'service-'))
  const url = pathToFileURL(join(path, 'test.db')).href
  const db = createClient({ url })
  const adminSecret = randomUUID()
  t.after(() => {
    db.close()
    rmSync(path, { recursive: true, force: true })
  })
  const handler = createService({ db, adminSecret, ...options })
  const client = () => {
    let actor, cookie
    const send = async (data, status = 200, headers, url) => {
      const response = await request(handler, data, {
        cookie,
        'x-service-actor': actor,
        ...headers,
      }, undefined, url)
      assert.equal(response.status, status, JSON.stringify(response.body))
      if (response.cookie) cookie = response.cookie.split(';')[0]
      const body = response.body
      if (body.role) actor = body.guest?.id || body.role
      if (status !== 200) assert.deepEqual(Object.keys(body), ['error'])
      return body
    }
    return {
      send,
      batch: (data, status) => send(data, status, {}, '/api/service?guests=1'),
      login: (code, status) => send({ action: 'login', code }, status),
      staffLogin: (code = adminSecret) => send({ action: 'login', code, staff: true }),
      get cookie() {
        return cookie
      },
    }
  }
  return { url, db, adminSecret, handler, client }
}

// Private features are enabled for a particular room session by the front desk.
async function approvedGuest(phone, staff, login = guestLogin) {
  const room = await phone.send(login)
  assert.equal(room.roomOnly, true)
  await phone.send({ action: 'requestAccess' })
  await staff.send({ action: 'approveDevice', id: room.guest.id })
  const profile = await phone.send()
  assert.equal(profile.role, 'guest')
  assert.ok(!profile.roomOnly)
  return profile
}

async function assignedRoom(t, options) {
  const f = fixture(t, options)
  const staff = f.client()
  const admin = await staff.staffLogin()
  assert.equal(admin.role, 'admin')
  assert.deepEqual(admin.guests, [])
  const added = await staff.send({ action: 'saveGuest', name: 'Guest one', room: 'Suite 42', ...provision(guestLogin) })
  assert.equal(added.issuedCode, undefined)
  return { ...f, staff, id: added.guests[0].id }
}

async function setup(t, options) {
  const f = await assignedRoom(t, options)
  const { staff, id } = f
  const guest = f.client()
  const info = await approvedGuest(guest, staff)
  assert.equal(info.guest.id, id)
  const saved = await staff.send({ action: 'saveProduct', product: tea })
  const product = saved.products.find((p) => p.name === tea.name)
  const order = {
    action: 'order',
    key: randomUUID(),
    room: 'Suite 42',
    destination: 'room',
    note: 'Knock once',
    items: [{ id: product.id, name: product.name, price: product.price, quantity: 2 }],
  }
  return { ...f, guest, product, order }
}

test('production fails closed without configuration and never offers local credentials', async (t) => {
  const previous = process.env.ROOM_SERVICE_DB_KEY
  delete process.env.ROOM_SERVICE_DB_KEY
  try {
    const closed = await request(production)
    assert.equal(closed.status, 503)
    assert.deepEqual(Object.keys(closed.body), ['error'])
  } finally {
    if (previous !== undefined) process.env.ROOM_SERVICE_DB_KEY = previous
  }
  const { db, handler, client, adminSecret } = fixture(t)
  assert.deepEqual((await request(handler)).body, { role: null })
  await client().login('ROYAL-DESK', 401)
  await client().login('ROYAL-204', 401)
  const demo = createService({ db, adminSecret, demo: { codes: { staff: 'staff' } } })
  assert.equal((await request(demo)).status, 403)
  assert.equal((await request(demo, null, { host: 'localhost' }, '192.0.2.4')).status, 403)
  assert.equal((await request(demo, null, { host: '[::1]:5174' }, '::1')).body.demo, true)
})

test('staff login limits failures and enforces HTTPS same-origin writes', async (t) => {
  const { handler, adminSecret } = fixture(t)
  const login = { action: 'login', code: adminSecret, staff: true }
  for (const bad of [undefined, 'https://other.example', 'http://wedding.example']) {
    assert.equal((await request(handler, login, { origin: bad })).status, 403)
  }
  assert.equal((await request(handler, login, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await request(handler, { ...login, extra: '0'.repeat(17000) })).status, 413)
  const authorized = await request(handler, login)
  assert.match(
    authorized.cookie,
    /^__Host-royal_service=[\w-]{43}; Max-Age=28800; Path=\/; HttpOnly; SameSite=Strict; Secure$/,
  )
  const wrong = { ...login, code: '204' }
  for (let i = 0; i < 5; i++) assert.equal((await request(handler, wrong)).status, 401)
  assert.equal((await request(handler, login)).status, 429)
  assert.equal((await request(handler, login, {}, '192.0.2.3')).status, 200)
})

test('staff-only login rejects guest codes and preserves the guest session until success', async (t) => {
  const { handler, guest, id, adminSecret } = await setup(t)
  const headers = { cookie: guest.cookie }
  const login = { action: 'login', staff: true, code: '42' }
  const denied = await request(handler, login, headers)
  assert.equal(denied.status, 401)
  assert.equal(denied.cookie, undefined)
  assert.equal((await guest.send()).guest.id, id)
  const allowed = await request(handler, { ...login, code: adminSecret }, headers)
  assert.equal(allowed.status, 200)
  assert.equal(allowed.body.role, 'admin')
  assert.deepEqual(await guest.send(), { role: null })
})

const roomLogin = { action: 'login', roomLogin: true, code: '42', name: 'Guest one' }
const unifiedLogin = (code, name) => ({ action: 'login', unified: true, code, name })

test('guest registration and login use the same complete mobile number across phone formats', async (t) => {
  const { client } = fixture(t)
  const desk = client()
  await desk.staffLogin()
  const guest = { action: 'saveGuest', name: 'Phone formats', room: '307' }
  const saved = await desk.send({ ...guest, stay: { mobile: '090000 00307' } })
  assert.equal(saved.guests[0].stay.mobile, '+919000000307')
  await desk.send({ ...guest, name: 'Duplicate', stay: { mobile: '0091 90000.00307' } }, 409)
  for (const mobile of ['9000000307', '91 90000-00307', '09000000307', '0091 90000.00307', '+91\u00a090000\u202f00307']) {
    const phone = client()
    const result = await phone.send({ ...otherLogin, mobile })
    assert.equal(result.guest.room, '307')
    assert.equal((await phone.send()).guest.id, result.guest.id)
  }
  const distinct = await client().send({ ...otherLogin, mobile: '+1 9000000307' })
  assert.equal(distinct.guest.room, '', 'matching national digits do not grant another country’s room')
  for (const mobile of ['9000000307x', '1239000000307', '0091 90000003070']) {
    await client().send({ ...otherLogin, mobile }, 401)
  }
})

test('a new mobile signs in without staff or OTP and only the first password persists', async (t) => {
  const { client, db, adminSecret } = fixture(t)
  const phone = client()
  const login = { ...otherLogin, password: '!' }
  for (const extra of [{ password: '' }, { password: '   ' }, { room: '204' }, { name: 'Other' }])
    await phone.send({ ...login, ...extra }, 401)
  assert.equal(phone.cookie, undefined)
  const first = await phone.send(login)
  assert.equal(first.role, 'guest')
  assert.equal(first.roomOnly, true)
  assert.equal(first.guest.room, '')
  assert.deepEqual(first.directory, [])
  assert.deepEqual(first.orders, [])
  await phone.send({ action: 'saveGuest', room: '204', name: 'Other' }, 403)
  await phone.send({
    action: 'order', key: randomUUID(), room: '204',
    items: [{ ...first.products[0], quantity: 1 }],
  }, 409)
  await phone.send({ action: 'logout' })
  const restarted = createService({ db, adminSecret })
  const formatted = { ...login, mobile: '+91 90000 00307' }
  assert.equal((await request(restarted, { ...formatted, password: 'different' })).status, 401)
  const again = await request(restarted, formatted)
  assert.equal(again.status, 200)
  assert.equal(again.body.guest.room, '')
  const { guests } = await client().staffLogin()
  assert.equal(guests.length, 1)
  assert.equal(guests[0].stay.mobile, '+919000000307')
  assert.equal(guests[0].name, '')
  assert.equal(guests[0].room, '')
})

test('the signup limit on shared Wi-Fi leaves returning guests signed in and allows retries after expiry', async (t) => {
  const { client, db } = fixture(t)
  const phone = client()
  const first = await phone.send(guestLogin)
  await db.execute("UPDATE attempts SET failures=360 WHERE ipHash LIKE 'signup:%'")
  await client().send(otherLogin, 429)
  assert.equal((await phone.send()).guest.id, first.guest.id)
  assert.equal((await client().send(guestLogin)).role, 'guest')
  assert.equal((await client().staffLogin()).guests.length, 1)
  await db.execute("UPDATE attempts SET expires=0 WHERE ipHash LIKE 'signup:%'")
  assert.equal((await client().send(otherLogin)).guest.room, '')
})

for (const method of ['edit', 'add', 'import']) {
  test('first room allocation via ' + method + ' updates the same signed-in guest', async (t) => {
    const { client, handler } = fixture(t)
    const phone = client(), staff = client()
    await staff.staffLogin()
    const admin = await request(handler, undefined, { cookie: staff.cookie })
    const pending = await phone.send(otherLogin)
    const refreshed = await request(handler, undefined, { cookie: staff.cookie, 'if-none-match': admin.etag })
    assert.equal(refreshed.status, 200)
    const [guest] = refreshed.body.guests
    assert.equal(guest.stay.mobile, '+919000000307')
    const { cookie } = phone
    const { etag } = await request(handler, undefined, { cookie })
    const name = 'New arrival', mobile = '+91 90000 00307', room = '307'
    if (method === 'import') {
      const replay = await staff.send({ action: 'importGuests', rows: [{ name: '', room: '', mobile }] })
      assert.deepEqual(replay.guests, [guest])
    }
    const command = method === 'import'
      ? { action: 'importGuests', rows: [{ row: 2, name, room, mobile }] }
      : { action: 'saveGuest', id: method === 'edit' ? guest.id : undefined, name, room, stay: { mobile } }
    const saved = await staff.send(command)
    assert.equal(saved.guests.length, 1)
    assert.equal(saved.guests[0].id, guest.id)
    assert.equal(saved.guests[0].name, name)
    const changed = await request(handler, undefined, { cookie, 'if-none-match': etag })
    assert.equal(changed.status, 200)
    assert.equal(changed.body.guest.id, pending.guest.id)
    assert.equal(changed.body.guest.room, room)
    assert.equal(changed.body.roomOnly, true)
    assert.deepEqual(changed.body.directory, [])
    await client().send({ ...otherLogin, password: 'wrong' }, 401)
    assert.equal((await client().send(otherLogin)).guest.room, room)
    await staff.send({ action: 'revoke', id: guest.id })
    assert.deepEqual(await phone.send(), { role: null })
    await phone.send({ ...otherLogin, password: 'fresh' }, 401)
    assert.equal((await staff.send()).guests.length, 1)
  })
}

test('a registered phone chooses a password on first sign-in with no signup, OTP or room field', async (t) => {
  const { staff, client, db, handler, id } = await assignedRoom(t)
  const phone = client()
  await phone.send({ ...guestLogin, action: 'signup', name: 'Guest one' }, 400)
  const failure = await phone.send({ ...guestLogin, mobile: '9000000100x' }, 401)
  for (const password of [undefined, null, 42, {}, '', '  \t ', 's'.repeat(257)]) {
    await phone.send({ ...guestLogin, password }, 401)
  }
  await phone.send({ action: 'login', room: '42' }, 401)
  await phone.send({ action: 'login', room: '42', mobile: guestLogin.mobile }, 401)
  await phone.send({ ...guestLogin, room: 'Suite 42' }, 401)
  assert.equal(phone.cookie, undefined)
  assert.deepEqual((await db.execute('SELECT * FROM guestLogins')).rows, [])
  const result = await phone.send(guestLogin)
  const stored = (await db.execute('SELECT * FROM guestLogins')).rows
  assert.equal(stored.length, 1)
  assert.equal(stored[0].guestId, id)
  const { salt, verifier } = stored[0]
  assert.ok(salt && verifier)
  assert.ok(!JSON.stringify(stored).includes(guestLogin.password))
  assert.deepEqual(await client().send({ ...guestLogin, password: 'wrong' }, 401), failure)
  assert.deepEqual((await db.execute('SELECT * FROM guestLogins')).rows, stored)
  assert.equal(result.role, 'guest')
  assert.equal(result.roomOnly, true)
  assert.equal(result.guest.room, 'Suite 42')
  assert.equal(result.signup, undefined)
  assert.deepEqual(result.directory, [])
  assert.ok(!JSON.stringify(result).includes(guestLogin.mobile))
  assert.equal((await request(handler, undefined, { cookie: phone.cookie })).body.guest.room, 'Suite 42')
  const admin = await staff.send()
  assert.equal(admin.guests.length, 1)
  assert.equal(admin.signups, undefined)
  assert.equal(admin.guests[0].accessRequests, undefined)
  const snapshots = JSON.stringify([admin, result])
  for (const value of [guestLogin.password, salt, verifier]) assert.ok(!snapshots.includes(value))
})

test('guest sessions last thirty days, including across a restart, and expire on the server', async (t) => {
  const { handler, adminSecret, db, id } = await assignedRoom(t)
  const start = Date.now()
  const response = await request(handler, { ...guestLogin, password: 'a' })
  assert.equal(response.status, 200)
  assert.match(response.cookie, /^__Host-royal_service=[\w-]{43}; Max-Age=2592000; Path=\/; HttpOnly; SameSite=Strict; Secure$/)
  const headers = { cookie: response.cookie.split(';')[0] }
  const { rows: [{ expires }] } = await db.execute({ sql: 'SELECT expires FROM sessions WHERE guestId=?', args: [id] })
  assert.ok(expires >= start + 2592000000 && expires <= Date.now() + 2592000000)
  const restarted = createService({ db, adminSecret })
  assert.equal((await request(restarted, undefined, headers)).body.guest.id, response.body.guest.id)
  await db.execute({ sql: 'UPDATE sessions SET expires=0 WHERE guestId=?', args: [id] })
  assert.deepEqual((await request(restarted, undefined, headers)).body, { role: null })
  assert.equal((await request(restarted, { ...guestLogin, password: 'b' })).status, 401)
  assert.equal((await request(restarted, { ...guestLogin, password: 'a' })).status, 200)
})

test('only hospitality and owner can reset a password and sign out all devices for that guest', async (t) => {
  const teamSecrets = { hospitality: randomUUID(), transport: randomUUID() }
  const { guest, client, staff, db, id } = await setup(t, { teamSecrets })
  const desk = client(), transport = client(), second = client(), neighbor = client()
  await desk.staffLogin(teamSecrets.hospitality)
  await transport.staffLogin(teamSecrets.transport)
  await second.send(guestLogin)
  await staff.send({ action: 'saveGuest', name: 'Guest two', room: 'Suite 42', ...provision(otherLogin) })
  const roommate = { ...otherLogin, password: guestLogin.password }
  await neighbor.send(roommate)
  const { rows } = await db.execute('SELECT salt, verifier FROM guestLogins')
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].salt, rows[1].salt)
  assert.notEqual(rows[0].verifier, rows[1].verifier)
  const reset = { action: 'resetGuestPassword', id }
  await guest.send(reset, 403)
  await transport.send(reset, 403)
  await client().send(reset, 401)
  await client().send({ ...guestLogin, password: 'other' }, 401)
  assert.equal((await guest.send()).role, 'guest')
  await desk.send(reset)
  assert.deepEqual(await guest.send(), { role: null })
  assert.deepEqual(await second.send(), { role: null })
  const login = { ...guestLogin, password: 'x'.repeat(256) }
  assert.equal((await guest.send(login)).roomOnly, true)
  await client().send(guestLogin, 401)
  await staff.send(reset)
  assert.deepEqual(await guest.send(), { role: null })
  assert.equal((await second.send(guestLogin)).guest.room, 'Suite 42')
  assert.equal((await neighbor.send()).role, 'guest')
  await client().send(otherLogin, 401)
  assert.equal((await client().send(roommate)).guest.room, 'Suite 42')
})

const deleteGuest = ({ id, deleteVersion }) => ({ action: 'deleteGuest', id, version: deleteVersion })

test('only a full admin can delete a reviewed guest and sign out their devices without affecting roommates', async (t) => {
  const staffCodes = { hospitality: [randomUUID()], eventOwner: [randomUUID()], delivery: [randomUUID()] }
  const { client, staff, id, db, addPhone } = await alertFixture(t, { staffCodes })
  const guest = client(), roommate = client()
  const profile = await approvedGuest(guest, staff)
  assert.equal(profile.guest.deleteVersion, undefined)
  const second = await addPhone()
  await second.alerts()
  await second.subscribe()
  await staff.send({ action: 'saveGuest', name: 'Guest two', room: '42', ...provision(otherLogin) })
  assert.deepEqual((await roommate.send(otherLogin)).sharedWith, ['Guest one'])
  const version = async () => deleteGuest((await staff.send()).guests.find(g => g.id === id))
  const reviewed = await version()
  assert.ok(reviewed.version)
  await guest.send(reviewed, 403)
  await client().send(reviewed, 401)
  for (const [code] of Object.values(staffCodes)) {
    const desk = client()
    const snapshot = await desk.staffLogin(code)
    assert.ok(snapshot.guests.every(g => !g.deleteVersion))
    await desk.send(reviewed, 403)
  }
  await staff.send({ action: 'saveStay', id, stay: { arrival: { time: '4 PM' } } })
  await staff.send(reviewed, 409)
  await staff.send({ action: 'deleteGuest', id }, 409)
  assert.equal((await guest.send()).role, 'guest')
  const current = await version()
  const after = await staff.send(current)
  assert.deepEqual(after.guests.map(g => g.name), ['Guest two'])
  assert.equal(after.pushSubscribers, 0)
  for (const phone of [guest, second.phone]) assert.deepEqual(await phone.send(), { role: null })
  assert.deepEqual((await roommate.send()).sharedWith, [])
  for (const table of ['stays', 'guestLogins', 'sessions']) {
    assert.equal((await db.execute({ sql: `SELECT 1 FROM ${table} WHERE guestId=?`, args: [id] })).rows.length, 0)
  }
  await staff.send(current, 404)
})

test('delete guest accepts phone-only and revoked accounts and frees the number for a new account', async (t) => {
  const { client } = fixture(t)
  const staff = client()
  await staff.staffLogin()
  await client().send(guestLogin)
  const [pending] = (await staff.send()).guests
  assert.equal(pending.name, '')
  assert.deepEqual((await staff.send(deleteGuest(pending))).guests, [])
  await client().send({ ...guestLogin, password: 'new' })
  const [fresh] = (await staff.send()).guests
  assert.notEqual(fresh.id, pending.id)
  const [revoked] = (await staff.send({ action: 'revoke', id: fresh.id })).guests
  await staff.send(deleteGuest(fresh), 409)
  assert.deepEqual((await staff.send(deleteGuest(revoked))).guests, [])
  await staff.send({ action: 'restore', id: revoked.id }, 404)
})

test('delete guest blocks open work and keeps closed history separate from a new signup', async (t) => {
  const { staff, guest, order, id, client, db } = await setup(t)
  const { orderId } = await guest.send(order)
  const remove = async (status) => staff.send(deleteGuest((await staff.send()).guests[0]), status)
  await remove(409)
  await guest.send({ action: 'status', id: orderId, status: 'Cancelled' })
  const { requests: [ticket] } = await guest.send({ action: 'request', request: { kind: 'towels', note: '' } })
  await remove(409)
  await staff.send({ action: 'updateRequest', id: ticket.id, status: 'Completed' })
  const after = await remove(200)
  assert.deepEqual(after.guests, [])
  assert.equal(after.orders[0].id, orderId)
  assert.equal(after.orders[0].status, 'Cancelled')
  assert.equal(after.requests[0].id, ticket.id)
  assert.equal(after.requests[0].status, 'Completed')
  await staff.send({ action: 'restore', id }, 404)
  await staff.send({ action: 'saveGuest', id, name: 'Old guest', room: '42' }, 404)
  await staff.send({ action: 'saveStay', id, stay: { mobile: guestLogin.mobile } }, 404)
  const fresh = await client().send({ ...guestLogin, password: 'new account' })
  assert.equal(fresh.guest.room, '')
  assert.equal(fresh.guest.name, '')
  assert.deepEqual(fresh.orders, [])
  assert.deepEqual(fresh.requests, [])
  assert.notEqual((await staff.send()).guests[0].id, id)
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows, [])
})

const selection = guests => guests.map(({ id, deleteVersion: version }) => ({ id, version }))
const batchActions = ['deleteGuests', 'resetGuestPasswords']

test('only a full admin may submit an explicit, unique, reviewed guest selection', async (t) => {
  const staffCodes = { hospitality: [randomUUID()], eventOwner: [randomUUID()], delivery: [randomUUID()] }
  const { client, staff, guest } = await setup(t, { staffCodes })
  const before = (await staff.send()).guests
  const [item] = selection(before)
  const desks = []
  for (const [code] of Object.values(staffCodes)) {
    const desk = client()
    await desk.staffLogin(code)
    desks.push(desk)
  }
  for (const action of batchActions) {
    const command = { action, guests: [item] }
    await client().batch(command, 401)
    for (const actor of [guest, ...desks]) await actor.batch(command, 403)
    for (const guests of [undefined, [], [null], [item, item], [{ id: item.id }], [item.id]]) {
      await staff.batch({ action, guests }, 400)
    }
    await staff.batch({ action, guests: [item, { ...item, id: randomUUID() }] }, 409)
    await staff.batch({ action, guests: [{ ...item, version: 'stale' }] }, 409)
  }
  await staff.batch({ action: 'deleteGuest', ...item }, 400)
  assert.deepEqual((await staff.send()).guests, before)
  assert.equal((await guest.send()).role, 'guest')
})

test('500 selected accounts reset and delete together, leaving unselected guests and their sessions intact', async (t) => {
  const { client, handler, staff, id, db } = await assignedRoom(t)
  const keeper = client(), first = client(), secondDevice = client(), last = client()
  await keeper.send(guestLogin)
  const rows = Array.from({ length: 500 }, (_, i) => ({
    row: i + 2, name: 'Test Guest ' + i, mobile: String(9000010000 + i), room: String(101 + Math.floor(i / 2)),
  }))
  const imported = await staff.batch({ action: 'importGuests', rows })
  const headers = { cookie: staff.cookie }
  const { etag } = await request(handler, undefined, headers)
  assert.ok(etag)
  const login = { ...guestLogin, mobile: rows[0].mobile }
  await first.send(login)
  const updated = await request(handler, undefined, { ...headers, 'if-none-match': etag })
  assert.equal(updated.status, 200)
  await secondDevice.send(login)
  await last.send({ ...guestLogin, mobile: rows.at(-1).mobile })
  const current = (await staff.send()).guests
  const selected = list => selection(list.filter(g => g.id !== id))
  assert.equal(selected(current).length, 500)
  for (const action of batchActions) {
    await staff.batch({ action, guests: selection(current) }, 400)
    await staff.batch({ action, guests: selected(imported.guests) }, 409)
  }
  const reset = { action: 'resetGuestPasswords', guests: selected(current) }
  await staff.send(reset, 413)
  const identity = list => list.map(g => [g.id, g.name, g.room, g.stay.mobile])
  assert.deepEqual(identity((await staff.batch(reset)).guests), identity(current))
  for (const phone of [first, secondDevice, last]) assert.deepEqual(await phone.send(), { role: null })
  assert.deepEqual((await db.execute('SELECT guestId FROM guestLogins')).rows.map(g => g.guestId), [id])
  assert.equal((await first.send({ ...login, password: 'new' })).guest.room, rows[0].room)
  await client().send(login, 401)
  await staff.batch(reset, 409)
  assert.equal((await first.send()).role, 'guest')
  const remove = { action: 'deleteGuests', guests: selected((await staff.send()).guests) }
  assert.deepEqual((await staff.batch(remove)).guests, current.filter(g => g.id === id))
  await staff.batch(remove, 409)
  assert.deepEqual(await first.send(), { role: null })
  assert.equal((await keeper.send()).role, 'guest')
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows, [])
})

test('an ineligible or changed account cancels the whole password reset', async (t) => {
  const { staff, guest, client, id } = await setup(t)
  const added = await staff.send({ action: 'saveGuest', name: 'Guest two', room: '42' })
  const other = added.guests.find(g => g.id !== id)
  const reset = list => staff.batch({ action: 'resetGuestPasswords', guests: selection(list) }, 409)
  await reset(added.guests)
  const updated = await staff.send({ action: 'saveStay', id: other.id, ...provision(otherLogin) })
  await staff.send({ action: 'saveStay', id: other.id, stay: { wing: 'West' } })
  await reset(updated.guests)
  await staff.send({ action: 'revoke', id: other.id })
  await reset((await staff.send()).guests)
  assert.equal((await guest.send()).role, 'guest')
  await client().send({ ...guestLogin, password: 'wrong' }, 401)
})

test('code-only sign-in rejects batch password resets', async (t) => {
  const { staff } = await assignedRoom(t, { smsOtp: {} })
  await staff.batch({ action: 'resetGuestPasswords', guests: selection((await staff.send()).guests) }, 409)
})

test('one open order or request blocks the entire deletion, then only closed history remains', async (t) => {
  const { staff, guest, client, order, id, db } = await setup(t)
  const other = client()
  await other.send(otherLogin)
  const guests = selection((await staff.send()).guests)
  const remove = { action: 'deleteGuests', guests: [guests.find(g => g.id !== id), guests.find(g => g.id === id)] }
  const { orderId } = await guest.send(order)
  await staff.batch(remove, 409)
  await guest.send({ action: 'status', id: orderId, status: 'Cancelled' })
  const { requests: [ticket] } = await guest.send({ action: 'request', request: { kind: 'towels', note: '' } })
  await staff.batch(remove, 409)
  for (const phone of [guest, other]) assert.equal((await phone.send()).role, 'guest')
  await staff.send({ action: 'updateRequest', id: ticket.id, status: 'Completed' })
  const after = await staff.batch(remove)
  assert.deepEqual(after.guests, [])
  assert.equal(after.orders[0].id, orderId)
  assert.equal(after.requests[0].id, ticket.id)
  for (const phone of [guest, other]) assert.deepEqual(await phone.send(), { role: null })
  assert.deepEqual((await db.execute('SELECT guestId FROM deletedGuests')).rows.map(g => g.guestId), [id])
  assert.deepEqual((await db.execute('PRAGMA foreign_key_check')).rows, [])
})

test('the server supplies the room with exact leading zeros, wing letters and suffixes', async (t) => {
  const { staff, client } = await assignedRoom(t)
  const phone = client()
  const guest = { action: 'saveGuest', name: 'Guest two', ...provision(otherLogin) }
  for (const [assigned, formatted, wrong] of [
    ['Suite 007', '007', '7'],
    ['A-007', 'a-007', '007'],
    ['A-007', 'A-007', 'B-007'],
    ['307B', '307b', '307'],
  ]) {
    const saved = await staff.send({ ...guest, room: assigned })
    guest.id = saved.guests.find(g => g.name === guest.name).id
    await phone.send({ ...otherLogin, room: wrong }, 401)
    await phone.send({ ...otherLogin, room: formatted }, 401)
    const result = await phone.send(otherLogin)
    assert.equal(result.guest.room, assigned)
    await phone.send({ action: 'logout' })
  }
})

test('a guest’s mobile and password resolve only their assigned room and preserve device privacy', async (t) => {
  const { client, staff, id, handler } = await assignedRoom(t)
  const phone = client()
  await staff.send({ action: 'saveGuest', name: 'Guest two', room: 'A-007', ...provision(otherLogin) })
  const first = await phone.send({ ...otherLogin, mobile: '+91 (90000) 00307' })
  assert.equal(first.role, 'guest')
  assert.equal(first.roomOnly, true)
  assert.equal(first.guest.room, 'A-007')
  assert.equal(first.guest.name, 'Guest two')
  const cookie = phone.cookie
  const failure = await phone.send({ ...guestLogin, room: 'A-007' }, 401)
  assert.deepEqual(await phone.send({ ...otherLogin, password: 'wrong' }, 401), failure)
  assert.equal(phone.cookie, cookie)
  assert.equal((await phone.send()).guest.id, first.guest.id)
  const shared = await phone.send(guestLogin)
  assert.equal(shared.roomOnly, true)
  assert.equal(shared.guest.name, 'Guest one')
  assert.equal(shared.guest.room, 'Suite 42')
  assert.deepEqual(shared.directory, [])
  assert.equal((await request(handler, undefined, { cookie })).body.role, null)
  await phone.send({ action: 'requestAccess' })
  await staff.send({ action: 'approveDevice', id: shared.guest.id })
  assert.equal((await phone.send()).guest.id, id)
  await staff.send({ action: 'revoke', id })
  assert.equal((await phone.send()).role, null)
})

test('one sign-in recognizes owner, team and individual codes and respects revocation', async (t) => {
  const adminPin = 'desk-' + randomUUID()
  const teamSecrets = { mart: randomUUID() }
  const person = randomUUID()
  const { client, db, adminSecret } = await assignedRoom(t, {
    adminPin, teamSecrets, staffCodes: { hotel: [person] },
  })
  const rotated = createService({ db, adminSecret, adminPin, teamSecrets })
  for (const [code, team] of [
    [adminSecret, 'owner'], [adminPin, 'owner'], [teamSecrets.mart, 'mart'], [person, 'hotel'],
  ]) {
    const phone = client()
    const result = await phone.send(unifiedLogin(code))
    assert.equal(result.role, 'admin')
    assert.equal(result.team, team)
    assert.ok(!JSON.stringify(result).includes(code))
    if (team !== 'owner') {
      assert.deepEqual(result.guests, [])
      await phone.send({ action: 'saveGuest', name: 'Guest', room: '100' }, 403)
    }
    const fresh = await request(rotated, undefined, { cookie: phone.cookie })
    if (code === person) assert.equal(fresh.body.role, null)
    else assert.equal(fresh.body.team, team)
  }
})

test('one sign-in fails closed on mixed modes and ambiguous legacy credentials', async (t) => {
  const number = '123456789012345678901234'
  const { client, staff, adminSecret } = await assignedRoom(t, { teamSecrets: { hotel: number } })
  await staff.send({ action: 'saveGuest', name: 'Example', room: number })
  const phone = client()
  const failure = await phone.send(unifiedLogin('404'), 401)
  for (const login of [
    unifiedLogin('unknown-code'),
    unifiedLogin(adminSecret, 'Guest one'),
    unifiedLogin(number),
    { ...unifiedLogin(adminSecret), staff: true },
    { ...unifiedLogin('42'), staff: false },
    { ...unifiedLogin('42'), roomLogin: true },
  ]) {
    assert.deepEqual(await phone.send(login, 401), failure)
    assert.equal(phone.cookie, undefined)
  }
  assert.equal((await client().staffLogin(number)).team, 'hotel')
  await client().login(number, 401)
})

test('one sign-in counts mistyped codes against existing independent staff and guest limits', async (t) => {
  const { client, adminSecret } = await assignedRoom(t)
  const phone = client()
  for (let i = 0; i < 5; i++) await phone.send(unifiedLogin(adminSecret + 'x'), 401)
  await phone.send(unifiedLogin(adminSecret), 429)
  await phone.send({ action: 'login', staff: true, code: adminSecret }, 429)
  assert.equal((await phone.send(guestLogin)).roomOnly, true)
  for (let i = 0; i < 15; i++) await phone.send(unifiedLogin('404'), 401)
  await phone.send(guestLogin, 429)
  await phone.send(roomLogin, 429)
})

test('each shared-room guest signs in independently and cannot assume another identity', async (t) => {
  const { staff, client, order, adminSecret, id } = await setup(t)
  const phone = client()
  const roommate = { action: 'saveGuest', name: 'Guest two', room: order.room, ...provision(otherLogin) }
  await staff.send(roommate)
  await phone.send(roomLogin, 401)
  await phone.send(unifiedLogin('42', roommate.name), 401)
  assert.equal(phone.cookie, undefined)
  const wrong = await phone.send({ ...otherLogin, room: order.room }, 401)
  for (const attempt of [
    { name: 'Guest three' },
    { code: 'Pool' },
    { code: 'ROYAL-42' },
    { code: adminSecret },
    { staff: true },
    { unified: true },
  ]) {
    assert.deepEqual(await phone.send({ ...otherLogin, ...attempt }, 401), wrong)
  }
  const signedIn = await phone.send(otherLogin)
  assert.equal(signedIn.role, 'guest')
  assert.equal(signedIn.roomOnly, true)
  assert.equal(signedIn.guest.room, 'Suite 42')
  const { orderId } = await phone.send({ ...order, name: 'Guest one', guestId: id })
  const [received] = (await staff.send()).orders
  assert.equal(received.id, orderId)
  assert.equal(received.name, 'Guest two')
  assert.notEqual(received.guestId, id)
  await staff.send(roommate, 409)
  assert.equal((await client().send(otherLogin)).role, 'guest')
})

test('rejects login by room label and blocks normalized collisions even on edit and restore', async (t) => {
  const { staff, client, id, db } = await assignedRoom(t)
  await client().login('suite 42', 401)
  const duplicate = { action: 'saveGuest', name: 'GUEST   one', room: '42' }
  await staff.send(duplicate, 409)
  const second = await staff.send({ ...duplicate, room: '43' })
  const other = second.guests.find(g => g.id !== id)
  await staff.send({ ...duplicate, id: other.id }, 409)
  await staff.send({ action: 'revoke', id })
  await staff.send({ ...duplicate, id: other.id })
  await staff.send({ action: 'restore', id }, 409)
  // Preserve the fail-closed behavior for legacy collisions.
  await db.execute({ sql: 'UPDATE guests SET active=1 WHERE id=?', args: [id] })
  await client().send(roomLogin, 401)
})

test('room moves preserve the original service location and request retries create a single ticket', async (t) => {
  const { staff, guest, client, id, db } = await setup(t)
  const phone = client()
  await phone.send(guestLogin)
  const request = { action: 'request', requestId: randomUUID(), request: { kind: 'housekeeping', note: '' } }
  const first = await phone.send(request)
  assert.equal((await phone.send(request)).requests.length, 1)
  assert.equal((await phone.send(request)).requests[0].id, first.requests[0].id)
  const second = client()
  await second.send(guestLogin)
  await second.send(request, 409)
  await phone.send({ ...request, request: { kind: 'towels', note: '' } }, 409)
  for (const kind of ['lost', 'special', 'room'])
    await guest.send({ action: 'request', request: { kind, note: '    ' } }, 400)
  assert.equal((await staff.send()).requests.length, 1)
  const moved = await staff.send({ action: 'saveGuest', name: 'Guest one', id, room: '307' })
  assert.equal(moved.requests[0].room, 'Suite 42')
  assert.equal(moved.guests[0].room, '307')
  assert.equal((await db.execute('SELECT count(*) AS n FROM stayRequests')).rows[0].n, 1)
})

test('scheduled early fulfillment needs confirmation and an assignee, with reversible delivery', async (t) => {
  const { staff, guest, order, db } = await setup(t)
  const { orderId: id } = await guest.send({ ...order, scheduledFor: Date.now() + 3600_000 })
  const advance = (status, confirmEarly = true) => ({ action: 'status', id, status, confirmEarly })
  await staff.send(advance('Preparing', false), 409)
  await staff.send(advance('Preparing'))
  await staff.send(advance('On the way'), 409)
  await staff.send({ action: 'assign', id, assignee: 'Staff' })
  await staff.send(advance('On the way'))
  await staff.send(advance('Delivered', false), 409)
  await staff.send(advance('Delivered'))
  const undo = { ...advance('On the way'), correction: true, correctionReason: 'Incorrect tap' }
  await guest.send(undo, 409)
  await staff.send({ ...undo, correctionReason: '' }, 400)
  await staff.send(undo)
  assert.equal((await guest.send()).orders[0].status, 'On the way')
  assert.equal((await db.execute('SELECT reason FROM orderChanges')).rows[0].reason, 'Incorrect tap')
  await staff.send(advance('Cancelled'), 400)
  await staff.send({ ...advance('Cancelled'), cancelReason: 'Out of stock' })
  assert.equal((await guest.send()).orders[0].cancelReason, 'Out of stock')
  await staff.send(undo, 409)
})

test('new guest devices limit orders, cancellations and requests to the current session', async (t) => {
  const { guest, staff, id, order, client } = await setup(t)
  await staff.send({ action: 'saveStay', id, stay: { wifi: 'Private network' } })
  await guest.send({ action: 'listing', listed: true })
  const request = { action: 'request', request: { kind: 'towels', note: 'Private request' } }
  await guest.send(request)
  const privateOrder = { ...order, key: randomUUID() }
  const prior = await guest.send(privateOrder)
  const phone = client()
  const restricted = await phone.send(guestLogin)
  assert.equal(restricted.roomOnly, true)
  assert.equal(restricted.guest.room, order.room)
  assert.equal(restricted.guest.name, 'Guest one')
  assert.notEqual(restricted.guest.id, id)
  assert.deepEqual(restricted.orders, [])
  assert.deepEqual(restricted.directory, [])
  assert.deepEqual(restricted.requests ?? [], [])
  assert.equal(restricted.guest.stay?.wifi, undefined)
  await phone.send({ action: 'listing', listed: false }, 403)
  await phone.send({ action: 'rsvp', rsvp: 'yes' }, 403)
  const submitted = await phone.send({
    action: 'request',
    request: { kind: 'housekeeping', note: 'From this phone' },
  })
  assert.equal(submitted.requests.length, 1)
  const [own] = submitted.requests
  assert.equal(own.note, 'From this phone')
  assert.equal(own.guestId, restricted.guest.id)
  await staff.send({ action: 'updateRequest', id: own.id, status: 'Confirmed', reply: 'On the way' })
  assert.equal((await phone.send()).requests[0].reply, 'On the way')
  await phone.send({ ...order, room: '43' }, 409)
  await phone.send(privateOrder, 409)
  const cancel = (id) => ({ action: 'status', id, status: 'Cancelled' })
  await phone.send(cancel(prior.orderId), 404)
  const placed = await phone.send(order)
  assert.deepEqual(placed.orders.map((o) => o.id), [placed.orderId])
  assert.notEqual(placed.orders[0].guestId, id)
  assert.equal((await phone.send(order)).orderId, placed.orderId)
  assert.ok(!JSON.stringify(placed.orders).includes('Guest one'))
  const other = client()
  const second = await other.send(guestLogin)
  assert.notEqual(second.guest.id, restricted.guest.id)
  assert.deepEqual(second.orders, [])
  assert.deepEqual(second.requests, [])
  await other.send(order, 409)
  await other.send(cancel(placed.orderId), 404)
  assert.equal((await phone.send(cancel(placed.orderId))).orders[0].status, 'Cancelled')
  assert.equal((await guest.send()).orders.length, 2)
  assert.equal((await staff.send()).orders.length, 2)
})

test('moving or revoking a guest invalidates sessions without transferring access', async (t) => {
  const { staff, guest, id, client, order } = await setup(t)
  const phone = client()
  await phone.send(guestLogin)
  await staff.send({ action: 'saveGuest', id, name: roomLogin.name, room: 'A-204' })
  assert.equal((await phone.send()).role, null)
  await phone.send(order, 401)
  assert.equal((await guest.send()).role, null)
  await phone.send(roomLogin, 401)
  await phone.send({ ...guestLogin, password: 'changed' }, 401)
  assert.equal((await phone.send(guestLogin)).guest.room, 'A-204')
  await staff.send({ action: 'revoke', id })
  assert.equal((await phone.send()).role, null)
  await phone.send(guestLogin, 401)
})

test('legacy staff mode accepts the admin PIN independently and guest mode rejects it', async (t) => {
  const adminPin = 'desk-' + randomUUID().slice(0, 6)
  const { handler, guest, staff, client, adminSecret, id, order } = await setup(t, { adminPin })
  const login = { action: 'login', staff: true, code: adminPin }
  for (const attempt of [
    { ...login, staff: undefined },
    { ...login, staff: false },
    { ...login, roomLogin: true },
    { ...login, code: '42' },
    { ...login, code: 'ROYAL-42' },
    { ...login, code: adminPin + 'x' },
    { ...login, staff: false, code: adminSecret },
  ]) {
    const denied = await request(handler, attempt)
    assert.equal(denied.status, 401)
    assert.equal(denied.cookie, undefined)
  }
  await guest.send(order)
  const one = client()
  const two = client()
  for (const browser of [one, two]) {
    const signedIn = await browser.send(login)
    assert.equal(signedIn.role, 'admin')
    assert.equal(signedIn.team, 'owner')
    assert.equal(signedIn.guests[0].id, id)
    assert.equal(signedIn.orders[0].name, 'Guest one')
    assert.ok(!JSON.stringify(signedIn).includes(adminPin))
  }
  assert.notEqual(one.cookie, two.cookie)
  await one.send({ action: 'logout' })
  assert.equal((await one.send()).role, null)
  assert.equal((await two.send()).team, 'owner')
  const signedIn = await one.send(login)
  await one.send({ action: 'status', id: signedIn.orders[0].id, status: 'Preparing' })
  assert.equal((await staff.send()).orders[0].status, 'Preparing')
  assert.equal((await guest.send()).role, 'guest')
})

test('rotating or disabling the shared code revokes its sessions but preserves owner recovery', async (t) => {
  const adminPin = 'staff-' + randomUUID()
  const { db, adminSecret, client, handler } = fixture(t, { adminPin })
  const owner = client()
  await owner.staffLogin()
  const login = { action: 'login', code: adminPin, staff: true }
  const response = await request(handler, login)
  assert.equal(response.status, 200)
  assert.equal(typeof response.cookie, 'string')
  assert.match(response.cookie, /^__Host-royal_service=[\w-]{43}; Max-Age=28800; Path=\/; HttpOnly; SameSite=Strict; Secure$/)
  const cookie = response.cookie.split(';')[0]
  const before = await request(handler, undefined, { cookie })
  for (const newPin of [undefined, 'changed-' + randomUUID()]) {
    const fresh = createService({ db, adminSecret, adminPin: newPin })
    assert.equal((await request(fresh, login)).status, 401)
    const after = await request(fresh, undefined, { cookie, 'if-none-match': before.etag })
    assert.equal(after.body.role, null)
    const write = { action: 'saveGuest', name: 'Example', room: '112' }
    assert.equal((await request(fresh, write, { cookie, 'x-service-actor': 'admin' })).status, 401)
    assert.equal((await request(fresh, undefined, { cookie: owner.cookie })).body.team, 'owner')
    if (newPin) assert.equal((await request(fresh, { ...login, code: newPin })).body.team, 'owner')
  }
})

test('individual team credentials are scoped and independently revocable', async (t) => {
  const first = randomUUID()
  const second = randomUUID()
  const teamSecrets = { mart: randomUUID() }
  const adminPin = randomUUID()
  const { client, db, adminSecret } = fixture(t, {
    teamSecrets, adminPin, staffCodes: { mart: [first, second] },
  })
  const staff = [client(), client(), client(), client()]
  for (const [index, code] of [first, second, teamSecrets.mart, adminPin].entries()) {
    const session = await staff[index].staffLogin(code)
    assert.equal(session.team, index === 3 ? 'owner' : 'mart')
    assert.ok(!JSON.stringify(session).includes(code))
  }
  await staff[0].send({ action: 'saveGuest', room: '201', name: 'Test' }, 403)
  await client().login(second, 401)
  const config = { db, adminSecret, teamSecrets, adminPin }
  const rotated = createService({ ...config, staffCodes: { mart: [second] } })
  const login = { action: 'login', staff: true, code: first }
  assert.equal((await request(rotated, login)).status, 401)
  for (const [index, { cookie }] of staff.entries()) {
    const { body } = await request(rotated, undefined, { cookie })
    if (!index) assert.equal(body.role, null)
    else assert.equal(body.team, index === 3 ? 'owner' : 'mart')
  }
  const write = { action: 'settings', settings: { martPaused: true } }
  const send = (actor) => request(rotated, write, { cookie: actor.cookie, 'x-service-actor': 'admin' })
  assert.equal((await send(staff[0])).status, 401)
  assert.equal((await send(staff[1])).status, 200)
  for (const staffCodes of [
    null, [], { owner: [first] }, { mart: first }, { mart: ['short'] },
    { mart: [first], hotel: [first] }, { hotel: [teamSecrets.mart] },
    { medical: [adminSecret] }, { hospitality: [adminPin] },
  ]) assert.throws(() => createService({ ...config, staffCodes }))
})

test('staff and guest failure limits are independent on shared resort Wi-Fi', async (t) => {
  const adminPin = 'staff-' + randomUUID()
  const { client, db, handler } = await setup(t, { adminPin })
  const login = { action: 'login', staff: true, code: adminPin }
  const room = guestLogin
  const browser = client()
  for (const mobile of ['9000000100', '9000000101', '9000000102']) {
    await client().send({ ...room, mobile })
    for (let i = 0; i < 5; i++) await browser.send({ ...room, mobile, password: 'wrong' }, 401)
  }
  await browser.send(room, 429)
  assert.equal((await browser.send(login)).team, 'owner')
  await db.execute('UPDATE attempts SET expires=0')
  for (let i = 0; i < 5; i++) await browser.send({ ...login, code: 'wrong' }, 401)
  await browser.send(login, 429)
  assert.equal((await client().send(room)).roomOnly, true)
  assert.equal((await request(handler, login, {}, '192.0.2.4')).status, 200)
  await db.execute('UPDATE attempts SET expires=0')
  assert.equal((await browser.send(login)).team, 'owner')
})

test('guest opt-in, reassignment, session invalidation and staff-only administration', async (t) => {
  const { staff, guest, client, id, db } = await setup(t)
  const second = await staff.send({ action: 'saveGuest', name: 'Guest two', room: '101', ...provision(otherLogin) })
  const other = client()
  assert.equal(second.issuedCode, undefined)
  assert.deepEqual((await approvedGuest(other, staff, otherLogin)).directory, [])
  assert.equal((await staff.send()).guests.length, 2)
  assert.equal((await db.execute('SELECT 1 FROM guests WHERE codeHash IS NOT NULL')).rows.length, 0)
  await guest.send({ action: 'saveGuest', name: 'Imposter', room: '1' }, 403)
  await guest.send({ action: 'saveProduct', product: tea }, 403)
  await guest.send({ action: 'signOutGuest', id }, 403)
  await guest.send({ action: 'restore', id }, 403)
  await guest.send({ action: 'listing', listed: true }, 409, { 'x-service-actor': 'admin' })
  await guest.send({ action: 'listing', listed: true })
  assert.deepEqual((await other.send()).directory, [])
  await guest.send({ action: 'listing', listed: true, shareRoom: true })
  const shared = await other.send()
  assert.deepEqual(shared.directory, [])
  assert.equal(shared.guests, undefined)
  await staff.send({ action: 'saveGuest', id, room: '204', name: 'Guest one' })
  assert.deepEqual((await other.send()).directory, [])
  assert.deepEqual(await guest.send(), { role: null })
  await guest.send({ action: 'listing', listed: true }, 401)
  await guest.login('42', 401)
  await guest.send({ ...guestLogin, password: 'changed' }, 401)
  assert.equal((await guest.send(guestLogin)).guest.room, '204')
  await staff.send({ action: 'signOutGuest', id })
  assert.deepEqual(await guest.send(), { role: null })
  await guest.send(guestLogin)
  await staff.send({ action: 'revoke', id })
  assert.deepEqual(await guest.send(), { role: null })
  await guest.send(guestLogin, 401)
  const active = await staff.send({ action: 'restore', id })
  assert.equal(active.issuedCode, undefined)
  assert.equal((await guest.send(guestLogin)).guest.active, true)
  const stale = guest.cookie
  await guest.send({ action: 'logout' })
  assert.deepEqual(await guest.send(undefined, 200, { cookie: stale }), { role: null })
  await db.execute('UPDATE sessions SET expires=0')
  assert.deepEqual(await staff.send(), { role: null })
})

test('room delivery is free, idempotent and visible only to the placing guest and staff', async (t) => {
  const { staff, guest, client, order, id, product } = await setup(t)
  await staff.send({ action: 'saveGuest', name: 'Roommate', room: 'Suite 42', ...provision(otherLogin) })
  const roommate = client()
  await approvedGuest(roommate, staff, otherLogin)
  const placed = await guest.send({
    ...order,
    guestId: 'someone-else',
    name: 'Roommate',
    total: 180,
    fee: 100,
  })
  const saved = placed.orders[0]
  assert.equal(saved.id, placed.orderId)
  assert.equal(saved.guestId, id)
  assert.equal(saved.name, 'Guest one')
  assert.equal(saved.room, 'Suite 42')
  assert.equal(saved.total, 0)
  assert.equal(saved.items[0].price, 0)
  assert.equal(saved.priority, false)
  assert.equal(saved.scheduledFor, undefined)
  assert.equal(saved.destination, 'Suite 42')
  assert.equal(saved.status, 'Placed')
  assert.equal((await guest.send(order)).orderId, saved.id)
  await guest.send({ ...order, note: 'Different' }, 409)
  assert.deepEqual((await roommate.send()).orders, [])
  const status = (status) => ({ action: 'status', id: saved.id, status })
  await roommate.send(status('Cancelled'), 404)
  await staff.send({ action: 'saveGuest', id, room: '99', name: 'Guest one' }, 409)
  await staff.send({ action: 'saveProduct', product: { ...product, available: false } })
  assert.ok(!(await guest.send()).products.some((p) => p.id === product.id))
  assert.equal((await guest.send(order)).orderId, saved.id)
  assert.deepEqual((await staff.send()).orders, [saved])
  await guest.send(status('Preparing'), 409)
  await staff.send(status('Delivered'), 409)
  await staff.send(status('Preparing'))
  await guest.send(status('Cancelled'), 409)
  await staff.send(status('On the way'))
  await staff.send(status('Delivered'))
  assert.equal((await guest.send()).orders[0].status, 'Delivered')
  await staff.send(status('Cancelled'), 409)
  await staff.send({ action: 'saveGuest', id, room: '99', name: 'Guest one' })
})

test('rejects invalid quantities, unassigned rooms, unavailable items and stale prices', async (t) => {
  const { guest, staff, product, order } = await setup(t)
  const [item] = order.items
  for (const items of [
    [],
    [item, item],
    [null],
    [{ ...item, quantity: 0 }],
    [{ ...item, quantity: 11 }],
    [{ ...item, quantity: 1.5 }],
  ])
    await guest.send({ ...order, items }, 400)
  await guest.send({ ...order, room: '99' }, 409)
  await guest.send({ ...order, destination: 'Room 99' }, 400)
  await guest.send({ ...order, items: [{ ...item, price: 90 }] }, 409)
  await guest.send({ ...order, items: [{ ...item, name: 'Changed item' }] }, 409)
  await staff.send({ action: 'saveProduct', product: { ...product, price: -1 } }, 400)
  await staff.send({ action: 'saveProduct', product: { ...product, price: 100 } }, 400)
  await staff.send({ action: 'saveProduct', product: { ...tea, price: 100 } }, 400)
  await staff.send(
    { action: 'saveProduct', product: { ...product, name: 'Paracetamol', available: true } },
    400,
  )
  assert.deepEqual(
    (await guest.send()).products.find((p) => p.id === product.id),
    product,
  )
  await staff.send({ action: 'saveProduct', product: { ...product, available: false } })
  await guest.send(order, 409)
  assert.equal((await staff.send()).orders.length, 0)
})

test('MJ Mart caps each product at two and counts every unit towards eight per order', async (t) => {
  const { guest, staff, order } = await setup(t)
  const singles = (await guest.send()).products.slice(0, 9)
    .map(({ id, name, price }) => ({ id, name, price, quantity: 1 }))
  const pairs = singles.slice(0, 4).map((item) => ({ ...item, quantity: 2 }))
  const submit = (items, status) => guest.send({ ...order, key: randomUUID(), items }, status)
  const third = await submit([{ ...singles[0], quantity: 3 }], 400)
  assert.equal(third.error, '2 max per item')
  await submit([pairs[0], singles[0]], 400)
  for (const items of [singles, [...pairs, singles[4]]]) {
    const ninth = await submit(items, 400)
    assert.equal(ninth.error, 'Cart full · 8 items max')
  }
  assert.equal((await staff.send()).orders.length, 0)
  for (const items of [pairs, singles.slice(0, 8)]) {
    const { orderId } = await submit(items)
    const receipt = (await staff.send()).orders.find((o) => o.id === orderId)
    assert.deepEqual(receipt.items, items)
  }
})

test('each approved item is free, editable, and seeded just once across restarts', async (t) => {
  const { db, adminSecret, guest, staff, product } = await setup(t)
  const products = (await guest.send()).products
  const seeded = products.filter((p) => p.id !== product.id)
  assert.deepEqual(
    seeded.map(({ id, name, category }) => [id, name, category]),
    staples,
  )
  for (const p of seeded) {
    assert.equal(p.id, p.photo)
    assert.equal(p.available, true)
    assert.equal(p.price, 0)
    await staff.send({ action: 'saveProduct', product: p })
  }
  const edited = { ...products[0], name: 'Evening snack', available: false }
  await staff.send({ action: 'saveProduct', product: edited })
  const cold = createService({ db, adminSecret })
  const after = await request(cold, undefined, { cookie: staff.cookie })
  assert.deepEqual(after.body.products, [edited, ...products.slice(1)])
  assert.deepEqual((await guest.send()).products, products.slice(1))
})

test('the ten-item menu upgrades once and both Crocin and ORS can be ordered', async (t) => {
  const { db, handler, adminSecret, guest, staff, order } = await setup(t)
  await db.batch([
    "DELETE FROM products WHERE id IN ('crocin', 'ors')",
    "DELETE FROM serviceMigrations WHERE name='staples-v2'",
    "UPDATE products SET available=0, description='Custom strip' WHERE id='bandaid'",
  ])
  const headers = { cookie: guest.cookie }
  const before = await request(handler, undefined, headers)
  const cold = createService({ db, adminSecret })
  const after = await request(cold, undefined, { ...headers, 'if-none-match': before.etag })
  assert.equal(after.status, 200)
  assert.notEqual(before.etag, after.etag)
  const products = (await staff.send()).products
  assert.equal(products.filter((p) => p.name === 'Band-Aid').length, 1)
  assert.equal(products.find((p) => p.id === 'bandaid').description, 'Custom strip')
  assert.ok(!after.body.products.some((p) => p.id === 'bandaid'))
  const crocin = after.body.products.find((p) => p.id === 'crocin')
  assert.equal(crocin.description, 'Paracetamol')
  assert.ok(!('deskOnly' in crocin))
  const ors = after.body.products.find((p) => p.id === 'ors')
  const line = (p, quantity) => ({ id: p.id, name: p.name, price: 0, quantity })
  const items = [line(ors, 1), line(crocin, 2)]
  await guest.send({ ...order, items })
  const [receipt] = (await staff.send()).orders
  assert.deepEqual(receipt.items, items)
  assert.equal(receipt.total, 0)
  assert.equal(receipt.priority, false)
  await staff.send({ action: 'saveProduct', product: { ...crocin, available: false } })
  await guest.send({ ...order, items, key: randomUUID() }, 409)
  const restarted = createService({ db, adminSecret })
  const refreshed = await request(restarted, undefined, headers)
  assert.ok(!refreshed.body.products.some((p) => p.id === 'crocin'))
  assert.equal(refreshed.body.products.filter((p) => p.id === 'ors').length, 1)
})

test('blue notes replace old default copy only once and respect edits and clearing', async (t) => {
  const { db, adminSecret, guest, staff } = await setup(t)
  await db.batch([
    "DELETE FROM serviceMigrations WHERE name='mart-v7-descriptions'",
    "UPDATE products SET description='1 bar' WHERE id='dairymilk'",
    "UPDATE products SET description='Custom note' WHERE id='kurkure'",
    "INSERT INTO products VALUES ('restored','Tea','','Drinks','chai',0,1)",
  ])
  async function restart() {
    const cold = createService({ db, adminSecret })
    const { body } = await request(cold, undefined, { cookie: guest.cookie })
    return Object.fromEntries(body.products.map((p) => [p.id, p]))
  }
  const { dairymilk, kurkure, restored } = await restart()
  assert.equal(dairymilk.description, 'Kuch meetha ho jaaye!')
  assert.equal(kurkure.description, 'Custom note')
  assert.equal(restored.description, 'Chai before the dance floor.')
  await staff.send({ action: 'saveProduct', product: { ...dairymilk, description: '', photo: 'coffee' } })
  await staff.send({ action: 'saveProduct', product: { ...restored, description: '' } })
  const updated = await restart()
  assert.equal(updated.dairymilk.description, '')
  assert.equal(updated.restored.description, '')
})

test('Mart updates only the old labels once and keeps stock, edits, and order history', async (t) => {
  const { db, handler, adminSecret, guest, staff, order } = await setup(t)
  await db.batch([
    "DELETE FROM serviceMigrations WHERE name='mart-v4'",
    "UPDATE products SET available=0,description='Paracetamol · Desk only' WHERE id='crocin'",
    "UPDATE products SET name='Power bank',description='Custom note' WHERE id='powerbank'",
  ])
  const items = [{ id: 'powerbank', name: 'Power bank', quantity: 1, price: 0 }]
  await guest.send({ ...order, items })
  const headers = { cookie: staff.cookie }
  const before = await request(handler, undefined, headers)
  const restart = (etag) =>
    request(createService({ db, adminSecret }), undefined, { ...headers, 'if-none-match': etag })
  const after = await restart(before.etag)
  assert.equal(after.status, 200)
  assert.notEqual(after.etag, before.etag)
  const crocin = after.body.products.find((p) => p.id === 'crocin')
  assert.equal(crocin.description, 'Paracetamol')
  assert.equal(crocin.available, false)
  const bank = after.body.products.find((p) => p.id === 'powerbank')
  assert.equal(bank.name, 'Powerbank')
  assert.equal(bank.description, 'Custom note')
  assert.deepEqual(after.body.orders[0].items, items)
  await staff.send({ action: 'saveProduct', product: { ...bank, name: 'Power bank' } })
  const edited = await request(handler, undefined, headers)
  assert.equal((await restart(edited.etag)).status, 304)
  assert.equal((await guest.send()).products.find((p) => p.id === 'powerbank').name, 'Power bank')
})

test('Mart cleans up old names and hides only the duplicate water listing once', async (t) => {
  const { db, adminSecret, guest, staff, order } = await setup(t)
  await db.batch([
    "DELETE FROM serviceMigrations WHERE name='mart-v5'",
    "UPDATE products SET name='Drinking water' WHERE id='water'",
    "UPDATE products SET name='Travel Dental Kit' WHERE id='dental'",
    "INSERT INTO products VALUES ('extra','water','bisleri','Drinks','water',0,1)",
  ])
  const items = [{ id: 'extra', name: 'water', quantity: 1, price: 0 }]
  await guest.send({ ...order, items })
  const restart = () => request(createService({ db, adminSecret }), undefined, { cookie: guest.cookie })
  const { products } = (await restart()).body
  assert.deepEqual(products.filter((p) => p.photo === 'water').map((p) => p.name), ['Drinking Water'])
  assert.equal(products.find((p) => p.id === 'dental').name, 'Travel Dental Kit')
  const admin = await staff.send()
  assert.deepEqual(admin.orders[0].items, items)
  const extra = admin.products.find((p) => p.id === 'extra')
  assert.equal(extra.available, false)
  await staff.send({ action: 'saveProduct', product: { ...extra, name: 'water', available: true } })
  assert.ok((await restart()).body.products.some((p) => p.id === 'extra'))
})

test('the Mart upgrade retires Food and moves existing chocolate bars only once', async (t) => {
  const { db, guest, staff, adminSecret, order } = await setup(t)
  const items = [{ id: 'breakfast', name: 'South Indian Breakfast', price: 0, quantity: 1 }]
  await db.batch([
    "DELETE FROM serviceMigrations WHERE name='mart-v6'",
    "UPDATE products SET category='Snacks' WHERE id='dairymilk'",
    "INSERT INTO products VALUES ('bar','Snickers','1 bar','Snacks','none',0,1)",
    "INSERT INTO products VALUES ('hidden','Kit Kat','1 bar','Snacks','none',0,0)",
    "INSERT INTO products VALUES ('breakfast','South Indian Breakfast','','Food','breakfast',0,1)",
    "INSERT INTO martCategories VALUES (5,'Food')",
  ])
  const placed = await guest.send({ ...order, items })
  await db.execute('DROP TABLE martCategories')
  const restart = () => request(createService({ db, adminSecret }), undefined, { cookie: guest.cookie })
  const menu = (await restart()).body
  assert.deepEqual([...new Set(menu.products.map((p) => p.category))],
    ['Snacks', 'Drinks', 'Chocolates', 'Essentials'])
  assert.deepEqual(menu.products.filter((p) => p.category === 'Chocolates').map((p) => p.name),
    ['Dairy Milk', 'Snickers'])
  const admin = await staff.send()
  assert.ok(!admin.products.some((p) => p.id === 'breakfast'))
  assert.equal(admin.products.find((p) => p.id === 'hidden').category, 'Chocolates')
  assert.deepEqual(menu.orders[0].items, items)
  assert.equal((await guest.send({ ...order, items })).orderId, placed.orderId)
  await guest.send({ ...order, items, key: randomUUID() }, 409)
  const bar = admin.products.find((p) => p.id === 'bar')
  await staff.send({ action: 'saveProduct', product: { ...bar, category: 'Snacks' } })
  assert.equal((await restart()).body.products.find((p) => p.id === 'bar').category, 'Snacks')
})

test('existing menus become free on startup without changing historical receipts', async (t) => {
  const { db, handler, adminSecret, guest, staff, order, id, product } = await setup(t)
  const { orderId } = await guest.send(order)
  const receipt = order.items.map((item) => ({ ...item, price: 90 }))
  await db.batch([
    'DROP TABLE serviceMigrations',
    { sql: 'DELETE FROM products WHERE id<>?', args: [product.id] },
    'UPDATE products SET price=90',
    `INSERT INTO products VALUES ('custom','COFFEE','House blend','Drinks','none',0,0)`,
    {
      sql: 'UPDATE orders SET items=?, total=180 WHERE id=?',
      args: [JSON.stringify(receipt), orderId],
    },
  ])
  const headers = { cookie: guest.cookie, 'x-service-actor': id }
  const before = await request(handler, undefined, headers)
  await db.execute('DROP TABLE deliveryRequests')
  const cold = createService({ db, adminSecret })
  const migrated = await request(cold, undefined, { ...headers, 'if-none-match': before.etag })
  assert.equal(migrated.status, 200)
  assert.notEqual(migrated.etag, before.etag)
  assert.deepEqual(
    migrated.body.products.filter((p) => p.id !== product.id).map((p) => p.id),
    staples.map(([key]) => key).filter((key) => key !== 'coffee'),
  )
  assert.equal((await db.execute('SELECT MAX(price) AS price FROM products')).rows[0].price, 0)
  const admin = await staff.send()
  assert.equal(admin.products.length, staples.length + 1)
  assert.equal(admin.products.find((p) => p.id === 'custom').description, 'House blend')
  assert.equal(migrated.body.orders[0].total, 180)
  assert.deepEqual(migrated.body.orders[0].items, receipt)
  const placed = await request(cold, { ...order, key: randomUUID() }, headers)
  assert.equal(placed.status, 200)
  const current = (await staff.send()).orders.find((o) => o.id === placed.body.orderId)
  assert.equal(current.total, 0)
  assert.deepEqual(current.items, order.items)
})

test('priority and scheduled requests reach the desk for free and retry exactly once', async (t) => {
  const { guest, staff, order } = await setup(t)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const scheduledFor of [null, 'later', now - 1, now, now + 0.5, now + 86_400_001]) {
    await guest.send({ ...order, scheduledFor }, 400)
  }
  await guest.send({ ...order, priority: 'true' }, 400)
  assert.equal((await staff.send()).orders.length, 0)
  const scheduled = { ...order, priority: true, scheduledFor: now + 60_000 }
  const { orderId, orders } = await guest.send(scheduled)
  assert.equal(orders[0].priority, true)
  assert.equal(orders[0].scheduledFor, scheduled.scheduledFor)
  assert.equal(orders[0].total, 0)
  assert.deepEqual((await staff.send()).orders, orders)
  await guest.send({ ...scheduled, priority: false }, 409)
  await guest.send({ ...scheduled, scheduledFor: now + 120_000 }, 409)
  Date.now.mock.mockImplementation(() => now + 120_000)
  assert.equal((await guest.send(scheduled)).orderId, orderId)
  await guest.send({ ...scheduled, key: randomUUID() }, 400)
  const asap = await guest.send({ ...order, key: randomUUID(), priority: true })
  assert.equal(asap.orders[0].priority, true)
  assert.equal(asap.orders[0].scheduledFor, undefined)
  assert.equal(asap.orders[0].total, 0)
  const nextDay = await guest.send({
    ...order,
    key: randomUUID(),
    scheduledFor: Date.now() + 86_400_000,
  })
  const next = nextDay.orders.find((o) => o.id === nextDay.orderId)
  assert.equal(next.priority, false)
  assert.equal(next.scheduledFor, Date.now() + 86_400_000)
  assert.equal((await staff.send()).orders.length, 3)
})

test('only a named guest with an assigned room number can order', async (t) => {
  const { guest, staff, order, db, id } = await setup(t)
  const update = { action: 'saveGuest', id, name: 'Guest one', room: order.room }
  await staff.send({ ...update, name: '   ' }, 400)
  for (const room of ['Infinity Pool', 'Infinity Pool 4', 'Table 2', 'Room 204 · lobby']) {
    await staff.send({ ...update, room }, 400)
  }
  // Check old records too, even when a client supplies its own guest details.
  for (const [name, room] of [
    ['  ', '101'],
    ['Guest one', 'Infinity Pool 4'],
  ]) {
    await db.execute({ sql: 'UPDATE guests SET name=?, room=? WHERE id=?', args: [name, room, id] })
    await guest.send({ ...order, name: 'Other guest', room }, 409)
  }
  assert.deepEqual((await staff.send()).orders, [])
  for (const room of ['Cottage 3', 'Villa 5', '307B', 'A-204']) {
    await staff.send({ ...update, room })
  }
  await guest.send(order, 401)
  await approvedGuest(guest, staff, guestLogin)
  await guest.send(order, 409)
  const placed = await guest.send({ ...order, room: 'A-204' })
  assert.equal(placed.orders[0].destination, 'Room A-204')
  assert.equal(placed.orders[0].name, 'Guest one')
})

test('rejects venue delivery and keeps room retries idempotent across app versions', async (t) => {
  const { guest, staff, order } = await setup(t)
  for (const destination of ['Infinity Pool · Lounger 3', 'Aravali Lawns', '204', '', null]) {
    const error = await guest.send({ ...order, destination }, 400)
    assert.match(error.error, /assigned room/)
  }
  await guest.send({ ...order, destination: 'Pool', scheduledFor: Date.now() + 60_000 }, 400)
  assert.deepEqual((await staff.send()).orders, [])
  const placed = await Promise.all([
    guest.send(order),
    guest.send({ ...order, destination: undefined }),
  ])
  assert.equal(placed[0].orderId, placed[1].orderId)
  const [saved] = placed[0].orders
  assert.equal(saved.destination, 'Suite 42')
  assert.equal((await staff.send()).orders.length, 1)
  await guest.send({ action: 'status', id: saved.id, status: 'Cancelled' })
  assert.equal((await staff.send()).orders[0].status, 'Cancelled')
  await staff.send({ action: 'status', id: saved.id, status: 'Preparing' }, 409)
})

test('conditional polling only skips unchanged responses for a still-authorized session', async (t) => {
  const { guest, staff, db, handler, order, product, id, adminSecret } = await setup(t)
  const read = (who, etag) =>
    request(handler, undefined, { cookie: who.cookie, 'if-none-match': etag })
  const first = await read(guest)
  assert.equal(first.status, 200)
  assert.ok(first.etag)
  const second = await read(guest, first.etag)
  assert.equal(second.status, 304)
  assert.equal(second.body, undefined)
  assert.equal(second.etag, first.etag)
  assert.equal((await read(staff, first.etag)).status, 200)
  assert.equal((await read(guest, '"broken"')).status, 200)
  assert.equal((await read(guest, '*')).status, 200)
  await guest.send({ ...order, room: 'Other' }, 409)
  assert.equal((await read(guest, first.etag)).status, 304)
  const admin = await read(staff)
  const { orderId } = await guest.send(order)
  const changed = await read(staff, admin.etag)
  assert.equal(changed.status, 200)
  assert.equal(changed.body.orders[0].id, orderId)
  assert.notEqual(admin.etag, changed.etag)
  const current = await read(guest)
  await staff.send({ action: 'status', id: orderId, status: 'Preparing' })
  const progress = await read(guest, current.etag)
  assert.equal(progress.body.orders[0].status, 'Preparing')
  await staff.send({ action: 'saveProduct', product: { ...product, available: false } })
  const catalog = await read(guest, progress.etag)
  assert.ok(!catalog.body.products.some((p) => p.id === product.id))
  await staff.send({ action: 'revoke', id })
  assert.deepEqual((await read(guest, catalog.etag)).body, { role: null })
  const latest = await read(staff)
  const rotated = createService({ db, adminSecret: adminSecret + '-rotated' })
  const result = await request(rotated, undefined, {
    cookie: staff.cookie,
    'if-none-match': latest.etag,
  })
  assert.deepEqual(result.body, { role: null })
  await db.execute('UPDATE sessions SET expires=0')
  assert.deepEqual((await read(staff, latest.etag)).body, { role: null })
})

test('new server instances share orders and validate existing sessions against the database', async (t) => {
  const { guest, staff, order, adminSecret, handler, url, id } = await setup(t)
  const { orderId } = await guest.send(order)
  const before = await request(handler, undefined, { cookie: guest.cookie })
  const connection = createClient({ url })
  try {
    const fresh = createService({ db: connection, adminSecret })
    const staffReply = await request(
      fresh,
      { action: 'status', id: orderId, status: 'Preparing' },
      { cookie: staff.cookie, 'x-service-actor': 'admin' },
    )
    assert.equal(staffReply.status, 200)
    assert.equal(staffReply.body.orders[0].guestId, id)
    const read = await request(handler, undefined, {
      cookie: guest.cookie,
      'if-none-match': before.etag,
    })
    assert.equal(read.status, 200)
    assert.equal(read.body.orders[0].status, 'Preparing')
    const retry = await request(fresh, order, { cookie: guest.cookie, 'x-service-actor': id })
    assert.equal(retry.body.orderId, orderId)
    assert.equal(retry.body.orders.length, 1)
  } finally {
    connection.close()
  }
})

test('changing a mobile immediately replaces the old credential and legacy codes cannot sign in', async (t) => {
  const teamSecrets = { hotel: randomUUID() }
  const { staff, guest, client, id, adminSecret, db } = await setup(t, { teamSecrets })
  const mobile = '+12025550105'
  await staff.send({ action: 'saveStay', id, stay: { mobile: '+1 (202) 555-0105' } })
  assert.deepEqual(await guest.send(), { role: null })
  await staff.send({ action: 'saveGuest', name: 'Duplicate', room: '123', stay: { mobile } }, 409)
  assert.equal((await staff.send()).guests.length, 1)

  // Simulate a pre-upgrade row. Possession of its old invitation must grant no access.
  const invitation = 'ABCD-EFGH-JKLM-NPQR'
  const hash = createHash('sha256').update(invitation.replaceAll('-', '')).digest('hex')
  await db.execute({ sql: 'UPDATE guests SET codeHash=? WHERE id=?', args: [hash, id] })
  const phone = client()
  for (const code of [invitation, adminSecret, teamSecrets.hotel, mobile, 'ROYAL-42', '43', 'Villa 42', '#42', '042']) {
    await phone.login(code, 401)
  }
  await phone.send({ action: 'requestOtp', mobile }, 400)
  await phone.send({ action: 'verifyOtp', mobile, code: '012345' }, 400)
  assert.equal(phone.cookie, undefined)
  for (const flags of [{}, { staff: false }, { roomLogin: true }])
    await phone.send({ action: 'login', code: '42', ...flags }, 401)
  const previousMobile = await phone.send(guestLogin)
  assert.equal(previousMobile.guest.room, '')
  assert.deepEqual(previousMobile.orders, [])
  const session = await phone.send({ ...guestLogin, mobile, password: 'newly chosen' })
  assert.equal(session.role, 'guest')
  assert.equal(session.roomOnly, true)
  assert.equal(session.guest.room, 'Suite 42')
  assert.equal(session.smsAvailable, undefined)
  assert.equal(session.guest.stay?.mobile, undefined)
  const cookie = phone.cookie
  await phone.login(invitation, 401)
  assert.equal(phone.cookie, cookie)
  assert.equal((await phone.send()).roomOnly, true)
})

test('a new mobile ends all devices and only staff with guest access can change it', async (t) => {
  const teamSecrets = { hospitality: randomUUID(), transport: randomUUID() }
  const { id, staff, guest, client } = await setup(t, { teamSecrets })
  const desk = client(), transport = client(), phone = client()
  await desk.staffLogin(teamSecrets.hospitality)
  await transport.staffLogin(teamSecrets.transport)
  const mobile = '+12025550110'
  const change = { action: 'saveGuest', id, name: 'Guest one', room: 'Suite 42', stay: { mobile } }
  await guest.send(change, 403)
  await transport.send(change, 403)
  await desk.send({ ...change, password: 'three different words8' }, 400)
  for (const invalid of ['900001', 'not a phone', '12345678901', 5, null])
    await staff.send({ ...change, stay: { mobile: invalid } }, 400)
  assert.equal((await guest.send()).role, 'guest')
  await phone.send(guestLogin)
  const saved = await desk.send(change)
  assert.equal(saved.guests[0].stay.mobile, mobile)
  assert.equal(saved.guests[0].hasPassword, undefined)
  assert.deepEqual(await guest.send(), { role: null })
  assert.deepEqual(await phone.send(), { role: null })
  assert.equal((await phone.send(guestLogin)).guest.room, '')
  const loggedIn = await phone.send({ ...guestLogin, mobile, password: 'new credential' })
  await client().send({ ...guestLogin, mobile }, 401)
  assert.equal(loggedIn.guest.room, 'Suite 42')
  assert.equal(loggedIn.guest.hasPassword, undefined)
  assert.ok(!JSON.stringify(loggedIn).includes(mobile))
  await desk.send({ ...change, stay: { mobile: '' } })
  assert.deepEqual(await phone.send(), { role: null })
  assert.equal((await phone.send({ ...guestLogin, mobile })).guest.room, '')
})

test('normalized mobile throttling is independent of IP and other invited guests', async (t) => {
  const { client, staff, db, handler } = await assignedRoom(t)
  await staff.send({ action: 'saveGuest', name: 'Guest two', room: '307', ...provision(otherLogin) })
  await staff.send({ action: 'saveGuest', name: 'Dup', room: '308', stay: { mobile: '+91 90000 00307' } }, 409)
  await client().send(otherLogin)
  for (let i = 0; i < 5; i++) {
    const wrong = { ...otherLogin, password: 'incorrect' }
    const failed = await request(handler, wrong, {}, '192.0.2.' + i)
    assert.equal(failed.status, 401)
  }
  const phone = client()
  await phone.send({ ...otherLogin, mobile: '919000000307' }, 429)
  assert.equal((await phone.send(guestLogin)).guest.room, 'Suite 42')
  await db.execute('UPDATE attempts SET expires=0')
  assert.equal((await phone.send(otherLogin)).guest.room, '307')
})

test('legacy invitation and room sessions cannot read or write private data after the upgrade', async (t) => {
  const { id, db, adminSecret, handler, order, staff } = await setup(t)
  const token = randomBytes(32).toString('base64url')
  const hash = createHmac('sha256', adminSecret).update(token).digest('hex')
  await db.execute({
    sql: 'INSERT INTO sessions(tokenHash, guestId, expires) VALUES(?,?,?)',
    args: [hash, id, Date.now() + 3600000],
  })
  const headers = { cookie: '__Host-royal_service=' + token, 'x-service-actor': id }
  assert.deepEqual((await request(handler, undefined, headers)).body, { role: null })
  assert.equal((await request(handler, order, headers)).status, 401)
  assert.deepEqual((await staff.send()).orders, [])

  // Pre-upgrade room and password sign-ins could have desk-approved devices.
  for (const prefix of ['mart:', 'password:', 'room-mobile:']) {
    const old = prefix + hash
    const device = randomUUID()
    await db.batch([
      {
        sql: 'INSERT INTO sessions(tokenHash, guestId, expires) VALUES(?,?,?)',
        args: [old, id, Date.now() + 3600000],
      },
      { sql: 'INSERT INTO martSessions(tokenHash,id,named) VALUES(?,?,1)', args: [old, device] },
      { sql: 'INSERT INTO deviceAccess(deviceId,createdAt,approved) VALUES(?,1,1)', args: [device] },
      {
        sql: "INSERT INTO pushSubscriptions VALUES ('old-push',?,?,'endpoint','key','auth')",
        args: [device, id],
      },
    ], 'write')
    assert.equal((await request(handler, undefined, headers)).body.role, null)
    const coldStart = createService({ db, adminSecret })
    assert.equal((await request(coldStart, undefined, headers)).body.role, null)
    assert.equal((await db.execute({ sql: 'SELECT 1 FROM sessions WHERE tokenHash=?', args: [old] })).rows.length, 0)
    assert.equal((await db.execute("SELECT 1 FROM pushSubscriptions WHERE id='old-push'")).rows.length, 0)
  }
})

test('only hospitality or the owner may approve a pending device for private records', async (t) => {
  const teamSecrets = { hospitality: randomUUID(), transport: randomUUID() }
  const { client, staff, id, handler } = await assignedRoom(t, { teamSecrets })
  const desk = client()
  const transport = client()
  await desk.staffLogin(teamSecrets.hospitality)
  await transport.staffLogin(teamSecrets.transport)
  const roomInfo = { wing: 'Main', checkout: '10 AM', roomPlaceId: 'rooms' }
  const stay = { ...roomInfo, wifi: 'Private network', arrival: { driver: 'Driver' } }
  await staff.send({ action: 'saveStay', id, stay })
  const phone = client()
  const other = client()
  const first = await phone.send(guestLogin)
  const second = await other.send(guestLogin)
  assert.deepEqual(first.guest.stay, roomInfo)
  assert.equal(first.deviceId, first.guest.id)
  assert.notEqual(first.guest.id, second.guest.id)
  const approve = { action: 'approveDevice', id: first.guest.id }
  await desk.send(approve, 409)
  const pending = await phone.send({ action: 'requestAccess' })
  assert.ok(pending.accessRequestedAt > 0)
  assert.deepEqual((await desk.send()).guests[0].accessRequests, [
    { id: first.guest.id, createdAt: pending.accessRequestedAt },
  ])
  assert.equal((await transport.send()).guests[0].accessRequests, undefined)
  assert.equal((await transport.send()).guests[0].hasPassword, undefined)
  await phone.send(approve, 403)
  await transport.send(approve, 403)
  const before = await request(handler, undefined, { cookie: phone.cookie })
  await desk.send(approve)
  const after = await request(handler, undefined, {
    cookie: phone.cookie,
    'if-none-match': before.etag,
  })
  assert.equal(after.status, 200)
  assert.equal(after.body.guest.id, id)
  assert.equal(after.body.deviceId, first.deviceId)
  assert.deepEqual(after.body.guest.stay, { ...stay, mobile: guestLogin.mobile, shareContact: false })
  assert.ok(!after.body.roomOnly)
  await staff.send(approve, 409)
  assert.deepEqual((await other.send()).guest.stay, roomInfo)
  await phone.send()
  await phone.send({ action: 'logout' })
  const fresh = await phone.send(guestLogin)
  assert.equal(fresh.roomOnly, true)
  assert.notEqual(fresh.deviceId, first.deviceId)
})

test('a pending device expires after ten minutes, without ending room access', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { staff, client } = await assignedRoom(t)
  const phone = client()
  const { guest } = await phone.send(guestLogin)
  await phone.send({ action: 'requestAccess' })
  const second = client()
  await second.send(guestLogin)
  await second.send({ action: 'requestAccess' }, 409)
  now += 10 * 60_000 + 1
  await staff.send({ action: 'approveDevice', id: guest.id }, 409)
  assert.deepEqual((await staff.send()).guests[0].accessRequests ?? [], [])
  assert.equal((await phone.send()).roomOnly, true)
  const renewed = await phone.send({ action: 'requestAccess' })
  assert.equal(renewed.accessRequestedAt, now)
  await staff.send({ action: 'approveDevice', id: guest.id })
  assert.ok(!(await phone.send()).roomOnly)
})

test('pending device approvals cannot follow a guest through logout or reassignment', async (t) => {
  const { staff, client, id } = await assignedRoom(t)
  const phone = client()
  for (const change of ['logout', 'rename', 'move']) {
    const { guest } = await phone.send(guestLogin)
    await phone.send({ action: 'requestAccess' })
    if (change === 'logout') await phone.send({ action: 'logout' })
    else {
      await staff.send({
        action: 'saveGuest',
        id,
        name: 'Updated name',
        room: change === 'move' ? '101' : 'Suite 42',
      })
    }
    await staff.send({ action: 'approveDevice', id: guest.id }, 409)
    assert.deepEqual(await phone.send(), { role: null })
    assert.deepEqual((await staff.send()).guests[0].accessRequests ?? [], [])
  }
})

test('room sharing is revocable and the directory never publishes sign-in numbers', async (t) => {
  const { staff, id, client, guest } = await setup(t)
  const profile = { family: 'Sharma', side: 'bride', intro: 'College friend' }
  const stay = {
    ...profile,
    mobile: '+12025550104',
    roomPlaceId: 'rooms',
    wifi: 'Private network',
    arrival: { driver: 'Example driver', pickup: 'Main gate' },
    rsvp: 'no',
    shareContact: true,
    shareRoom: true,
  }
  await staff.send({ action: 'saveStay', id, stay })
  await approvedGuest(guest, staff)
  assert.equal((await guest.send()).guest.stay.rsvp, undefined)
  await guest.send({ action: 'rsvp', rsvp: 'yes' })
  await staff.send({ action: 'saveStay', id, stay: { wing: 'Upper', rsvp: 'no' } })
  assert.equal((await guest.send()).guest.stay.rsvp, 'yes')
  await staff.send({ action: 'saveGuest', name: 'Guest two', room: '101', ...provision(otherLogin) })
  const neighbor = client()
  assert.deepEqual((await approvedGuest(neighbor, staff, otherLogin)).directory, [])
  const listing = { action: 'listing', listed: true }
  await guest.send(listing)
  assert.deepEqual((await neighbor.send()).directory, [])
  await guest.send({ ...listing, shareRoom: true })
  assert.deepEqual((await neighbor.send()).directory, [])
  await guest.send({ ...listing, shareContact: true })
  assert.deepEqual((await neighbor.send()).directory, [])
  await guest.send({ ...listing, listed: false, shareContact: true, shareRoom: true })
  assert.deepEqual((await neighbor.send()).directory, [])
  const own = (await guest.send()).guest.stay
  assert.equal(own.shareRoom, false)
  assert.equal(own.shareContact, false)
  await guest.send({ ...listing, shareContact: true, shareRoom: true })
  await staff.send({ action: 'saveGuest', name: 'Guest one', id, room: '101' })
  assert.deepEqual((await neighbor.send()).directory, [])
  assert.deepEqual((await neighbor.send()).sharedWith, ['Guest one'])
  assert.equal((await guest.send()).role, null)
  await approvedGuest(guest, staff, guestLogin)
  assert.equal((await guest.send()).guest.stay.shareRoom, false)
  assert.equal((await guest.send()).guest.stay.wifi, stay.wifi)
})

test('each staff login sees only its own queue, fields and permitted actions', async (t) => {
  const teamSecrets = Object.fromEntries(teams.map((team) => [team, randomUUID()]))
  const { guest, staff, client, id, order, db, adminSecret } = await setup(t, { teamSecrets })
  const team = {}
  for (const key of teams) {
    team[key] = client()
    const status = await team[key].send({ action: 'login', staff: true, code: teamSecrets[key] })
    assert.equal(status.team, key)
    assert.equal(status.role, 'admin')
  }
  const { hospitality, planner, mart, medical, transport, hotel } = team
  const arrival = {
    time: '15 Feb, 9 AM',
    driver: 'Driver',
    phone: '+1 202 555 0111',
    vehicle: 'R1',
  }
  await hospitality.send({ action: 'saveStay', id, stay: { wifi: 'Private' } })
  await transport.send({ action: 'saveStay', id, stay: { arrival } })
  await hospitality.send({ action: 'saveStay', id, stay: { arrival } }, 403)
  await transport.send({ action: 'saveStay', id, stay: { wifi: 'Unknown' } }, 403)
  await medical.send({ action: 'saveGuest', name: 'X', room: '99' }, 403)
  await hotel.send({ action: 'signOutGuest', id }, 403)
  await planner.send({ action: 'saveProduct', product: tea }, 403)
  await guest.send({ action: 'announce', message: 'No' }, 403)
  const { orderId } = await guest.send(order)
  await guest.send(
    {
      action: 'request',
      request: { kind: 'buggy', note: '', pickup: 'rooms', destination: 'rooms' },
    },
    400,
  )
  const routes = {
    buggy: 'transport',
    transfer: 'transport',
    medical: 'medical',
    towels: 'hotel',
    housekeeping: 'hotel',
    checkout: 'hotel',
    luggage: 'hotel',
    room: 'hospitality',
    special: 'hospitality',
    lost: 'hospitality',
  }
  for (const kind of Object.keys(routes)) {
    await guest.send({
      action: 'request',
      request: {
        kind,
        team: 'mart',
        guestId: 'other',
        note: 'Private ' + kind,
        pickup: 'rooms',
        destination: 'garden',
      },
    })
  }
  const all = await staff.send()
  assert.equal(all.requests.length, Object.keys(routes).length)
  assert.equal(all.team, 'owner')
  assert.ok(
    all.requests.every(
      (r) => r.team === routes[r.kind] && r.guestId === id && r.status === 'Received',
    ),
  )
  for (const key of teams) {
    const data = await team[key].send()
    assert.deepEqual(
      data.requests,
      all.requests.filter((r) => routes[r.kind] === key),
    )
    assert.deepEqual(data.orders, key === 'mart' ? all.orders : [])
    assert.deepEqual(data.products, key === 'mart' ? all.products : [])
    if (key === 'transport') {
      assert.deepEqual(data.guests[0].stay, { arrival })
      assert.equal(data.guests[0].room, '')
    } else if (key === 'hospitality') {
      assert.deepEqual(data.guests[0].stay, { wifi: 'Private', mobile: guestLogin.mobile, shareContact: false })
    } else assert.deepEqual(data.guests, [])
  }
  const buggy = all.requests.find((r) => r.kind === 'buggy')
  const update = {
    action: 'updateRequest',
    id: buggy.id,
    status: 'Confirmed',
    assignee: 'Driver',
    reply: 'On the way',
    transport: arrival,
  }
  await guest.send(update, 403)
  await medical.send(update, 404)
  await transport.send(update)
  const tracked = (await guest.send()).requests.find((r) => r.id === buggy.id)
  assert.deepEqual(tracked.transport, arrival)
  assert.equal(tracked.reply, 'On the way')
  assert.equal(tracked.status, 'Confirmed')
  await transport.send({ ...update, status: 'Completed' })
  await transport.send(update, 409)
  const neighbor = client()
  await hospitality.send({
    action: 'saveGuest',
    name: 'Roommate',
    room: 'Suite 42',
    ...provision(otherLogin),
  })
  const other = await approvedGuest(neighbor, hospitality, otherLogin)
  assert.deepEqual(other.requests, [])
  assert.deepEqual(other.orders, [])
  assert.ok(!JSON.stringify(other).includes(arrival.phone))
  const assign = { action: 'assign', id: orderId, assignee: 'Operator' }
  await guest.send(assign, 403)
  await hotel.send(assign, 403)
  await hospitality.send({ action: 'status', id: orderId, status: 'Preparing' }, 403)
  await mart.send(assign)
  await mart.send({ action: 'status', id: orderId, status: 'Preparing' })
  const delivery = (await guest.send()).orders[0]
  assert.equal(delivery.assignee, 'Operator')
  assert.ok(delivery.updatedAt >= delivery.createdAt)
  const rotated = createService({
    db,
    adminSecret,
    teamSecrets: { ...teamSecrets, mart: randomUUID() },
  })
  assert.equal((await request(rotated, undefined, { cookie: mart.cookie })).body.role, null)
  assert.equal((await request(rotated, undefined, { cookie: hotel.cookie })).body.team, 'hotel')
})

test('planning updates, announcements and help contacts reveal only public schedule data before login', async (t) => {
  const teamSecrets = { planner: randomUUID(), hospitality: randomUUID(), mart: randomUUID() }
  const { guest, client, handler } = await setup(t, { teamSecrets })
  const planner = client()
  await planner.staffLogin(teamSecrets.planner)
  const desk = client()
  await desk.staffLogin(teamSecrets.hospitality)
  const mart = client()
  await mart.staffLogin(teamSecrets.mart)
  const contacts = { hospitality: '+12025550108', medical: '+12025550109' }
  await mart.send({ action: 'settings', settings: { contacts } }, 403)
  await desk.send({ action: 'settings', settings: { contacts } })
  await desk.send({ action: 'settings', settings: { martPaused: true } }, 403)
  const event = {
    id: 'sangeet',
    timeLabel: '7:30 PM',
    venue: 'Aravali Lawns',
    placeId: 'lawn',
    wardrobeUrl: 'https://example.org/wardrobe#page=3',
  }
  const save = { action: 'saveEvent', event }
  await desk.send(save, 403)
  const before = await request(handler, undefined, { cookie: guest.cookie })
  await planner.send({ ...save, event: { id: 'unknown' } }, 404)
  for (const bad of [{ timeLabel: '25:00 AM' }, { wardrobeUrl: 'javascript:alert(1)' }])
    await planner.send({ ...save, event: { ...event, ...bad } }, 400)
  await planner.send(save)
  const after = await request(handler, undefined, {
    cookie: guest.cookie,
    'if-none-match': before.etag,
  })
  assert.equal(after.status, 200)
  assert.deepEqual(after.body.updates, [event])
  assert.deepEqual(after.body.settings.contacts, contacts)
  assert.match(after.body.announcements[0].message, /7:30 PM/)
  await planner.send({ action: 'announce', message: 'Guest-only message' })
  assert.equal((await guest.send()).announcements[0].message, 'Guest-only message')
  assert.deepEqual(await client().send(), {
    role: null,
    updates: [event],
    settings: { contacts: { hospitality: contacts.hospitality } },
  })
})

test('public MJ Mart serves the live, orderable menu and hours without account data', async (t) => {
  const { handler, guest, staff, db, order, product } = await setup(t)
  const catalog = (req, res) => {
    req.url = '/api/service?catalog=1'
    return handler(req, res)
  }
  const read = async (cookie) => {
    const result = await request(catalog, undefined, { cookie })
    assert.equal(result.status, 200)
    assert.equal(result.cookie, undefined)
    return result.body
  }
  const initial = await read()
  assert.deepEqual(initial, { products: (await guest.send()).products, settings: {} })
  assert.deepEqual(initial.products.filter((p) => p.category === 'Drinks').at(-1), product)
  assert.equal((await request(catalog, order)).status, 405)
  assert.equal((await request(handler, order)).status, 401)
  assert.equal((await request(catalog, order, { cookie: guest.cookie })).status, 405)
  assert.deepEqual((await guest.send()).orders, [])

  await guest.send(order)
  await staff.send({ action: 'saveProduct', product: { ...product, available: false } })
  // Simulate legacy inventory that cannot be offered to guests.
  await db.execute("UPDATE products SET name='Paracetamol' WHERE id='coffee'")
  const hours = { martOpen: '10:00', martClose: '17:00', martPaused: true }
  await staff.send({
    action: 'settings',
    settings: { ...hours, contacts: { medical: '+12025550109' } },
  })
  const expected = {
    products: initial.products.filter((p) => p.id !== 'coffee' && p.id !== product.id),
    settings: hours,
  }
  assert.deepEqual(expected.products, (await guest.send()).products)
  for (const cookie of [undefined, guest.cookie, staff.cookie]) {
    assert.deepEqual(await read(cookie), expected)
  }
  assert.deepEqual((await request(handler)).body, { role: null })
  assert.equal((await guest.send()).orders.length, 1)
})

test('MJ Mart checks IST delivery windows, pause and idempotent retries server-side', async (t) => {
  const now = Date.parse('2027-02-15T23:30:00+05:30')
  t.mock.method(Date, 'now', () => now)
  const { guest, staff, order } = await setup(t)
  const hours = (martOpen, martClose) => ({ action: 'settings', settings: { martOpen, martClose } })
  await staff.send(hours('25:00', '09:00'), 400)
  await staff.send(hours('23:00', ''), 400)
  await staff.send(hours('09:00', '17:00'))
  await guest.send(order, 409)
  await staff.send(hours('23:00', '01:00'))
  await guest.send({ ...order, scheduledFor: now + 90 * 60_000 }, 409)
  const placed = await guest.send(order)
  await guest.send({ ...order, key: randomUUID(), scheduledFor: now + 60 * 60_000 })
  await staff.send({ action: 'settings', settings: { martPaused: true } })
  assert.equal((await guest.send(order)).orderId, placed.orderId)
  await guest.send({ ...order, key: randomUUID() }, 409)
  await staff.send({
    action: 'settings',
    settings: { martPaused: false, martOpen: '', martClose: '' },
  })
  await guest.send({ ...order, key: randomUUID() })
})

test('invited guests can sign in before check-in and order on the same device after room assignment', async (t) => {
  const { client, staff, order } = await setup(t)
  const waiting = client()
  const name = 'Guest before check-in'
  const added = await staff.send({ action: 'saveGuest', name, room: '', ...provision(otherLogin) })
  assert.equal(added.issuedCode, undefined)
  const { id } = added.guests.find((g) => g.name === name)
  await waiting.login('405', 401)
  await waiting.login(name, 401)
  await waiting.send(order, 401)
  const pending = await waiting.send(otherLogin)
  assert.equal(pending.roomOnly, true)
  assert.equal(pending.guest.room, '')
  assert.deepEqual(pending.directory, [])
  await waiting.send(order, 409)
  await waiting.send({ ...order, room: '' }, 409)
  assert.deepEqual((await staff.send()).orders, [])
  await staff.send({ action: 'saveGuest', name, id, room: '405' })
  const assigned = await waiting.send()
  assert.equal(assigned.guest.id, pending.guest.id)
  assert.equal(assigned.guest.room, '405')
  await client().send({ ...otherLogin, password: 'new' }, 401)
  const checkedIn = await waiting.send({ ...order, room: '405' })
  assert.equal(checkedIn.orders[0].destination, 'Room 405')
  assert.equal((await staff.send()).orders[0].name, name)
})

function testSubscription() {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomUUID(),
    keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
  }
}

async function alertFixture(t, options = {}) {
  const queue = []
  const enqueue = async (id, at, hop = 0) => queue.push({ id, at, hop })
  const f = await assignedRoom(t, { enqueue, ...options })
  const store = new RoomService(
    f.db, f.adminSecret, options.demo, options.teamSecrets, options.adminPin, options.staffCodes,
  )
  const alertsFor = (client, actor) => async (data, status = 200) => {
    const result = await request(f.handler, data, {
      cookie: client.cookie, 'x-service-actor': actor,
    }, undefined, '/api/push')
    assert.equal(result.status, status)
    return result.body
  }
  const addPhone = async () => {
    const phone = f.client()
    const session = await phone.send(guestLogin)
    const alerts = alertsFor(phone, session.guest.id)
    const subscription = testSubscription()
    const subscribe = () => alerts({ action: 'subscribe', subscription })
    return { phone, alerts, subscribe, subscription }
  }
  return { ...f, addPhone, alertsFor, ownerAlerts: alertsFor(f.staff, 'admin'), store, enqueue, queue }
}

function martOrder() {
  return {
    action: 'order', key: randomUUID(), room: 'Suite 42', note: 'Knock once',
    items: [{ id: 'kurkure', name: 'Kurkure', quantity: 1, price: 0 }],
  }
}

async function optIntoOrders(alerts, subscription = testSubscription()) {
  const config = await alerts({ action: 'orderConfig' })
  assert.equal(config.enabled, true)
  assert.equal(Buffer.from(config.publicKey, 'base64url').length, 65)
  assert.equal(config.privateKey, undefined)
  assert.deepEqual(await alerts({ action: 'subscribeOrders', subscription }), { subscribed: true })
  const status = () => alerts({ action: 'orderStatus', endpoint: subscription.endpoint })
  assert.deepEqual(await status(), { subscribed: true })
  return { subscription, endpoint: subscription.endpoint, status }
}

test('order alerts require order permissions and stay separate from guest announcements', async (t) => {
  const planner = randomUUID()
  const { staff, client, alertsFor, addPhone, ownerAlerts, queue } = await alertFixture(t, { teamSecrets: { planner } })
  const guest = await addPhone()
  const { endpoint } = guest.subscription
  const account = client()
  await account.staffLogin(planner)
  for (const alerts of [guest.alerts, alertsFor(account, 'admin')]) {
    for (const action of ['orderConfig', 'orderStatus', 'subscribeOrders', 'unsubscribeOrders', 'testOrder'])
      await alerts({ action, endpoint, subscription: guest.subscription }, 403)
  }
  await guest.alerts()
  await guest.subscribe()
  await ownerAlerts({ action: 'orderConfig' })
  await ownerAlerts({ action: 'subscribeOrders', subscription: guest.subscription }, 409)
  await ownerAlerts({ action: 'subscribeOrders', subscription: { ...guest.subscription, endpoint: 'https://example.org/test' } }, 400)
  const device = await optIntoOrders(ownerAlerts)
  await ownerAlerts({ action: 'testOrder', endpoint }, 409)
  const snapshot = await staff.send()
  assert.equal(snapshot.pushSubscribers, 1)
  assert.ok(!JSON.stringify(snapshot).includes(device.endpoint))
  assert.deepEqual(queue, [])
})

test('one immediate high-priority push per signed-in order phone, even on checkout and queue retries', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const mart = randomUUID(), adminPin = 'test-pin'
  const { staff, client, alertsFor, addPhone, ownerAlerts, store, queue, enqueue } = await alertFixture(
    t, { teamSecrets: { mart }, adminPin },
  )
  const guest = await addPhone()
  await guest.alerts()
  await guest.subscribe()
  const backlog = martOrder()
  await guest.phone.send(backlog)
  const owner = await optIntoOrders(ownerAlerts)
  await ownerAlerts({ action: 'subscribeOrders', subscription: owner.subscription })
  const endpoints = [owner.endpoint]
  for (const code of [mart, adminPin]) {
    const admin = client()
    await admin.staffLogin(code)
    const alerts = alertsFor(admin, 'admin')
    await alerts({ action: 'testOrder', endpoint: owner.endpoint }, 409)
    endpoints.push((await optIntoOrders(alerts)).endpoint)
  }
  await guest.phone.send(backlog)
  await guest.phone.send({ ...martOrder(), room: '99' }, 409)
  assert.deepEqual(queue, [])

  // A scheduled delivery should ring when the guest places the order.
  const order = { ...martOrder(), scheduledFor: now + 3_600_000 }
  const { orderId } = await guest.phone.send(order)
  assert.equal((await guest.phone.send(order)).orderId, orderId)
  assert.deepEqual(queue, [{ id: 'order-' + orderId, at: now, hop: 0 }])
  assert.equal(queueOptions(queue[0].id, 0, now).delaySeconds, 0)
  // Opting in after checkout should never replay an earlier receipt.
  const later = client()
  await later.staffLogin()
  await optIntoOrders(alertsFor(later, 'admin'))
  const sent = []
  const send = async ({ endpoint }, payload, { TTL, urgency }) =>
    sent.push({ endpoint, payload: JSON.parse(payload), TTL, urgency })
  await deliverPush(store, queue[0], enqueue, send)
  await deliverPush(store, queue[0], enqueue, send)
  assert.deepEqual(sent.map(s => s.endpoint).sort(), endpoints.sort())
  for (const { payload, TTL, urgency } of sent) {
    assert.deepEqual(payload, { id: orderId, order: true })
    assert.ok(TTL > 0 && TTL <= 300)
    assert.equal(urgency, 'high')
  }
  assert.deepEqual((await staff.send()).announcements, [])
  assert.deepEqual((await guest.phone.send()).announcements, [])
  assert.equal(queue.length, 1)
})

test('order phone tests are private to one subscribed device and ring only once after 15 seconds', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { ownerAlerts, client, alertsFor, store, queue, enqueue, staff } = await alertFixture(t)
  const { endpoint } = await optIntoOrders(ownerAlerts)
  const other = client()
  await other.staffLogin()
  await optIntoOrders(alertsFor(other, 'admin'))
  const scheduledFor = now + 15_000
  assert.deepEqual(await ownerAlerts({ action: 'testOrder', endpoint }), { scheduledFor })
  assert.equal(queue.length, 1)
  assert.match(queue[0].id, /^order-test-[\da-f-]{36}$/)
  assert.equal(queueOptions(queue[0].id, 0, scheduledFor).delaySeconds, 15)
  assert.equal(queue[0].at, scheduledFor)
  const sent = []
  const send = async ({ endpoint }, payload, { TTL }) => sent.push({ endpoint, payload: JSON.parse(payload), TTL })
  now = scheduledFor
  await deliverPush(store, queue[0], enqueue, send)
  await deliverPush(store, queue[0], enqueue, send)
  assert.deepEqual(sent, [{ endpoint, payload: { orderTest: true }, TTL: 30 }])
  assert.deepEqual((await staff.send()).announcements, [])
})

test('queued orders skip opted-out, signed-out, expired and revoked staff devices', async (t) => {
  const mart = randomUUID()
  const { client, staff, addPhone, alertsFor, ownerAlerts, db, adminSecret, queue, enqueue } = await alertFixture(
    t, { teamSecrets: { mart } },
  )
  const { endpoint, status } = await optIntoOrders(ownerAlerts)
  const second = client(), expired = client(), revoked = client()
  await second.staffLogin()
  await expired.staffLogin()
  await revoked.staffLogin(mart)
  for (const account of [second, expired, revoked]) await optIntoOrders(alertsFor(account, 'admin'))
  const { phone } = await addPhone()
  await phone.send(martOrder())
  assert.equal(queue.length, 1)
  await ownerAlerts({ action: 'unsubscribeOrders', endpoint })
  assert.deepEqual(await status(), { subscribed: false })
  await second.send({ action: 'logout' })
  const store = new RoomService(db, adminSecret) // The mart credential has since been removed.
  await db.execute({
    sql: 'UPDATE sessions SET expires=0 WHERE tokenHash=?',
    args: [store.sessionHash(expired.cookie.split('=')[1])],
  })
  const sent = []
  await deliverPush(store, queue[0], enqueue, async s => sent.push(s.endpoint))
  assert.deepEqual(sent, [])
  assert.equal((await staff.send()).orders.length, 1)
})

test('cancelled, already packing and old orders never ring on a delayed queue delivery', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { ownerAlerts, store, addPhone, staff, queue, enqueue } = await alertFixture(t)
  await optIntoOrders(ownerAlerts)
  const { phone } = await addPhone()
  const sent = []
  for (const status of ['Cancelled', 'Preparing', null]) {
    const { orderId: id } = await phone.send(martOrder())
    if (status) await (status === 'Cancelled' ? phone : staff).send({ action: 'status', id, status })
    else now += 301_000
    assert.equal(queue.length, 1)
    await deliverPush(store, queue.shift(), enqueue, async s => sent.push(s.endpoint))
  }
  assert.deepEqual(sent, [])
  assert.deepEqual(queue, [])
})

test('order notifications retire gone endpoints and retry only transient delivery failures', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { ownerAlerts, client, alertsFor, store, addPhone, queue, enqueue } = await alertFixture(t)
  const gone = await optIntoOrders(ownerAlerts)
  const other = client()
  await other.staffLogin()
  const retry = await optIntoOrders(alertsFor(other, 'admin'))
  await (await addPhone()).phone.send(martOrder())
  const sent = []
  const send = async ({ endpoint }) => {
    sent.push(endpoint)
    if (endpoint === gone.endpoint) throw { statusCode: 410 }
    if (sent.length <= 2) throw { statusCode: 503 }
  }
  await deliverPush(store, queue[0], enqueue, send)
  assert.deepEqual(await gone.status(), { subscribed: false })
  assert.ok(queue[1].at > now)
  now = queue[1].at + 1
  await deliverPush(store, queue[1], enqueue, send)
  await deliverPush(store, queue[0], enqueue, send)
  assert.equal(sent.length, 3)
  assert.equal(sent[2], retry.endpoint)
  assert.deepEqual(await retry.status(), { subscribed: true })
})

test('a notification queue outage does not undo or duplicate an accepted order', async (t) => {
  const attempted = []
  const { ownerAlerts, addPhone, staff } = await alertFixture(t, {
    enqueue: async id => {
      attempted.push(id)
      throw Error('Queue unavailable')
    },
  })
  await optIntoOrders(ownerAlerts)
  const { phone } = await addPhone()
  const order = martOrder()
  const { orderId } = await phone.send(order)
  assert.equal((await phone.send(order)).orderId, orderId)
  assert.deepEqual(attempted, ['order-' + orderId])
  assert.deepEqual((await staff.send()).orders.map(o => o.id), [orderId])
})

test('Web Push binds a browser to its guest, keeps secrets private and respects opt-out and sign-out', async (t) => {
  const { handler, staff, addPhone } = await alertFixture(t)
  assert.equal((await request(handler, null, {}, undefined, '/api/push')).status, 401)
  const { phone, alerts, subscribe, subscription } = await addPhone()
  await alerts({ action: 'checkQueue' }, 403)
  const config = await alerts()
  assert.equal(config.subscribed, false)
  assert.equal(Buffer.from(config.publicKey, 'base64url').length, 65)
  assert.equal(config.privateKey, undefined)
  for (const endpoint of ['https://example.org/', 'https://fcm.googleapis.com.example.org/123', 'http://fcm.googleapis.com/123']) {
    await alerts({ action: 'subscribe', subscription: { ...subscription, endpoint } }, 400)
  }
  await alerts({ action: 'subscribe', subscription: { ...subscription, keys: {} } }, 400)
  assert.equal((await subscribe()).subscribed, true)
  await subscribe()
  const admin = await staff.send()
  assert.equal(admin.pushSubscribers, 1)
  assert.ok(!JSON.stringify(admin).includes(subscription.endpoint))
  assert.equal((await phone.send()).pushSubscribers, undefined)
  const other = await addPhone()
  assert.equal((await other.alerts()).publicKey, config.publicKey)
  await other.alerts({ action: 'unsubscribe' })
  assert.equal((await alerts()).subscribed, true)
  await alerts({ action: 'unsubscribe', endpoint: subscription.endpoint })
  assert.equal((await staff.send()).pushSubscribers, 0)
  await subscribe()
  await phone.send({ action: 'logout' })
  assert.equal((await staff.send()).pushSubscribers, 0)
})

test('guests, shared admin PINs and staff cannot run developer sound checks', async (t) => {
  const adminPin = 'test-pin'
  const planner = randomUUID()
  const { client, staff, addPhone, alertsFor, ownerAlerts, queue } = await alertFixture(
    t, { adminPin, teamSecrets: { planner } },
  )
  const guest = await addPhone()
  const command = { action: 'testSound', subscription: guest.subscription }
  assert.equal((await staff.send()).canTestPush, true)
  assert.equal((await guest.phone.send()).canTestPush, undefined)
  const config = await ownerAlerts()
  assert.equal(config.enabled, true)
  assert.equal(config.subscribed, false)
  assert.equal(config.privateKey, undefined)
  assert.equal(config.publicKey, (await guest.alerts()).publicKey)
  await guest.subscribe()
  await guest.alerts({ action: 'testSound', endpoint: guest.subscription.endpoint }, 403)
  await guest.alerts({ ...command, canTestPush: true }, 403)
  await alertsFor(guest.phone, 'admin')(command, 409)
  await alertsFor(client(), 'admin')(command, 401)
  for (const code of [adminPin, planner]) {
    const account = client()
    const snapshot = await account.staffLogin(code)
    assert.equal(snapshot.canTestPush, undefined)
    const alerts = alertsFor(account, 'admin')
    await alerts(null, 403)
    await alerts({ action: 'testSound', subscription: testSubscription() }, 403)
  }
  await ownerAlerts(command, 409)
  await ownerAlerts({ action: 'testSound', endpoint: guest.subscription.endpoint }, 400)
  await ownerAlerts({ ...command, subscription: { ...guest.subscription, keys: {} } }, 400)
  await ownerAlerts({ ...command, subscription: { ...guest.subscription, endpoint: 'https://example.org/x' } }, 400)
  await ownerAlerts({ action: 'subscribe', subscription: testSubscription() }, 403)
  assert.deepEqual(queue, [])
})

test('a private owner check rings once after 15 seconds without joining the guest audience or feed', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { staff, ownerAlerts, addPhone, queue, store, enqueue } = await alertFixture(t)
  const guest = await addPhone()
  await ownerAlerts()
  await guest.subscribe()
  const command = { action: 'testSound', subscription: testSubscription(), message: 'Ignored' }
  const scheduledFor = now + 15_000
  assert.deepEqual(await ownerAlerts(command), { scheduledFor })
  now += 1000
  assert.deepEqual(await ownerAlerts(command), { scheduledFor })
  await ownerAlerts({ ...command, subscription: testSubscription() }, 409)
  const { id } = queue[0]
  assert.match(id, /^developer-sound-[\da-f-]{36}$/)
  assert.deepEqual(queue, [{ id, at: scheduledFor, hop: 0 }])
  assert.equal((await staff.send()).pushSubscribers, 1)
  assert.ok(!JSON.stringify(await staff.send()).includes(command.subscription.endpoint))

  const sent = []
  const send = async ({ endpoint }, payload, { TTL, urgency }) =>
    sent.push({ endpoint, payload: JSON.parse(payload), TTL, urgency })
  await deliverPush(store, queue[0], enqueue, send)
  assert.deepEqual(sent, [])
  assert.deepEqual(queue[1], { id, at: scheduledFor, hop: 1 })
  now = scheduledFor
  await deliverPush(store, queue[1], enqueue, send)
  await deliverPush(store, queue[0], enqueue, send)
  assert.deepEqual(sent, [{
    endpoint: command.subscription.endpoint, TTL: 30, urgency: 'high',
    payload: { id, title: 'Sound check', body: 'This test alert is just for this device.', soundCheck: true },
  }])
  const admin = await staff.send()
  assert.deepEqual(admin.announcements, [])
  assert.deepEqual(admin.scheduledAnnouncements, [])
  assert.deepEqual((await guest.phone.send()).announcements, [])
})

test('checks stop on guest opt-in, logout or expiry and legacy guest checks are ignored', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { db, staff, ownerAlerts, addPhone, queue, store, enqueue } = await alertFixture(t)
  const guest = await addPhone()
  await ownerAlerts()
  const command = { action: 'testSound', subscription: guest.subscription }
  const sent = []
  const send = async ({ endpoint }) => sent.push(endpoint)
  await ownerAlerts(command)
  await guest.subscribe()
  await guest.alerts({ action: 'unsubscribe' })
  now += 15_000
  await deliverPush(store, { id: 'sound-' + randomUUID(), hop: 0 }, enqueue, send)
  await deliverPush(store, queue[0], enqueue, send)
  await ownerAlerts(command)
  await staff.send({ action: 'logout' })
  now += 15_000
  await deliverPush(store, queue[1], enqueue, send)
  await staff.staffLogin()
  await ownerAlerts(command)
  now += 75_000
  await deliverPush(store, queue[2], enqueue, send)
  await ownerAlerts(command)
  await db.execute('UPDATE sessions SET expires=0 WHERE guestId IS NULL')
  now += 15_000
  await deliverPush(store, queue[3], enqueue, send)
  assert.deepEqual((await db.execute('SELECT * FROM developerPushChecks')).rows, [])
  assert.equal(queue.length, 4)
  assert.deepEqual(sent, [])
})

test('only the owner can check the queue without posting a guest announcement', async (t) => {
  const { handler, staff, queue } = await alertFixture(t)
  const result = await request(handler, { action: 'checkQueue' }, {
    cookie: staff.cookie, 'x-service-actor': 'admin',
  }, undefined, '/api/push')
  assert.equal(result.status, 200)
  assert.match(result.body.id, /^check-/)
  assert.equal(queue[0].id, result.body.id)
  const admin = await staff.send()
  assert.deepEqual(admin.announcements, [])
  assert.deepEqual(admin.scheduledAnnouncements, [])
})

test('send now signs encrypted Web Push, retries only transient failures and retires expired subscriptions', async (t) => {
  const { staff, addPhone, store, queue, enqueue } = await alertFixture(t)
  const phones = [await addPhone(), await addPhone(), await addPhone()]
  for (const p of phones) {
    await p.alerts()
    await p.subscribe()
  }
  const command = { action: 'announce', message: 'BHAGO\nHALDI', requestId: randomUUID() }
  const published = await staff.send(command)
  assert.equal(published.announcements[0].pushPending, 3)
  await staff.send(command)
  await staff.send({ ...command, message: 'Other' }, 409)
  assert.equal(queue.length, 1)
  const sent = []
  const send = async (subscription, payload, options) => {
    const request = generateRequestDetails(subscription, payload, options)
    assert.ok(request.headers.Authorization.startsWith('vapid '))
    assert.ok(!request.body.includes('BHAGO HALDI'))
    const { body, id, title } = JSON.parse(payload)
    assert.equal(title, 'MJ WEDDING')
    assert.equal(body, 'BHAGO HALDI')
    assert.equal(id, published.announcements[0].id)
    sent.push(subscription.endpoint)
    if (subscription.endpoint === phones[1].subscription.endpoint) throw { statusCode: 410 }
    if (subscription.endpoint === phones[2].subscription.endpoint && sent.length <= 3)
      throw { statusCode: 503 }
  }
  const job = queue.shift()
  await deliverPush(store, job, enqueue, send)
  const admin = await staff.send()
  assert.equal(admin.pushSubscribers, 2)
  const first = admin.announcements[0]
  assert.deepEqual([first.pushSent, first.pushFailed, first.pushPending], [1, 1, 1])
  assert.equal((await phones[0].phone.send()).announcements[0].pushSent, undefined)
  assert.ok(queue[0].at > Date.now())
  t.mock.method(Date, 'now', () => queue[0].at + 1)
  await deliverPush(store, queue[0], enqueue, send)
  await deliverPush(store, job, enqueue, send)
  assert.equal(sent.length, 4)
  assert.equal(sent[3], phones[2].subscription.endpoint)
  assert.equal((await staff.send()).announcements[0].pushSent, 2)
})

test('scheduled announcements wait for IST time, use current opt-ins and honour cancellation', async (t) => {
  let now = Date.parse('2027-02-01T09:00:00+05:30')
  t.mock.method(Date, 'now', () => now)
  const { addPhone, store, staff, enqueue, queue } = await alertFixture(t)
  const { phone, subscribe, alerts } = await addPhone()
  const scheduledFor = Date.parse('2027-02-16T09:00:00+05:30')
  const command = { action: 'announce', message: 'Baraat at the pool', requestId: randomUUID(), scheduledFor }
  await phone.send(command, 403)
  await staff.send({ ...command, scheduledFor: now - 1 }, 400)
  await staff.send(command)
  const admin = await staff.send(command)
  assert.equal(queue.length, 1)
  assert.equal(admin.scheduledAnnouncements[0].scheduledFor, scheduledFor)
  assert.deepEqual(admin.announcements, [])
  const snapshot = await phone.send()
  assert.equal(snapshot.scheduledAnnouncements, undefined)
  assert.ok(!JSON.stringify(snapshot).includes(command.message))
  const { id, hop } = queue[0]
  assert.equal(queueOptions(id, hop, scheduledFor).delaySeconds, 6 * 86400)
  const sent = []
  const send = async (_, payload) => sent.push(JSON.parse(payload))
  await deliverPush(store, queue[0], enqueue, send)
  assert.equal(queue[1].at, scheduledFor)
  assert.equal(queue[1].hop, 1)
  assert.equal(sent.length, 0)
  await alerts()
  await subscribe()
  const other = await staff.send({ ...command, message: 'Cancel me', requestId: randomUUID() })
  const cancel = { action: 'cancelAnnouncement', id: other.scheduledAnnouncements.find((a) => a.message === 'Cancel me').id }
  await phone.send(cancel, 403)
  await staff.send(cancel)
  now = scheduledFor
  await deliverPush(store, queue[2], enqueue, send)
  await deliverPush(store, queue[1], enqueue, send)
  await deliverPush(store, queue[1], enqueue, send)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].body, command.message)
  assert.equal(sent[0].title, 'MJ WEDDING')
  const updated = await staff.staffLogin()
  assert.equal(updated.scheduledAnnouncements.length, 0)
  assert.equal(updated.announcements.length, 1)
  assert.equal(updated.announcements[0].createdAt, now)
  await staff.send({ ...cancel, id }, 409)
})

test('a queue admission failure rolls back the message and allows a clean retry', async (t) => {
  const { staff } = await assignedRoom(t, { enqueue: async () => { throw Error('Unavailable') } })
  await staff.send({ action: 'announce', message: 'Try later', scheduledFor: Date.now() + 60000 }, 503)
  const admin = await staff.send()
  assert.deepEqual(admin.announcements, [])
  assert.deepEqual(admin.scheduledAnnouncements, [])
})

test('only guest managers can import a 300-person list, and replay keeps shared-room identities', async (t) => {
  const teamSecrets = { hospitality: randomUUID(), transport: randomUUID() }
  const { client, handler } = fixture(t, { teamSecrets })
  const owner = client(), desk = client(), transport = client()
  await owner.staffLogin()
  await desk.staffLogin(teamSecrets.hospitality)
  await transport.staffLogin(teamSecrets.transport)
  const rows = Array.from({ length: 300 }, (_, i) => ({
    row: i + 2, name: 'Invited Guest ' + i, mobile: String(9000000000 + i),
    room: String(101 + Math.floor(i / 2)),
  }))
  const sheet = { action: 'importGuests', rows }
  const upload = (actor) => request(handler, sheet, { cookie: actor.cookie, 'x-service-actor': 'admin' },
    undefined, '/api/service?guests=1')
  await owner.send(sheet, 413)
  assert.equal((await upload(client())).status, 401)
  assert.equal((await upload(transport)).status, 403)
  assert.deepEqual((await owner.send()).guests, [])
  const imported = await upload(owner)
  assert.equal(imported.status, 200)
  assert.equal(imported.body.guests.length, rows.length)
  const identities = imported.body.guests.map(g => [g.id, g.stay.mobile, g.room])
  const first = client(), second = client()
  const login = ({ mobile }) => ({ ...guestLogin, mobile })
  const a = await first.send(login(rows[0]))
  const b = await second.send(login(rows[1]))
  assert.equal(a.guest.room, '101')
  assert.equal(b.guest.room, a.guest.room)
  assert.notEqual(a.guest.id, b.guest.id)
  await first.send({ action: 'importGuests', rows: [rows[0]] }, 403)
  await client().send({ ...login(rows[0]), room: '102' }, 401)
  assert.equal((await client().send(login(rows.at(-1)))).guest.room, '250')
  const replay = await upload(desk)
  assert.equal(replay.status, 200)
  assert.deepEqual(replay.body.guests.map(g => [g.id, g.stay.mobile, g.room]), identities)
  assert.equal((await first.send()).guest.id, a.guest.id)
})

test('guest imports fill only missing details on exact matches and preserve the staff record', async (t) => {
  const { client } = fixture(t)
  const desk = client()
  await desk.staffLogin()
  await desk.send({ action: 'saveGuest', name: 'Guest One', room: '', stay: { mobile: '9000000204', wing: 'East' } })
  const before = await desk.send({ action: 'saveGuest', name: 'Guest Two', room: 'Suite 204', stay: { wing: 'West' } })
  const rows = [
    { row: 2, name: 'Guest   ONE', room: '204', mobile: '+91 90000 00204' },
    { row: 3, name: 'GUEST two', room: '204', mobile: '9000000205' },
    { row: 4, name: 'Unassigned', room: '', mobile: '9000000206' },
  ]
  const { guests } = await desk.send({ action: 'importGuests', rows })
  assert.equal(guests.length, 3)
  for (const guest of before.guests) {
    const saved = guests.find(g => g.id === guest.id)
    assert.equal(saved.name, guest.name)
    assert.equal(saved.stay.wing, guest.stay.wing)
    assert.equal(saved.room, guest.room || '204')
    assert.equal(saved.stay.mobile, guest.stay.mobile || '+919000000205')
    assert.equal((await client().send({ ...guestLogin, mobile: saved.stay.mobile })).guest.room, saved.room)
  }
  const waiting = await client().send({ ...guestLogin, mobile: rows[2].mobile })
  assert.equal(waiting.guest.room, '')
})

test('guest imports reject an entire sheet on conflicts, duplicates, invalid rows or revoked access', async (t) => {
  const { staff } = await assignedRoom(t)
  await staff.send({ action: 'saveGuest', name: 'Awaiting room', room: '', stay: { mobile: '9000000204' } })
  const { guests } = await staff.send({ action: 'saveGuest', name: 'Revoked', room: '310', ...provision(otherLogin) })
  const before = await staff.send({ action: 'revoke', id: guests.find(g => g.name === 'Revoked').id })
  const valid = [
    { row: 2, name: 'Awaiting room', room: '204', mobile: '9000000204' },
    { row: 3, name: 'New guest', room: '102', mobile: '9000000102' },
  ]
  for (const conflict of [
    { name: 'Different', room: '42', mobile: guestLogin.mobile },
    { name: 'Guest one', room: '43', mobile: guestLogin.mobile },
    { name: 'Guest one', room: '42', mobile: '9000000001' },
    { name: 'New guest', room: 'Room 102', mobile: '9000000001' },
    { name: 'Duplicate', room: '202', mobile: '+91 90000 00102' },
    { name: 'Revoked', room: '310', mobile: otherLogin.mobile },
    { name: 'Invalid', room: 'Pool', mobile: '9000000001' },
    { name: 'Invalid', room: '306', mobile: '123' },
  ]) {
    const result = await staff.send({ action: 'importGuests', rows: [...valid, { row: 7, ...conflict }] }, 400)
    assert.match(result.error, /Row 7/)
  }
  assert.deepEqual((await staff.send()).guests, before.guests)
})

test('My Stay returns only current roommate names with no directory, including before device approval', async (t) => {
  const { staff, client } = await assignedRoom(t)
  const reader = client()
  assert.deepEqual((await reader.send(guestLogin)).sharedWith, [])
  const saved = await staff.send({ action: 'saveGuest', name: 'Guest two', room: 'Room 42', ...provision(otherLogin) })
  const id = saved.guests.find(g => g.name === 'Guest two').id
  await staff.send({ action: 'saveStay', id, stay: { wifi: 'Secret Wi-Fi', family: 'Family X' } })
  const snapshot = await reader.send()
  assert.deepEqual(snapshot.directory, [])
  assert.deepEqual(snapshot.sharedWith, ['Guest two'])
  assert.equal(snapshot.guests, undefined)
  assert.doesNotMatch(JSON.stringify(snapshot), /Secret Wi-Fi|Family X|9000000307/)
  for (const room of ['A-42', '042', 'Cottage 42']) {
    await staff.send({ action: 'saveGuest', name: 'Guest two', id, room })
    assert.deepEqual((await reader.send()).sharedWith, room === 'Cottage 42' ? ['Guest two'] : [])
  }
  await staff.send({ action: 'revoke', id })
  assert.deepEqual((await reader.send()).sharedWith, [])
})

test('staff retries use progressive cooldowns and respect existing blocks', async t => {
  const { db, client, adminSecret } = fixture(t)
  const phone = client()
  for (let i = 0; i < 4; i++) await phone.send(unifiedLogin('invalid'), 401)
  for (const seconds of [5, 10, 20, 30, 30]) {
    await phone.send(unifiedLogin('invalid'), 401)
    const denied = await phone.send(unifiedLogin(adminSecret), 429)
    assert.match(denied.error, new RegExp('in ' + seconds + ' seconds'))
    // Advance the fictional timer in this disposable test database only.
    await db.execute("UPDATE attempts SET expires=expires-31000 WHERE ipHash LIKE 'staff-retry:%'")
  }
  await db.execute("UPDATE attempts SET ipHash=replace(ipHash,'staff-retry:', 'staff:')")
  await phone.send(unifiedLogin(adminSecret), 429)
})
