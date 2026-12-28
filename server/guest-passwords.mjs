import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { guestMobile } from '../src/service/guestPassword.mjs'
import { requireValue } from './validation.mjs'

const derive = promisify(scrypt)
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const invalidLogin = 'Check your mobile number and password.'

function checkLimits(attempts, ipHash) {
  for (const attempt of attempts.rows) {
    requireValue(attempt.failures < (attempt.ipHash === ipHash ? 15 : 5),
      'Too many tries. Wait five minutes before signing in again.', 429)
  }
}

// This number is a username, not proof of phone ownership. Only staff can
// supply a guest's name and room. The first sign-in creates neither.
async function createGuest(tx, mobile, ipHash, now) {
  // Bound new accounts separately from bad passwords. Allow a full wedding
  // group on the same Wi-Fi without locking out returning guests.
  const rateKey = 'signup:' + ipHash
  const result = await tx.execute({
    sql: `INSERT INTO attempts(ipHash, failures, expires) VALUES (?, 1, ?)
      ON CONFLICT(ipHash) DO UPDATE SET failures=failures+1 WHERE failures<360`,
    args: [rateKey, now + 300_000],
  })
  requireValue(result.rowsAffected, 'Too many new sign-ins. Please try again in five minutes.', 429)
  const id = randomUUID()
  await tx.batch([
    { sql: "INSERT INTO guests(id,name,room) VALUES(?,'','')", args: [id] },
    { sql: "INSERT INTO stays(guestId,mobile,profile) VALUES(?,?,'{}')", args: [id, mobile] },
  ])
  return id
}

export async function guestLogin(store, data, ipHash, token, previous) {
  const mobile = guestMobile(data.mobile)
  const { password } = data
  requireValue(!store.smsOtp && mobile && typeof password === 'string' && password.trim() && password.length <= 256 &&
    Object.keys(data).every(k => ['action', 'mobile', 'password'].includes(k)), invalidLogin, 401)

  await store.ready()
  const account = 'guest:' + store.sessionHash(mobile)
  const limits = () => ({
    sql: 'SELECT ipHash,failures FROM attempts WHERE ipHash IN (?,?) AND expires>?',
    args: [ipHash, account, Date.now()],
  })
  const lookup = {
    sql: `SELECT g.id,g.active,p.salt,p.verifier FROM stays s JOIN guests g ON g.id=s.guestId
      LEFT JOIN guestLogins p ON p.guestId=g.id WHERE s.mobile=?`,
    args: [mobile],
  }
  const [attempts, result] = await store.db.batch([limits(), lookup], 'read')
  checkLimits(attempts, ipHash)
  const guest = result.rows[0]
  // Keep the expensive work outside the write lock, including on unknown phones.
  const salt = guest?.salt ?? randomBytes(16).toString('base64url')
  const key = await derive(password.normalize('NFC'), Buffer.from(salt, 'base64url'), 32, options)
  const matches = timingSafeEqual(key, guest?.verifier
    ? Buffer.from(guest.verifier, 'base64url') : Buffer.alloc(32))

  const session = await store.transaction(async tx => {
    const now = Date.now()
    const [, attempts, current] = await tx.batch([
      { sql: 'DELETE FROM attempts WHERE expires<=?', args: [now] },
      limits(),
      lookup,
    ])
    checkLimits(attempts, ipHash)
    // A simultaneous first login, change of phone or desk reset must never
    // overwrite the winner, even when a conditional database write is retried.
    const record = current.rows[0]
    const unchanged = guest?.active && record?.active && record.id === guest.id &&
      record.salt === guest.salt && record.verifier === guest.verifier
    // Include inactive rows in both reads so a revoked number stays blocked.
    if ((!guest && !record) || (unchanged && (guest.verifier === null || matches))) {
      const id = record?.id ?? await createGuest(tx, mobile, ipHash, now)
      if (!record?.verifier) {
        // First sign-in changes the admin review token even for existing guests.
        await tx.batch([
          {
            sql: 'INSERT INTO guestLogins(guestId,salt,verifier) VALUES(?,?,?)',
            args: [id, salt, key.toString('base64url')],
          },
          'UPDATE serviceFeed SET revision=revision+1 WHERE id=1',
        ])
      }
      await tx.execute({ sql: 'DELETE FROM attempts WHERE ipHash=?', args: [account] })
      return store.startSession(tx, token, previous, id, undefined, { named: false })
    }

    await tx.batch([ipHash, account].map(hash => ({
      sql: `INSERT INTO attempts(ipHash,failures,expires) VALUES(?,1,?)
            ON CONFLICT(ipHash) DO UPDATE SET failures=failures+1`,
      args: [hash, now + 300_000],
    })))
  })
  requireValue(session, invalidLogin, 401)
  return session
}
