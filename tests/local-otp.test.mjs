import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createClient } from '@libsql/client'
import { createService } from '../server/http.mjs'
import { configuredSmsOtp, createSmsOtp } from '../server/smsOtp.mjs'
import { RoomService } from '../server/room-service.mjs'

const mobile = '+919000000204'
const send = { action: 'requestOtp', mobile: '90000 00204' }
const verify = { action: 'verifyOtp', mobile, code: '012345' }
const staff = { action: 'login', unified: true, code: 'ROYAL-DESK' }
const room = { action: 'login', unified: true, code: '204' }
const host = 'localhost:5173'
const wrongCode = ({ code }) => code === '000000' ? '111111' : '000000'

function fixture(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mj-otp-test-'))
  const db = createClient({ url: pathToFileURL(join(dir, 'otp.db')).href })
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixtures = [
    "INSERT OR IGNORE INTO guests(id,name,room) VALUES ('a','Demo guest','204')",
    { sql: "INSERT OR IGNORE INTO stays(guestId,mobile,profile) VALUES ('a',?,'{}')", args: [mobile] },
  ]
  const sent = []
  const messages = []
  const otp = createSmsOtp({
    limit: 2000,
    async sendCode(number, code) {
      sent.push(number)
      messages.push({ ...verify, mobile: number, code })
    },
    ...overrides,
  })
  const handler = createService({ db, adminSecret: staff.code, demo: { fixtures, otp } })
  function browser(service = handler) {
    const jar = new Map()
    return async (data, status = 200, { remoteAddress = '127.0.0.1', ...headers } = {}) => {
      const req = {
        headers: {
          host, origin: 'http://' + host, 'content-type': 'application/json',
          cookie: [...jar.values()].join('; '), ...headers,
        },
        method: data ? 'POST' : 'GET', url: '/api/service', body: data, socket: { remoteAddress },
      }
      let body, cookie
      const res = {
        setHeader(key, value) { if (key === 'Set-Cookie') cookie = value },
        end(raw) { body = JSON.parse(raw) },
      }
      await service(req, res)
      assert.equal(res.statusCode, status, JSON.stringify(body))
      if (cookie) jar.set(cookie.split('=')[0], cookie.split(';')[0])
      return { body, cookie }
    }
  }
  return { db, browser, sent, fixtures, messages, otp }
}

test('OTP is disabled in production and ordinary demo. Preview needs loopback and same origin', async (t) => {
  const { browser, db, fixtures, sent } = fixture(t)
  const prod = browser(createService({ db, adminSecret: randomUUID() }))
  const demo = browser(createService({ db, adminSecret: staff.code, demo: { fixtures } }))
  for (const command of [send, verify]) {
    await prod(command, 400, { origin: 'https://' + host })
    await demo(command, 400)
  }
  await demo(room, 401)
  const preview = browser()
  assert.deepEqual((await preview()).body, { role: null, demo: true, otpEnabled: true, otpPreview: true })
  await preview(send, 403, { remoteAddress: '192.0.2.8' })
  await preview(send, 403, { host: 'example.org' })
  await preview(send, 403, { origin: 'https://example.org' })
  await preview(room, 401)
  await preview({ ...room, unified: false, roomLogin: true }, 401)
  assert.equal((await preview(staff)).body.role, 'admin')
  assert.deepEqual(sent, [])
})

test('a code is tied to its browser and phone, creates one limited session and keeps approval intact', async (t) => {
  const { browser, sent, messages } = fixture(t)
  const guest = browser()
  const challenge = await guest(send)
  assert.deepEqual(challenge.body, { role: null, otpPending: true, retryAfter: 30 })
  assert.match(challenge.cookie, /^royal_otp_challenge=[\w-]{43}; Max-Age=300; Path=\/; HttpOnly; SameSite=Strict$/)
  assert.deepEqual(sent, [mobile])
  const [issued] = messages
  assert.match(issued.code, /^\d{6}$/)
  await browser()(issued, 401)
  await guest({ ...verify, mobile: '+919000000307' }, 401)
  await guest({ ...verify, code: 12345 }, 400)
  const signedIn = await guest(issued)
  assert.match(signedIn.cookie, /^royal_otp_demo=[\w-]{43}; Max-Age=259200; Path=\/; HttpOnly; SameSite=Strict$/)
  const { body } = signedIn
  assert.equal(body.role, 'guest')
  assert.equal(body.roomOnly, true)
  assert.equal(body.guest.name, 'Demo guest')
  assert.equal(body.guest.room, '204')
  assert.equal(body.guest.id, body.deviceId)
  await guest(issued, 401)
  const admin = browser()
  await admin(staff)
  await guest({ action: 'requestAccess' }, 200, { 'x-service-actor': body.deviceId })
  await admin({ action: 'approveDevice', id: body.deviceId }, 200, { 'x-service-actor': 'admin' })
  assert.equal((await guest()).body.guest.id, 'a')
  assert.equal((await guest({ action: 'logout' }, 200, { 'x-service-actor': 'a' })).body.otpPreview, true)
  assert.equal((await guest()).body.role, null)
})

