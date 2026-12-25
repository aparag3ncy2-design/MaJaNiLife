import { randomInt, timingSafeEqual } from 'node:crypto'
import { createFast2Sms } from './fast2sms.mjs'
import { mobileNumber, requireValue, row, ServiceError } from './validation.mjs'

const ttlSeconds = 300
const retryAfter = 30
const invalid = 'That code is incorrect or expired. Check the number and try again.'
const unavailable = 'Code sign-in is unavailable. Please contact hospitality.'
const schema = [
  'CREATE TABLE IF NOT EXISTS smsBudget (id INTEGER PRIMARY KEY, used INTEGER NOT NULL)',
  'INSERT OR IGNORE INTO smsBudget(id,used) VALUES (1,0)',
  'CREATE TABLE IF NOT EXISTS smsRequests (phoneHash TEXT, ipHash TEXT, sentAt INTEGER)',
  'CREATE INDEX IF NOT EXISTS smsByPhone ON smsRequests(phoneHash,sentAt)',
  'CREATE INDEX IF NOT EXISTS smsByIp ON smsRequests(ipHash,sentAt)',
  'CREATE INDEX IF NOT EXISTS smsByTime ON smsRequests(sentAt)',
  `CREATE TABLE IF NOT EXISTS smsChallenges (
    phoneHash TEXT PRIMARY KEY, guestId TEXT NOT NULL REFERENCES guests(id),
    ticketHash TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER, attempts INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS smsRegistrations (
    guestId TEXT PRIMARY KEY REFERENCES guests(id), activatedAt INTEGER NOT NULL
  )`,
  `CREATE TRIGGER IF NOT EXISTS smsGuestChange AFTER UPDATE OF name,room,active ON guests
    WHEN NEW.name<>OLD.name OR NEW.room<>OLD.room OR NEW.active<>OLD.active
    BEGIN DELETE FROM smsChallenges WHERE guestId=OLD.id; END`,
  `CREATE TRIGGER IF NOT EXISTS smsPhoneChange AFTER UPDATE OF mobile ON stays
    WHEN NEW.mobile IS NOT OLD.mobile BEGIN
      DELETE FROM smsChallenges WHERE guestId=OLD.guestId;
      DELETE FROM smsRegistrations WHERE guestId=OLD.guestId;
    END`,
]

function indianMobile(input) {
  const mobile = mobileNumber(input)
  requireValue(/^\+91[6-9]\d{9}$/.test(mobile), 'Enter a 10-digit Indian mobile number.')
  return mobile
}

function assignedGuest(tx, mobile) {
  return row(tx, 'SELECT g.id FROM guests g JOIN stays s ON s.guestId=g.id ' +
    "WHERE g.active=1 AND trim(g.room)<>'' AND s.mobile=?", mobile)
}

