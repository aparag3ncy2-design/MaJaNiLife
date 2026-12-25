import { sendNotification } from 'web-push'
import { canReceiveOrders, publish } from './push.mjs'
import { row } from './validation.mjs'

const minute = 60_000
const leaseMs = 2 * minute
const batchSize = 50

// Leave a full day of retention for retries on long schedules.
export function queueOptions(id, hop, at) {
  // New orders are already committed. Only scheduled and retry jobs need a delay.
  const immediate = hop === 0 && id.startsWith('order-') && !id.startsWith('order-test-')
  return {
    delaySeconds: immediate ? 0 : Math.max(1, Math.min(6 * 86400, Math.ceil((at - Date.now()) / 1000))),
    retentionSeconds: 7 * 86400,
    idempotencyKey: id + '-' + hop,
  }
}

async function claim(tx, id) {
  const job = await row(tx, 'SELECT * FROM pushJobs WHERE id=?', id)
  if (!job) throw new Error('Waiting for announcement commit')
  if (job.state === 'cancelled') return {}
  const now = Date.now()
  if (job.state === 'scheduled') {
    if (job.scheduledFor > now) return { next: job.scheduledFor }
    await publish(tx, id, job.message, now)
    await tx.execute('UPDATE serviceFeed SET revision=revision+1 WHERE id=1')
  }
  // Drop opted-out phones, including opt-outs while a retry was waiting.
  await tx.execute({
    sql: `DELETE FROM pushDeliveries WHERE jobId=? AND state='pending' AND NOT EXISTS
      (SELECT 1 FROM pushSubscriptions p WHERE p.id=pushDeliveries.subscriptionId)`,
    args: [id],
  })
  const { rows: phones } = await tx.execute({
    sql: `SELECT p.id,p.endpoint,p.auth,p.p256dh,d.attempts FROM pushDeliveries d
      JOIN pushSubscriptions p ON p.id=d.subscriptionId JOIN guests g ON g.id=p.guestId
      WHERE d.jobId=? AND d.state='pending' AND d.leaseUntil<=? AND g.active=1
      ORDER BY d.leaseUntil LIMIT ?`,
    args: [id, now, batchSize],
  })
  if (!phones.length) return { next: await nextDelivery(tx, id) }
  await tx.batch(phones.map((p) => ({
    sql: 'UPDATE pushDeliveries SET attempts=attempts+1,leaseUntil=? WHERE jobId=? AND subscriptionId=?',
    args: [now + leaseMs, id, p.id],
  })))
  const vapid = await row(tx, 'SELECT publicKey,privateKey FROM pushKeys WHERE id=1')
  const payload = JSON.stringify({ id, title: 'MJ WEDDING', body: job.message })
  return { phones, payload, vapid }
}

async function nextDelivery(tx, id) {
  const result = await row(tx,
    "SELECT MIN(leaseUntil) AS due FROM pushDeliveries WHERE jobId=? AND state='pending'", id)
  return result.due == null ? null : Math.max(Date.now(), result.due)
}

async function sendPhone(phone, payload, vapid, send, ttl = 3600) {
  const { endpoint, p256dh, auth } = phone
  try {
    await send({ endpoint, keys: { p256dh, auth } }, payload, {
      TTL: ttl,
      urgency: 'high',
      timeout: 9000,
      vapidDetails: { subject: 'https://majanilife.vercel.app/', ...vapid },
    })
    return { phone, state: 'sent' }
  } catch (error) {
    const code = error.statusCode
    if (code === 404 || code === 410) return { phone, state: 'failed', expired: true }
    if ((!code || code === 408 || code === 429 || code >= 500) && phone.attempts < 3) {
      const retry = Number(error.headers?.['retry-after']) || 15 * 2 ** phone.attempts
      return { phone, state: 'pending', retryAt: Date.now() + Math.min(900, Math.max(1, retry)) * 1000 }
    }
    return { phone, state: 'failed' }
  }
}

async function record(tx, id, results) {
  const statements = []
  for (const { phone, state, expired, retryAt } of results) {
    statements.push({
      sql: `UPDATE pushDeliveries SET state=?,leaseUntil=?
        WHERE jobId=? AND subscriptionId=? AND state='pending' AND attempts=?`,
      args: [state, retryAt ?? 0, id, phone.id, phone.attempts + 1],
    })
    if (expired) statements.push({ sql: 'DELETE FROM pushSubscriptions WHERE id=?', args: [phone.id] })
  }
  statements.push('UPDATE serviceFeed SET revision=revision+1 WHERE id=1')
  await tx.batch(statements)
  return nextDelivery(tx, id)
}

// Consume a private check once, before contacting the push service. A late
// retry should never ring a device again or fall through to announcements.
async function claimSoundCheck(tx, id) {
  const now = Date.now()
  const phone = await row(tx, `SELECT c.endpoint,c.auth,c.p256dh,c.scheduledFor
    FROM developerPushChecks c JOIN sessions s ON s.tokenHash=c.tokenHash
    WHERE c.id=? AND s.guestId IS NULL AND s.expires>?
      AND NOT EXISTS (SELECT 1 FROM teamSessions WHERE tokenHash=s.tokenHash)
      AND NOT EXISTS (SELECT 1 FROM pushSubscriptions WHERE endpoint=c.endpoint)`, id, now)
  if (phone && phone.scheduledFor > now) return { next: phone.scheduledFor }
  await tx.execute({ sql: 'DELETE FROM developerPushChecks WHERE id=?', args: [id] })
  if (!phone || now - phone.scheduledFor >= minute) return {}
  const vapid = await row(tx, 'SELECT publicKey,privateKey FROM pushKeys WHERE id=1')
  return { phone, vapid }
}