test('unknown, inactive and unassigned guests receive the same prompt but no code', async (t) => {
  const { db, browser, sent, messages } = fixture(t)
  const guest = browser()
  const known = await guest(send)
  const wrong = await guest({ ...verify, code: wrongCode(messages[0]) }, 401)
  await db.execute("INSERT INTO guests(id,name,room,active) VALUES ('b','B','307',0),('c','C','',1)")
  await db.execute("INSERT INTO stays(guestId,mobile,profile) VALUES ('b','+919000000307','{}'),('c','+919000000308','{}')")
  for (const number of ['9000000000', '9000000307', '9000000308']) {
    assert.deepEqual((await guest({ ...send, mobile: number })).body, known.body)
    assert.deepEqual((await guest({ ...verify, mobile: number }, 401)).body, wrong.body)
  }
  assert.deepEqual(sent, [mobile])
})

test('resend cooldown, five attempts, replacing a code, and five-minute expiry are enforced', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { browser, sent, messages } = fixture(t)
  const guest = browser()
  await guest(send)
  for (let n = 0; n < 5; n++) await guest({ ...verify, code: wrongCode(messages[0]) }, 401)
  await guest(messages[0], 429)
  now += 29999
  await guest({ ...send, mobile }, 429)
  now += 1
  const another = browser()
  await another(send)
  await guest(messages[0], 401)
  now += 300000
  await another(messages[1], 401)
  assert.deepEqual(sent, [mobile, mobile])
})

test('verification checks assignment changes even if a guest is later restored', async (t) => {
  const { browser, db, messages } = fixture(t)
  const guest = browser()
  await guest(send)
  await db.execute("UPDATE guests SET room='' WHERE id='a'")
  await db.execute("UPDATE guests SET room='204' WHERE id='a'")
  await guest(messages[0], 401)
  assert.equal((await guest()).body.role, null)
})

test('an uncertain SMS uses budget, discloses no provider detail and cannot be verified', async (t) => {
  let failed
  const { db, browser } = fixture(t, {
    async sendCode(number, code) {
      failed = { ...verify, mobile: number, code }
      throw Error('provider detail')
    },
  })
  const guest = browser()
  const { body, cookie } = await guest(send, 503)
  assert.ok(!body.error.includes('provider detail'))
  assert.equal(cookie, undefined)
  await guest(failed, 401)
  assert.equal((await db.execute('SELECT * FROM smsChallenges')).rows.length, 0)
  assert.equal((await db.execute('SELECT used FROM smsBudget')).rows[0].used, 1)
})

test('real delivery requires a production opt-in, provider details and a bounded send limit', async (t) => {
  const settings = {
    VITE_MJ_SMS_LOGIN: '1', VERCEL_ENV: 'production', MJ_SMS_SEND_MODE: 'fast2sms',
    FAST2SMS_API_KEY: 'mock', FAST2SMS_MESSAGE_ID: '1234', FAST2SMS_SENDER_ID: 'MJLIFE',
    MJ_SMS_MAX_SENDS: '2000',
  }
  assert.equal(configuredSmsOtp({}), undefined)
  assert.equal(configuredSmsOtp({ ...settings, VITE_MJ_SMS_LOGIN: undefined }), undefined)
  for (const limit of [0, 2001, 1.5, NaN, undefined]) {
    assert.throws(() => createSmsOtp({ sendCode() {}, limit }))
  }
  const { browser, db } = fixture(t)
  const headers = { origin: 'https://' + host }
  for (const disabled of [{ VERCEL_ENV: 'preview' }, { MJ_SMS_SEND_MODE: undefined }]) {
    const smsOtp = configuredSmsOtp({ ...settings, ...disabled })
    const login = browser(createService({ db, adminSecret: staff.code, smsOtp }))
    assert.deepEqual((await login()).body, { role: null, otpEnabled: true })
    await login(room, 401, headers)
    await login(send, 503, headers)
    assert.equal((await login(staff, 200, headers)).body.role, 'admin')
  }
})