export function createSmsOtp({ sendCode, consumeCode, limit, exhausted = unavailable }) {
  if (typeof sendCode !== 'function' || !Number.isInteger(limit) || limit < 1 || limit > 2000)
    throw new Error('Set an SMS send limit between 1 and 2000.')

  async function request(store, input, ticket, ipHash) {
    const mobile = indianMobile(input)
    const phoneHash = store.sessionHash('phone:' + mobile)
    const ticketHash = store.sessionHash('sms-ticket:' + ticket)
    const code = String(randomInt(1000000)).padStart(6, '0')
    const verifier = store.sessionHash('sms-code:' + ticket + ':' + code)
    const eligible = await store.transaction(async (tx) => {
      const now = Date.now()
      await tx.batch([
        { sql: 'DELETE FROM smsRequests WHERE sentAt<=?', args: [now - 3600000] },
        { sql: 'DELETE FROM smsChallenges WHERE expires<=?', args: [now] },
      ])
      const phone = await row(tx, 'SELECT MAX(sentAt) AS last, COUNT(*) AS n FROM smsRequests WHERE phoneHash=?', phoneHash)
      const ip = await row(tx, 'SELECT COUNT(*) AS n FROM smsRequests WHERE ipHash=? AND sentAt>?', ipHash, now - 60000)
      requireValue(!phone.n || now - phone.last >= retryAfter * 1000, 'Please wait before requesting a new code.', 429)
      requireValue(phone.n < 5 && ip.n < 100, 'Too many requests. Please try again later.', 429)
      requireValue((await row(tx, 'SELECT used FROM smsBudget WHERE id=1')).used < limit, exhausted, 503)
      await tx.execute({ sql: 'INSERT INTO smsRequests VALUES (?,?,?)', args: [phoneHash, ipHash, now] })
      const guest = await assignedGuest(tx, mobile)
      if (!guest) return false
      await tx.batch([
        'UPDATE smsBudget SET used=used+1 WHERE id=1',
        {
          sql: 'INSERT OR REPLACE INTO smsChallenges(phoneHash,guestId,ticketHash,verifier,expires,attempts) VALUES (?,?,?,?,?,0)',
          args: [phoneHash, guest.id, ticketHash, verifier, now + ttlSeconds * 1000],
        },
      ])
      return true
    })

    // Only send after the reservation commits. Retried database writes must
    // never send a second SMS. Even a timeout can count towards the bill.
    if (eligible) {
      try {
        await sendCode(mobile, code)
      } catch {
        await store.transaction((tx) => tx.execute({
          sql: 'DELETE FROM smsChallenges WHERE phoneHash=? AND ticketHash=?',
          args: [phoneHash, ticketHash],
        }))
        throw new ServiceError(503, unavailable)
      }
    }
    return { role: null, otpPending: true, retryAfter }
  }

  async function verify(store, { mobile: input, code }, ticket, token, previous) {
    const mobile = indianMobile(input)
    requireValue(ticket, invalid, 401)
    requireValue(typeof code === 'string' && /^\d{6}$/.test(code), 'Enter the six-digit code.')
    const phoneHash = store.sessionHash('phone:' + mobile)
    const verifier = store.sessionHash('sms-code:' + ticket + ':' + code)
    const session = await store.transaction(async (tx) => {
      const entry = await row(tx, 'SELECT * FROM smsChallenges WHERE phoneHash=? AND ticketHash=?',
        phoneHash, store.sessionHash('sms-ticket:' + ticket))
      requireValue(entry && entry.expires > Date.now(), invalid, 401)
      requireValue(entry.attempts < 5, 'Too many attempts. Request a new code.', 429)
      if (!timingSafeEqual(Buffer.from(entry.verifier), Buffer.from(verifier))) {
        await tx.execute({ sql: 'UPDATE smsChallenges SET attempts=attempts+1 WHERE phoneHash=?', args: [phoneHash] })
        return null // Commit the failed attempt before responding.
      }
      const guest = await assignedGuest(tx, mobile)
      requireValue(guest?.id === entry.guestId, invalid, 401)
      await tx.batch([
        { sql: 'DELETE FROM smsChallenges WHERE phoneHash=?', args: [phoneHash] },
        { sql: 'INSERT OR IGNORE INTO smsRegistrations(guestId,activatedAt) VALUES (?,?)', args: [guest.id, Date.now()] },
      ])
      // Only hospitality can approve this device for private records.
      return store.startSession(tx, token, previous, guest.id, undefined, { named: true })
    })
    requireValue(session, invalid, 401)
    consumeCode?.(mobile, code)
    return session
  }

  return { request, verify, ttlSeconds, schema, limit }
}

// Local development uses a separate, loopback-only fake transport. Neither
// adding a provider key nor enabling the UI alone can trigger a paid send.
export function configuredSmsOtp(env = process.env) {
  if (env.VITE_MJ_SMS_LOGIN !== '1') return undefined
  if (env.VERCEL_ENV === 'production' && env.MJ_SMS_SEND_MODE === 'fast2sms') {
    try {
      return createSmsOtp({
        limit: Number(env.MJ_SMS_MAX_SENDS),
        sendCode: createFast2Sms({
          apiKey: env.FAST2SMS_API_KEY,
          senderId: env.FAST2SMS_SENDER_ID,
          messageId: env.FAST2SMS_MESSAGE_ID,
        }),
      })
    } catch {
      console.error('Check the SMS provider settings and send limit.')
    }
  }
  // Keep staff sign-in available. A misconfigured OTP deployment must never
  // silently accept room numbers as guest credentials.
  function disabled() { throw new ServiceError(503, unavailable) }
  return { request: disabled, verify: disabled }
}