// Short-lived, staff-only deliveries. Recheck access at send time, including
// credential rotation, order state, opt-out, and retries after device logout.
async function claimOrder(tx, id, store) {
  const test = id.startsWith('order-test-')
  const orderId = id.slice('order-'.length)
  const now = Date.now()
  await tx.execute({ sql: 'DELETE FROM orderAlerts WHERE expires<=?', args: [now] })
  if (!test && !await row(tx, "SELECT 1 FROM orders WHERE id=? AND status='Placed'", orderId)) {
    await tx.execute({ sql: 'DELETE FROM orderAlerts WHERE jobId=?', args: [id] })
    return {}
  }
  const { rows } = await tx.execute({
    sql: `SELECT a.phoneId AS id,a.attempts,a.expires,p.endpoint,p.p256dh,p.auth,
        s.guestId,coalesce(t.team,'owner') AS team,t.verifier
      FROM orderAlerts a JOIN orderPhones p ON p.id=a.phoneId
      JOIN sessions s ON s.tokenHash=p.tokenHash LEFT JOIN teamSessions t ON t.tokenHash=s.tokenHash
      WHERE a.jobId=? AND a.due<=? AND s.expires>? AND s.guestId IS NULL
        AND NOT EXISTS (SELECT 1 FROM pushSubscriptions WHERE endpoint=p.endpoint)`,
    args: [id, now, now],
  })
  const phones = rows.filter(p => canReceiveOrders(p) && store.validSession(p))
  // If a worker already holds the lease, let a redelivery pick up an
  // interrupted attempt without resending completed notifications.
  const future = await row(tx,
    'SELECT MIN(due) AS next FROM orderAlerts WHERE jobId=? AND due>? AND due<expires', id, now)
  if (!phones.length) return { next: future.next }
  await tx.batch(phones.map(p => ({
    sql: 'UPDATE orderAlerts SET attempts=attempts+1,due=? WHERE jobId=? AND phoneId=?',
    args: [now + leaseMs, id, p.id],
  })))
  const vapid = await row(tx, 'SELECT publicKey,privateKey FROM pushKeys WHERE id=1')
  const payload = JSON.stringify(test ? { orderTest: true } : { id: orderId, order: true })
  return { phones, payload, vapid, next: future.next }
}

async function deliverOrder(store, id, hop, enqueue, send) {
  const batch = await store.transaction(tx => claimOrder(tx, id, store))
  let next = batch.next
  if (batch.phones) {
    const results = await Promise.all(batch.phones.map(phone => {
      const ttl = Math.ceil((phone.expires - Date.now()) / 1000)
      return ttl > 0
        ? sendPhone(phone, batch.payload, batch.vapid, send, ttl)
        : { phone }
    }))
    const writes = []
    for (const { phone, expired, retryAt } of results) {
      const args = [id, phone.id, phone.attempts + 1]
      if (retryAt && retryAt < phone.expires) {
        next = Math.min(next ?? retryAt, retryAt)
        writes.push({
          sql: 'UPDATE orderAlerts SET due=? WHERE jobId=? AND phoneId=? AND attempts=?',
          args: [retryAt, ...args],
        })
      } else {
        writes.push({ sql: 'DELETE FROM orderAlerts WHERE jobId=? AND phoneId=? AND attempts=?', args })
      }
      if (expired) writes.push({ sql: 'DELETE FROM orderPhones WHERE id=?', args: [phone.id] })
    }
    await store.transaction(tx => tx.batch(writes))
  }
  if (next != null) await enqueue(id, next, hop + 1)
}

// The network calls run outside the retryable database transactions. A queue
// redelivery can only claim outstanding devices whose leases have expired.
export async function deliverPush(store, { id, hop }, enqueue, send = sendNotification) {
  if (id.startsWith('order-')) return deliverOrder(store, id, hop, enqueue, send)
  if (id.startsWith('check-')) {
    await store.ready()
    console.info('MJ notification queue verified', id)
    return
  }
  // Ignore any old guest checks still in the queue when this version goes live.
  if (id.startsWith('sound-')) return
  if (id.startsWith('developer-sound-')) {
    const { next, phone, vapid } = await store.transaction((tx) => claimSoundCheck(tx, id))
    if (next) return enqueue(id, next, hop + 1)
    if (!phone) return
    const payload = JSON.stringify({
      id, title: 'Sound check', body: 'This test alert is just for this device.', soundCheck: true,
    })
    await sendPhone(phone, payload, vapid, send, 30)
    return
  }
  const batch = await store.transaction((tx) => claim(tx, id))
  let next = batch.next
  if (batch.phones) {
    const results = []
    for (let i = 0; i < batch.phones.length; i += 10) {
      const chunk = batch.phones.slice(i, i + 10)
      results.push(...await Promise.all(chunk.map((phone) =>
        sendPhone(phone, batch.payload, batch.vapid, send))))
    }
    next = await store.transaction((tx) => record(tx, id, results))
  }
  if (next != null) await enqueue(id, next, hop + 1)
}