test('OTP sign-in replaces mobile and password sessions, sets secure cookies and activates once', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { db, browser, messages, otp } = fixture(t)
  const options = { db, adminSecret: staff.code }
  const headers = { origin: 'https://' + host }
  const roomLogin = createService(options)
  const smsLogin = createService({ ...options, smsOtp: otp })
  let service = roomLogin
  const guest = browser((...args) => service(...args))
  await browser()()
  await guest({ action: 'login', mobile, password: 'test password' }, 200, headers)
  service = smsLogin
  assert.deepEqual((await guest()).body, { role: null, otpEnabled: true })
  await guest({ action: 'login', mobile, room: '204' }, 400, headers)
  assert.equal((await guest()).body.role, null)
  await guest(room, 401, headers)
  await guest({ ...send, mobile: '+12025550104' }, 400, headers)
  for (let i = 0; i < 2; i++) {
    const challenge = await guest(send, 200, headers)
    assert.match(challenge.cookie, /^__Host-royal_otp_challenge=[\w-]{43}; Max-Age=300; Path=\/; HttpOnly; SameSite=Strict; Secure$/)
    const record = (await db.execute('SELECT * FROM smsChallenges')).rows[0]
    assert.ok(!Object.values(record).includes(messages[i].code))
    assert.ok(!Object.values(record).includes(mobile))
    const login = await guest(messages[i], 200, headers)
    assert.match(login.cookie, /^__Host-royal_service=[\w-]{43}; Max-Age=259200; Path=\/; HttpOnly; SameSite=Strict; Secure$/)
    assert.equal(login.body.guest.room, '204')
    now += 7200000
  }
  assert.deepEqual((await db.execute('SELECT * FROM smsRegistrations')).rows.map(r => [r.guestId, r.activatedAt]),
    [['a', now - 14400000]])
  now += 72 * 3600000
  assert.equal((await guest()).body.role, null)
})

test('one phone can request five codes an hour and a shared network has a separate limit', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { browser, sent } = fixture(t)
  const guest = browser()
  for (let i = 0; i < 5; i++) {
    await guest(send)
    now += 30000
  }
  await guest(send, 429)
  now += 3600000
  await guest(send)
  for (let i = 0; i < 99; i++) await guest({ ...send, mobile: String(9111111111 + i) })
  await guest({ ...send, mobile: '9111111222' }, 429)
  assert.equal(sent.length, 6)
})

test('2,000 simulated guest activations across three days, including a cold start, stop at the event budget', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { db, sent, messages, otp } = fixture(t)
  const instance = () => new RoomService(db, staff.code, { otp })
  let store = instance()
  await store.ready()
  const phone = i => '+91' + (9100000000 + i)
  const guests = Array.from({ length: 2001 }, (_, i) => [
    { sql: 'INSERT INTO guests(id,name,room) VALUES (?,?,?)', args: [String(i), 'Demo', String(i + 1)] },
    { sql: "INSERT INTO stays(guestId,mobile,profile) VALUES (?,?,'{}')", args: [String(i), phone(i)] },
  ])
  await db.batch(guests.flat(), 'write')
  for (let i = 0; i < 2000; i++) {
    if (i === 1000) store = instance()
    const ticket = randomUUID()
    await otp.request(store, phone(i), ticket, 'hotel-wifi')
    assert.equal(messages[i].mobile, phone(i))
    await otp.verify(store, messages[i], ticket, randomUUID(), '')
    now += 100000
  }
  await assert.rejects(otp.request(instance(), phone(2000), randomUUID(), 'hotel-wifi'), { status: 503 })
  assert.equal(sent.length, 2000)
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM smsRegistrations')).rows[0].n, 2000)
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM smsChallenges')).rows[0].n, 0)
})

