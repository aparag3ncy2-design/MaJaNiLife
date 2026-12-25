import { ECDH, randomUUID } from 'node:crypto'
import { ServiceError, requireValue, row, text } from './validation.mjs'

// The private signing key and subscriptions live only in the encrypted event
// database. Only guest announcements can outlive the login that opted in.
export const pushSchema = [
  `CREATE TABLE IF NOT EXISTS pushKeys (
    id INTEGER PRIMARY KEY CHECK(id=1), publicKey TEXT NOT NULL, privateKey TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pushSubscriptions (
    id TEXT PRIMARY KEY, deviceId TEXT NOT NULL UNIQUE, guestId TEXT NOT NULL REFERENCES guests(id),
    endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL
  )`,
  // A staff endpoint belongs to a live login, never to the guest mailing list.
  `CREATE TABLE IF NOT EXISTS orderPhones (
    id TEXT PRIMARY KEY, tokenHash TEXT NOT NULL UNIQUE REFERENCES sessions(tokenHash) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS orderAlerts (
    jobId TEXT NOT NULL, phoneId TEXT NOT NULL REFERENCES orderPhones(id) ON DELETE CASCADE,
    attempts INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL, expires INTEGER NOT NULL,
    PRIMARY KEY(jobId,phoneId)
  )`,
  // Keep temporary developer targets out of the wedding subscriber list.
  `CREATE TABLE IF NOT EXISTS developerPushChecks (
    id TEXT PRIMARY KEY, scheduledFor INTEGER NOT NULL,
    tokenHash TEXT NOT NULL UNIQUE REFERENCES sessions(tokenHash) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pushJobs (
    id TEXT PRIMARY KEY, requestId TEXT UNIQUE, message TEXT NOT NULL, scheduledFor INTEGER,
    state TEXT NOT NULL CHECK(state IN ('scheduled','published','cancelled'))
  )`,
  `CREATE TABLE IF NOT EXISTS pushDeliveries (
    jobId TEXT NOT NULL REFERENCES pushJobs(id), subscriptionId TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
    leaseUntil INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(jobId,subscriptionId)
  )`,
]

function validateSubscription(subscription) {
  const { endpoint, keys } = subscription ?? {}
  requireValue(typeof endpoint === 'string' && endpoint.length <= 2048 && URL.canParse(endpoint))
  const url = new URL(endpoint)
  // Only accept unambiguous HTTPS endpoints issued by browser push services.
  const allowed = [
    'fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.apple.com',
    'notify.windows.com', 'push.services.mozilla.com',
  ]
  requireValue(
    url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
      url.href === endpoint && url.pathname.length > 1 &&
      allowed.some((host) => url.hostname === host || url.hostname.endsWith('.' + host)),
    'This browser’s push service is unsupported.',
  )
  for (const [key, length] of [[keys?.p256dh, 65], [keys?.auth, 16]]) {
    requireValue(typeof key === 'string' && /^[\w-]+$/.test(key) &&
      Buffer.from(key, 'base64url').length === length)
  }
  try {
    ECDH.convertKey(Buffer.from(keys.p256dh, 'base64url'), 'prime256v1')
  } catch {
    throw new ServiceError(400, 'Invalid notification subscription.')
  }
}

// Only the private owner signs in without a team credential. In particular,
// the shared owner PIN has a verifier and cannot run a device test.
export function canTestPush(me) {
  return me.team === 'owner' && me.verifier === null && me.guestId === null
}

async function publicKey(tx) {
  const stored = await row(tx, 'SELECT publicKey FROM pushKeys WHERE id=1')
  if (stored) return stored.publicKey
  const { generateVAPIDKeys } = await import('web-push')
  const keys = generateVAPIDKeys()
  await tx.execute({
    sql: 'INSERT INTO pushKeys(id,publicKey,privateKey) VALUES(1,?,?)',
    args: [keys.publicKey, keys.privateKey],
  })
  return keys.publicKey
}

export function canReceiveOrders(me) {
  return !me.guestId && ['owner', 'mart', 'delivery', 'eventOwner'].includes(me.team)
}

async function orderPhone(tx, me, data, check) {
  requireValue(canReceiveOrders(me), 'Order access required.', 403)
  if (data.action === 'orderConfig') return { enabled: true, publicKey: await publicKey(tx) }
  if (data.action === 'subscribeOrders') {
    validateSubscription(data.subscription)
    const { endpoint, keys } = data.subscription
    requireValue(await row(tx, 'SELECT 1 FROM pushKeys'), 'Refresh to set up alerts.', 409)
    requireValue(!await row(tx, 'SELECT 1 FROM pushSubscriptions WHERE endpoint=?', endpoint),
      'Guest devices cannot receive staff alerts.', 409)
    const prior = await row(tx, 'SELECT * FROM orderPhones WHERE tokenHash=?', me.tokenHash)
    if (prior?.endpoint !== endpoint || prior.p256dh !== keys.p256dh || prior.auth !== keys.auth) {
      await tx.batch([
        { sql: 'DELETE FROM orderPhones WHERE tokenHash=? OR endpoint=?', args: [me.tokenHash, endpoint] },
        {
          sql: 'INSERT INTO orderPhones(id,tokenHash,endpoint,p256dh,auth) VALUES (?,?,?,?,?)',
          args: [randomUUID(), me.tokenHash, endpoint, keys.p256dh, keys.auth],
        },
      ])
    }
    return { subscribed: true }
  }
  const endpoint = text(data.endpoint, 2048)
  const phone = await row(tx, 'SELECT id FROM orderPhones WHERE tokenHash=? AND endpoint=?', me.tokenHash, endpoint)
  if (data.action === 'orderStatus') return { subscribed: !!phone }
  if (data.action === 'unsubscribeOrders') {
    if (phone) await tx.execute({ sql: 'DELETE FROM orderPhones WHERE id=?', args: [phone.id] })
    return { subscribed: false }
  }
  requireValue(phone, 'Enable order alerts on this phone first.', 409)
  const { id, scheduledFor, enqueue } = check
  const prior = await row(tx, `SELECT due FROM orderAlerts WHERE phoneId=?
    AND jobId LIKE 'order-test-%' AND due>?`, phone.id, Date.now())
  if (prior) return { scheduledFor: prior.due }
  await tx.execute({
    sql: 'INSERT INTO orderAlerts(jobId,phoneId,due,expires) VALUES (?,?,?,?)',
    args: [id, phone.id, scheduledFor, scheduledFor + 30_000],
  })
  await queueNotification(enqueue, id, scheduledFor)
  return { scheduledFor }
}

// Capture recipients with the receipt. A new login must not inherit old alerts.
export async function targetOrderPhones(tx, orderId, now) {
  const result = await tx.execute({
    sql: `INSERT INTO orderAlerts(jobId,phoneId,due,expires)
      SELECT ?,p.id,?,? FROM orderPhones p JOIN sessions s ON p.tokenHash=s.tokenHash
      WHERE s.guestId IS NULL AND s.expires>?`,
    args: ['order-' + orderId, now, now + 300_000, now],
  })
  return result.rowsAffected > 0
}