test('an invited guest signs up through the configured adapter with mocked delivery and the desk sees usage', async (t) => {
  const { browser, db } = fixture(t)
  const headers = { origin: 'https://' + host }
  const staffHeaders = { ...headers, 'x-service-actor': 'admin' }
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(JSON.parse(options.body))
    return Response.json({ return: true, request_id: 'Smock', message: ['SMS sent successfully.'] })
  })
  const smsOtp = configuredSmsOtp({
    VITE_MJ_SMS_LOGIN: '1', VERCEL_ENV: 'production', MJ_SMS_SEND_MODE: 'fast2sms',
    FAST2SMS_API_KEY: 'mock', FAST2SMS_MESSAGE_ID: '1234', FAST2SMS_SENDER_ID: 'MJLIFE',
    MJ_SMS_MAX_SENDS: '1',
  })
  const service = createService({ db, smsOtp, adminSecret: staff.code })
  const owner = browser(service)
  const signIn = await owner(staff, 200, headers)
  assert.deepEqual(signIn.body.smsUsage, { used: 0, limit: 1 })
  const guest = browser(service)
  await owner({ action: 'saveGuest', name: 'Demo Guest', room: '502', stay: { mobile } }, 200, staffHeaders)
  const prompt = await guest(send, 200, headers)
  assert.equal(prompt.body.otpPreview, undefined)
  assert.equal(requests[0].numbers, mobile.slice(3))
  const { body } = await guest({ ...verify, code: requests[0].variables_values }, 200, headers)
  assert.equal(body.guest.room, '502')
  assert.equal(body.guest.name, 'Demo Guest')
  assert.equal(body.smsUsage, undefined)
  const desk = await owner()
  assert.deepEqual(desk.body.smsUsage, { used: 1, limit: 1 })
  await guest({ ...send, mobile: '+919000000307' }, 503, headers)
  assert.equal(requests.length, 1)
})

test('local WhatsApp uses only simulated credit, isolates cookies and stops at 200 sends', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network request') })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { sendWhatsApp, messageLimit, mockWallet } = await import('../server/whatsappPreview.mjs')
  const { readInbox, consumeCode } = await import('../server/smsEmulator.mjs')
  const { browser, db, fixtures, otp } = fixture(t, { sendCode: sendWhatsApp, consumeCode, limit: messageLimit })
  const preview = browser(createService({ db, adminSecret: staff.code, demo: { fixtures, otp, whatsapp: true } }))
  assert.equal((await preview()).body.otpPreview, 'whatsapp')
  await preview({ ...send, mobile: '9000000000' })
  assert.deepEqual(readInbox(), [])
  assert.deepEqual(mockWallet(), { balancePaise: 5000, messagePaise: 25, remaining: 200 })

  const first = await preview(send)
  assert.match(first.cookie, /^royal_whatsapp_challenge=/)
  assert.equal(mockWallet().balancePaise, 4975)
  const [message] = readInbox()
  assert.equal(message.ending, '0204')
  await preview(send, 429)
  await preview({ ...verify, code: wrongCode(message) }, 401)
  assert.equal(mockWallet().remaining, 199)
  const login = await preview({ ...verify, code: message.code })
  assert.match(login.cookie, /^royal_whatsapp_demo=/)
  assert.equal(login.body.guest.room, '204')
  assert.deepEqual(readInbox(), [])
  assert.equal(mockWallet().balancePaise, 4975)

  // Exercise replacements over the duration of the event, respecting per-phone limits.
  for (let i = 1; i < 200; i++) {
    now += 13 * 60000
    await preview(send)
  }
  assert.deepEqual(mockWallet(), { balancePaise: 0, messagePaise: 25, remaining: 0 })
  // Let the hourly phone limit clear before testing the independent wallet limit.
  now += 13 * 60000
  await preview(send, 503)
  assert.equal(mockWallet().balancePaise, 0)
  assert.equal((await db.execute('SELECT used FROM smsBudget')).rows[0].used, 200)
  now += 5 * 60000
  assert.deepEqual(readInbox(), [])
  assert.equal(network.mock.callCount(), 0)
})