export async function phoneAlerts(tx, me, data, check) {
  if (['orderConfig', 'subscribeOrders', 'orderStatus', 'unsubscribeOrders', 'testOrder'].includes(data?.action))
    return orderPhone(tx, me, data, check)
  const developer = canTestPush(me)
  const guest = me.guestId && me.deviceId
  requireValue(developer || guest, 'Phone alerts unavailable for this account.', 403)
  if (!data) {
    const subscribed = guest && await row(tx, 'SELECT 1 FROM pushSubscriptions WHERE deviceId=?', me.deviceId)
    return { enabled: true, publicKey: await publicKey(tx), subscribed: !!subscribed }
  }
  if (data.action === 'testSound') {
    requireValue(developer, 'Private owner access required.', 403)
    validateSubscription(data.subscription)
    const { endpoint, keys } = data.subscription
    requireValue(await row(tx, 'SELECT 1 FROM pushKeys'), 'Refresh to set up alerts.', 409)
    requireValue(!await row(tx, 'SELECT 1 FROM pushSubscriptions WHERE endpoint=?', endpoint),
      'Guest devices cannot receive test alerts.', 409)
    await tx.execute({ sql: 'DELETE FROM developerPushChecks WHERE scheduledFor<=?', args: [Date.now() - 60_000] })
    const prior = await row(tx, `SELECT scheduledFor FROM developerPushChecks
      WHERE tokenHash=? AND endpoint=? AND p256dh=? AND auth=?`, me.tokenHash, endpoint, keys.p256dh, keys.auth)
    if (prior) return { scheduledFor: prior.scheduledFor }
    const { id, scheduledFor, enqueue } = check
    const inserted = await tx.execute({
      sql: `INSERT INTO developerPushChecks(id,scheduledFor,tokenHash,endpoint,p256dh,auth)
        VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      args: [id, scheduledFor, me.tokenHash, endpoint, keys.p256dh, keys.auth],
    })
    requireValue(inserted.rowsAffected, 'Another test is pending.', 409)
    await queueNotification(enqueue, id, scheduledFor)
    return { scheduledFor }
  }
  requireValue(guest, 'Sign in as a guest to manage phone alerts.', 403)
  if (data.action === 'status') {
    // A room session may have expired since this browser opted in.
    const endpoint = text(data.endpoint, 2048)
    const existing = await row(tx, 'SELECT deviceId FROM pushSubscriptions WHERE guestId=? AND endpoint=?',
      me.guestId, endpoint)
    if (existing && existing.deviceId !== me.deviceId) {
      await tx.execute({
        sql: 'UPDATE OR REPLACE pushSubscriptions SET deviceId=? WHERE guestId=? AND endpoint=?',
        args: [me.deviceId, me.guestId, endpoint],
      })
    }
    return { subscribed: !!existing }
  }
  if (data.action === 'subscribe') {
    validateSubscription(data.subscription)
    const { endpoint, keys } = data.subscription
    requireValue(await row(tx, 'SELECT 1 FROM pushKeys'), 'Refresh to set up alerts.', 409)
    requireValue(!await row(tx, 'SELECT 1 FROM orderPhones WHERE endpoint=?', endpoint),
      'Sign out of staff alerts on this device first.', 409)
    const current = await row(tx, 'SELECT * FROM pushSubscriptions WHERE deviceId=?', me.deviceId)
    if (current?.endpoint === endpoint && current.auth === keys.auth && current.p256dh === keys.p256dh)
      return { subscribed: true }
    await tx.batch([
      { sql: 'DELETE FROM developerPushChecks WHERE endpoint=?', args: [endpoint] },
      { sql: 'DELETE FROM pushSubscriptions WHERE deviceId=? OR endpoint=?', args: [me.deviceId, endpoint] },
      {
        sql: 'INSERT INTO pushSubscriptions(id,deviceId,guestId,endpoint,p256dh,auth) VALUES (?,?,?,?,?,?)',
        args: [randomUUID(), me.deviceId, me.guestId, endpoint, keys.p256dh, keys.auth],
      },
    ])
  } else {
    requireValue(data.action === 'unsubscribe')
    await tx.execute({
      sql: 'DELETE FROM pushSubscriptions WHERE deviceId=? OR (guestId=? AND endpoint=?)',
      args: [me.deviceId, me.guestId, text(data.endpoint ?? '', 2048, false)],
    })
  }
  await tx.execute('UPDATE serviceFeed SET revision=revision+1 WHERE id=1')
  return { subscribed: data.action === 'subscribe' }
}

export async function publish(tx, id, message, now) {
  // Resolve the audience when the announcement goes out, including guests who
  // opted in between scheduling and the event.
  await tx.batch([
    { sql: "UPDATE pushJobs SET state='published' WHERE id=?", args: [id] },
    { sql: 'INSERT INTO announcements(id,message,createdAt) VALUES (?,?,?)', args: [id, message, now] },
    {
      sql: `INSERT INTO pushDeliveries(jobId,subscriptionId)
        SELECT ?,p.id FROM pushSubscriptions p JOIN guests g ON p.guestId=g.id WHERE g.active=1`,
      args: [id],
    },
  ])
}

export async function announce(tx, data, dispatch) {
  const message = text(data.message, 300)
  const { requestId, scheduledFor } = data
  if (requestId !== undefined) {
    requireValue(typeof requestId === 'string' && /^[\w-]{8,100}$/.test(requestId))
    const prior = await row(tx, 'SELECT * FROM pushJobs WHERE requestId=?', requestId)
    if (prior) {
      requireValue(prior.message === message && prior.scheduledFor === (scheduledFor ?? null) &&
        prior.state !== 'cancelled', 'This request was already used. Refresh and try again.', 409)
      return
    }
  }
  const now = Date.now()
  requireValue(scheduledFor === undefined || (Number.isSafeInteger(scheduledFor) &&
    scheduledFor > now && scheduledFor <= 8640000000000000), 'Choose a future date and time in IST.')
  const { id, enqueue } = dispatch
  await tx.execute({
    sql: "INSERT INTO pushJobs(id,requestId,message,scheduledFor,state) VALUES (?,?,?,?,'scheduled')",
    args: [id, requestId ?? null, message, scheduledFor ?? null],
  })
  if (!scheduledFor) {
    await publish(tx, id, message, now)
    if (!await row(tx, 'SELECT 1 FROM pushDeliveries WHERE jobId=? LIMIT 1', id)) return
  }
  // Queue admission precedes commit so a queue outage rolls the whole change
  // back. The same ID is used on a Blob write retry. Workers require the
  // committed row before they send anything.
  await queueNotification(enqueue, id, scheduledFor ?? now)
}

async function queueNotification(enqueue, id, at) {
  try {
    await enqueue(id, at)
  } catch {
    throw new ServiceError(503, 'Could not queue the notification. Please try again.')
  }
}

export async function cancelAnnouncement(tx, id) {
  const result = await tx.execute({
    sql: "UPDATE pushJobs SET state='cancelled' WHERE id=? AND state='scheduled'",
    args: [text(id, 64)],
  })
  requireValue(result.rowsAffected, 'This announcement is no longer scheduled.', 409)
}
