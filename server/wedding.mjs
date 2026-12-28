import { randomUUID } from 'node:crypto'
import schedule from '../public/events.json' with { type: 'json' }
import { ServiceError, flag, mobileNumber, requireValue, row, text } from './validation.mjs'
import { announce, cancelAnnouncement, pushSchema } from './push.mjs'

const requestTeams = {
  buggy: 'transport',
  transfer: 'transport',
  housekeeping: 'hotel',
  towels: 'hotel',
  luggage: 'hotel',
  checkout: 'hotel',
  medical: 'medical',
  lost: 'hospitality',
  special: 'hospitality',
  room: 'hospitality',
}
export const teams = ['planner', 'hospitality', 'hotel', 'mart', 'transport', 'medical']
// Individual staff codes only. Do not create shared demo or production
// accounts for these roles, and never infer staff access from a guest profile.
export const limitedTeams = ['delivery', 'eventOwner']

// All additions are side tables. Do not recreate guests, sessions or past orders.
export const weddingSchema = [
  `CREATE TABLE IF NOT EXISTS teamSessions (
    tokenHash TEXT PRIMARY KEY REFERENCES sessions(tokenHash) ON DELETE CASCADE,
    team TEXT NOT NULL, verifier TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS stays (
    guestId TEXT PRIMARY KEY REFERENCES guests(id), mobile TEXT UNIQUE, profile TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS deliveryAssignees (
    orderId TEXT PRIMARY KEY REFERENCES orders(id), assignee TEXT, updatedAt INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS stayRequests (
    id TEXT PRIMARY KEY, guestId TEXT NOT NULL REFERENCES guests(id),
    team TEXT NOT NULL, kind TEXT NOT NULL, note TEXT NOT NULL,
    pickup TEXT, destination TEXT, createdAt INTEGER NOT NULL, status TEXT NOT NULL,
    assignee TEXT, reply TEXT, transport TEXT, updatedAt INTEGER
  )`,
  'CREATE INDEX IF NOT EXISTS requestsByGuest ON stayRequests(guestId, createdAt DESC)',
  'CREATE INDEX IF NOT EXISTS requestsByTeam ON stayRequests(team, createdAt DESC)',
  `CREATE TABLE IF NOT EXISTS requestReceipts (
    requestId TEXT PRIMARY KEY REFERENCES stayRequests(id),
    martId TEXT NOT NULL REFERENCES martSessions(id) ON DELETE CASCADE
  )`,
  'CREATE INDEX IF NOT EXISTS requestsBySession ON requestReceipts(martId)',
  // Freeze the address when a guest asks for service, including tickets issued
  // before this upgrade. A later room move must not redirect an existing job.
  `CREATE TABLE IF NOT EXISTS requestDetails (
    requestId TEXT PRIMARY KEY REFERENCES stayRequests(id),
    guestId TEXT NOT NULL REFERENCES guests(id), room TEXT NOT NULL,
    retryKey TEXT, UNIQUE(guestId, retryKey)
  )`,
  `INSERT OR IGNORE INTO requestDetails(requestId,guestId,room)
    SELECT r.id,r.guestId,g.room FROM stayRequests r JOIN guests g ON g.id=r.guestId
    WHERE NOT EXISTS (SELECT 1 FROM requestDetails d WHERE d.requestId=r.id)`,
  `CREATE TABLE IF NOT EXISTS orderChanges (
    orderId TEXT NOT NULL REFERENCES orders(id), action TEXT NOT NULL,
    reason TEXT NOT NULL, createdAt INTEGER NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS changesByOrder ON orderChanges(orderId,action)',
  'CREATE TABLE IF NOT EXISTS weddingSettings (id INTEGER PRIMARY KEY, settings TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS eventUpdates (id TEXT PRIMARY KEY, event TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY, message TEXT NOT NULL, createdAt INTEGER NOT NULL
  )`,
  ...pushSchema,
]

export function weddingStatements(query) {
  return [
    query(`SELECT r.*, g.name, coalesce(d.room,g.room) AS room FROM me CROSS JOIN stayRequests r
      JOIN guests g ON g.id=r.guestId
      LEFT JOIN requestDetails d ON d.requestId=r.id
      WHERE (r.guestId=me.guestId AND (me.martId IS NULL OR r.id IN
        (SELECT requestId FROM requestReceipts WHERE martId=me.martId)))
        OR me.team='owner'
        OR (me.team NOT IN ('delivery','eventOwner') AND r.team=me.team)
        OR (me.team IN ('delivery','eventOwner') AND r.team<>'medical' AND r.kind<>'medical')
      ORDER BY r.createdAt DESC, r.rowid DESC`),
    query('SELECT settings FROM me CROSS JOIN weddingSettings WHERE id=1'),
    query("SELECT event FROM me CROSS JOIN eventUpdates WHERE me.team IS NOT 'delivery'"),
    query(`SELECT id,message,createdAt FROM me CROSS JOIN announcements WHERE me.team IS NOT 'delivery'
      ORDER BY createdAt DESC, announcements.rowid DESC LIMIT 30`),
    query(`SELECT j.id,j.message,j.scheduledFor FROM me CROSS JOIN pushJobs j
      WHERE me.team IN ('owner','planner') AND j.state='scheduled' ORDER BY j.scheduledFor`),
    query(`SELECT (SELECT COUNT(*) FROM pushSubscriptions) AS subscribers
      FROM me WHERE me.team IN ('owner','planner')`),
    query(`SELECT j.id, COUNT(d.subscriptionId) FILTER(WHERE d.state='sent') AS pushSent,
      COUNT(d.subscriptionId) FILTER(WHERE d.state='failed') AS pushFailed,
      COUNT(d.subscriptionId) FILTER(WHERE d.state='pending') AS pushPending
      FROM me CROSS JOIN pushJobs j LEFT JOIN pushDeliveries d ON j.id=d.jobId
      WHERE me.team IN ('owner','planner') AND j.id IN (
        SELECT id FROM announcements ORDER BY createdAt DESC,rowid DESC LIMIT 30)
      GROUP BY j.id`),
  ]
}

// A request summary intentionally excludes free text, routes and contacts.
function requestSummary({ id, team, kind, status, createdAt, updatedAt, name, room }) {
  return { id, team, kind, status, createdAt, updatedAt: updatedAt ?? undefined, name, room, note: '' }
}

export function weddingSnapshot([requests, settings, events, announcements, scheduled, audience, counts], team) {
  const stats = new Map(counts.rows.map((item) => [item.id, item]))
  const limited = limitedTeams.includes(team)
  return {
    requests: requests.rows.map(limited ? requestSummary : (request) => ({
      ...request,
      transport: request.transport ? JSON.parse(request.transport) : undefined,
      pickup: request.pickup || undefined,
      destination: request.destination || undefined,
      updatedAt: request.updatedAt ?? undefined,
      assignee: request.assignee || undefined,
      reply: request.reply || undefined,
    })),
    settings: limited ? {} : JSON.parse(settings.rows[0]?.settings ?? '{}'),
    updates: events.rows.map(({ event }) => JSON.parse(event)),
    announcements: announcements.rows.map((a) => ({ ...a, ...stats.get(a.id) })),
    ...(audience.rows.length && {
      scheduledAnnouncements: scheduled.rows,
      pushSubscribers: audience.rows[0].subscribers,
    }),
  }
}

export function guestData({ id, name, room, listed, active, profile, mobile }, team) {
  const stay = JSON.parse(profile ?? '{}')
  if (limitedTeams.includes(team)) {
    // Explicit projection. New profile fields and private transport details
    // must not become visible to the wedding host or delivery staff.
    const timeOnly = (trip) => trip?.time ? { time: trip.time } : undefined
    return {
      id, name, room, listed: false, active: !!active,
      stay: { arrival: timeOnly(stay.arrival), departure: timeOnly(stay.departure) },
    }
  }
  if (team === 'transport') {
    const { arrival, departure } = stay
    return { id, name, active: !!active, listed: false, room: '', stay: { arrival, departure } }
  }
  if (team === 'hospitality') {
    delete stay.arrival
    delete stay.departure
  }
  if (mobile) stay.mobile = mobile
  return { id, name, room, listed: !!listed, active: !!active, stay }
}

export function assertAccess(me, ...allowed) {
  requireValue(me.team === 'owner' || allowed.includes(me.team), 'Team access required.', 403)
}

function record(input) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input))
}

function fields(source, limits, previous = {}) {
  const result = { ...previous }
  for (const [key, limit] of Object.entries(limits)) {
    if (source[key] !== undefined) result[key] = text(source[key], limit, false) || undefined
  }
  return result
}

function contact(value) {
  const phone = text(value, 32, false)
  requireValue(
    !phone || (/^\+?[\d ()-]+$/.test(phone) && /\d/.test(phone)),
    'Check the phone number.',
  )
  return phone || undefined
}

function transfer(source, previous) {
  record(source)
  const details = fields(source, { time: 80, pickup: 120, driver: 80, vehicle: 80 }, previous)
  if (source.phone !== undefined) details.phone = contact(source.phone)
  return details
}

function validPlace(placeId) {
  requireValue(!placeId || /^[\w-]+$/.test(placeId), 'Check the map location.')
}

async function saveProfile(tx, id, profile) {
  await tx.execute({
    sql: `INSERT INTO stays(guestId,profile) VALUES (?,?)
      ON CONFLICT(guestId) DO UPDATE SET profile=excluded.profile`,
    args: [id, JSON.stringify(profile)],
  })
}

export async function saveListing(tx, me, { listed, shareRoom = false }) {
  const profile = JSON.parse(me.profile ?? '{}')
  // A phone is now a sign-in credential. Ignore old clients' sharing opt-ins.
  profile.shareContact = false
  profile.shareRoom = !!flag(shareRoom) && listed
  await tx.execute({
    sql: 'UPDATE guests SET listed=? WHERE id=?',
    args: [flag(listed), me.guestId],
  })
  await saveProfile(tx, me.guestId, profile)
}

export async function resetSharing(tx, id) {
  const stay = await row(tx, 'SELECT profile FROM stays WHERE guestId=?', id)
  if (stay) {
    const profile = JSON.parse(stay.profile)
    await saveProfile(tx, id, { ...profile, shareContact: false, shareRoom: false })
  }
}

// A staff form may be older than the guest's consent or RSVP. Merge only
// staff-editable fields from it. A contact change ends active sessions.
export async function patchStay(tx, id, stay, team) {
  record(stay)
  const current = await row(
    tx,
    `SELECT s.profile, s.mobile FROM guestDirectory g
    LEFT JOIN stays s ON s.guestId=g.id WHERE g.id=?`,
    id,
  )
  requireValue(current, 'Guest not found.', 404)
  let profile = JSON.parse(current.profile ?? '{}')
  if (team === 'hospitality') {
    requireValue(
      stay.arrival === undefined && stay.departure === undefined,
      'Transport access required.',
      403,
    )
  }
  if (team === 'transport') {
    requireValue(
      Object.keys(stay).every((key) => ['arrival', 'departure'].includes(key)),
      'Transport can only update transfers.',
      403,
    )
  } else {
    profile = fields(
      stay,
      {
        family: 80,
        intro: 160,
        wing: 80,
        roomPlaceId: 64,
        checkout: 80,
        wifi: 150,
      },
      profile,
    )
    validPlace(profile.roomPlaceId)
    if (stay.side !== undefined) {
      requireValue(['bride', 'groom', 'both', ''].includes(stay.side))
      profile.side = stay.side || undefined
    }
    if (stay.mobile !== undefined) {
      const mobile = text(stay.mobile, 32, false) ? mobileNumber(stay.mobile) : null
      if (mobile !== current.mobile) {
        if (mobile) {
          const duplicate = await row(tx, 'SELECT 1 FROM stays WHERE mobile=?', mobile)
          requireValue(!duplicate, 'That mobile number is already registered.', 409)
        }
        profile.shareContact = false
        await tx.batch([
          { sql: 'DELETE FROM pushSubscriptions WHERE guestId=?', args: [id] },
          { sql: 'DELETE FROM sessions WHERE guestId=?', args: [id] },
          { sql: 'DELETE FROM guestLogins WHERE guestId=?', args: [id] },
          {
            sql: `INSERT INTO stays(guestId,mobile,profile) VALUES (?,?,'{}')
              ON CONFLICT(guestId) DO UPDATE SET mobile=excluded.mobile`,
            args: [id, mobile],
          },
        ])
      }
    }
  }
  for (const key of ['arrival', 'departure']) {
    if (stay[key] !== undefined) profile[key] = transfer(stay[key], profile[key])
  }
  await saveProfile(tx, id, profile)
}

async function createRequest(tx, me, request, retryKey) {
  record(request)
  const { kind } = request
  requireValue(typeof kind === 'string' && Object.hasOwn(requestTeams, kind))
  const note = text(request.note, 300, false)
  requireValue(
    note || !['lost', 'special', 'room'].includes(kind),
    'Add details so hospitality can help.',
  )
  const pickup = kind === 'buggy' ? text(request.pickup, 120) : null
  const destination = kind === 'buggy' ? text(request.destination, 120) : null
  requireValue(!pickup || pickup !== destination, 'Choose a different destination.')
  if (retryKey !== undefined) {
    requireValue(typeof retryKey === 'string' && /^[\w-]{8,80}$/.test(retryKey))
    const existing = await row(
      tx,
      `SELECT r.kind,r.note,r.pickup,r.destination,b.martId FROM requestDetails d
        JOIN stayRequests r ON r.id=d.requestId
        LEFT JOIN requestReceipts b ON b.requestId=r.id
        WHERE d.guestId=? AND d.retryKey=?`,
      me.guestId,
      retryKey,
    )
    if (existing) {
      requireValue(
        (!me.martId || me.martId === existing.martId) &&
          existing.kind === kind && existing.note === note &&
          existing.pickup === pickup && existing.destination === destination,
        'This reference is already in use. Review your requests.',
        409,
      )
      return
    }
  }
  const requestId = randomUUID()
  await tx.execute({
    sql: `INSERT INTO stayRequests(id,guestId,team,kind,note,pickup,destination,createdAt,status)
        VALUES(?,?,?,?,?,?,?,?,'Received')`,
    args: [
      requestId,
      me.guestId,
      requestTeams[kind],
      kind,
      note,
      pickup,
      destination,
      Date.now(),
    ],
  })
  await tx.execute({
    sql: 'INSERT INTO requestDetails(requestId,guestId,room,retryKey) VALUES(?,?,?,?)',
    args: [requestId, me.guestId, me.room, retryKey ?? null],
  })
  if (me.martId) {
    await tx.execute({
      sql: 'INSERT INTO requestReceipts(requestId,martId) VALUES(?,?)',
      args: [requestId, me.martId],
    })
  }
}

async function updateRequest(tx, me, data) {
  const id = text(data.id, 64)
  const current = await row(tx, 'SELECT * FROM stayRequests WHERE id=?', id)
  requireValue(
    current && (me.team === 'owner' || current.team === me.team),
    'Request not found.',
    404,
  )
  const allowed =
    current.status === 'Received'
      ? ['Received', 'Confirmed', 'Completed', 'Cancelled']
      : current.status === 'Confirmed'
        ? ['Confirmed', 'Completed', 'Cancelled']
        : []
  requireValue(
    allowed.includes(data.status),
    'This request has changed. Refresh and try again.',
    409,
  )
  const { assignee, reply } = fields(data, { assignee: 70, reply: 300 }, current)
  requireValue(data.status !== 'Cancelled' || reply, 'Explain the cancellation in the guest reply.')
  let transport = current.transport
  if (data.transport !== undefined) {
    requireValue(current.team === 'transport')
    transport = JSON.stringify(transfer(data.transport, JSON.parse(transport ?? '{}')))
  }
  await tx.execute({
    sql: `UPDATE stayRequests SET status=?,assignee=?,reply=?,transport=?,updatedAt=? WHERE id=?`,
    args: [data.status, assignee || null, reply || null, transport, Date.now(), id],
  })
}

async function readSettings(tx) {
  return JSON.parse(
    (await row(tx, 'SELECT settings FROM weddingSettings WHERE id=1'))?.settings ?? '{}',
  )
}

async function saveSettings(tx, me, changes) {
  record(changes)
  const settings = await readSettings(tx)
  if (changes.contacts !== undefined) {
    assertAccess(me, 'hospitality')
    record(changes.contacts)
    settings.contacts ??= {}
    for (const key of ['reception', 'transport', 'medical', 'hospitality']) {
      if (changes.contacts[key] !== undefined)
        settings.contacts[key] = contact(changes.contacts[key])
    }
  }
  if (Object.keys(changes).some((key) => key !== 'contacts')) {
    assertAccess(me, 'mart')
    for (const key of ['martOpen', 'martClose']) {
      if (changes[key] === undefined) continue
      const value = text(changes[key], 5, false)
      requireValue(!value || /^([01]\d|2[0-3]):[0-5]\d$/.test(value), 'Use a 24-hour time.')
      settings[key] = value || undefined
    }
    requireValue(!!settings.martOpen === !!settings.martClose, 'Enter both delivery times.')
    if (changes.martPaused !== undefined) settings.martPaused = !!flag(changes.martPaused)
  }
  await tx.execute({
    sql: `INSERT INTO weddingSettings(id,settings) VALUES(1,?)
      ON CONFLICT(id) DO UPDATE SET settings=excluded.settings`,
    args: [JSON.stringify(settings)],
  })
}

export async function canDeliver(tx, timestamp) {
  const { martOpen, martClose, martPaused } = await readSettings(tx)
  requireValue(!martPaused, 'MJ Mart is paused. Please try again later.', 409)
  if (!martOpen || martOpen === martClose) return
  const time = new Date(timestamp + 330 * 60_000).toISOString().slice(11, 16)
  const open =
    martOpen < martClose
      ? time >= martOpen && time < martClose
      : time >= martOpen || time < martClose
  requireValue(open, 'Choose a time within MJ Mart delivery hours.', 409)
}

async function saveEvent(tx, input, message, dispatch) {
  record(input)
  const id = text(input.id, 64)
  const original = schedule.events.find((event) => event.id === id)
  requireValue(original, 'Event not found.', 404)
  const current = await row(tx, 'SELECT event FROM eventUpdates WHERE id=?', id)
  const event = fields(
    input,
    {
      timeLabel: 60,
      endLabel: 60,
      venue: 120,
      placeId: 64,
      menu: 500,
      dressCode: 500,
      wardrobeUrl: 500,
    },
    current ? JSON.parse(current.event) : { id },
  )
  for (const label of [event.timeLabel, event.endLabel]) {
    requireValue(
      !label ||
        !/[\d:]/.test(label) ||
        /^(0?[1-9]|1[0-2]):[0-5]\d (AM|PM)(?: sharp| onwards)?$/.test(label),
      'Use a clock time such as 7:30 PM or a daypart.',
    )
  }
  // An explicit blank clears an old map pin when a new venue is unconfirmed.
  if (input.placeId === '') event.placeId = ''
  validPlace(event.placeId)
  if (event.wardrobeUrl) {
    requireValue(
      URL.canParse(event.wardrobeUrl) && new URL(event.wardrobeUrl).protocol === 'https:',
      'Use an HTTPS link to the wardrobe planner.',
    )
  }
  await tx.execute({
    sql: `INSERT INTO eventUpdates(id,event) VALUES (?,?)
      ON CONFLICT(id) DO UPDATE SET event=excluded.event`,
    args: [id, JSON.stringify(event)],
  })
  const summary = [
    original.title,
    event.timeLabel || original.timeLabel,
    event.venue || original.venue,
  ]
  await announce(tx, { message: message || summary.join(' · ') }, dispatch)
}

export async function writeWedding(tx, me, data, dispatch) {
  if (me.guestId) {
    if (data.action === 'request') return createRequest(tx, me, data.request, data.requestId)
    if (data.action === 'rsvp') {
      requireValue(['yes', 'no', 'maybe'].includes(data.rsvp))
      const profile = JSON.parse(me.profile ?? '{}')
      return saveProfile(tx, me.guestId, { ...profile, rsvp: data.rsvp })
    }
    throw new ServiceError(403, 'Staff access required.')
  }
  switch (data.action) {
    case 'saveStay':
      assertAccess(me, 'hospitality', 'transport')
      return patchStay(tx, text(data.id, 64), data.stay, me.team)
    case 'updateRequest':
      assertAccess(me, 'hospitality', 'hotel', 'transport', 'medical')
      return updateRequest(tx, me, data)
    case 'settings':
      assertAccess(me, 'hospitality', 'mart')
      return saveSettings(tx, me, data.settings)
    case 'saveEvent':
      assertAccess(me, 'planner')
      return saveEvent(tx, data.event, data.message, dispatch)
    case 'announce':
      assertAccess(me, 'planner')
      return announce(tx, data, dispatch)
    case 'cancelAnnouncement':
      assertAccess(me, 'planner')
      return cancelAnnouncement(tx, data.id)
    case 'assign': {
      assertAccess(me, 'mart')
      const id = text(data.id, 64)
      const order = await row(tx, 'SELECT status FROM orders WHERE id=?', id)
      requireValue(order, 'Order not found.', 404)
      requireValue(!['Delivered', 'Cancelled'].includes(order.status), 'This order is closed.', 409)
      await tx.execute({
        sql: `INSERT INTO deliveryAssignees(orderId,assignee,updatedAt) VALUES (?,?,?)
          ON CONFLICT(orderId) DO UPDATE SET assignee=excluded.assignee,updatedAt=excluded.updatedAt`,
        args: [id, text(data.assignee, 70, false), Date.now()],
      })
      return
    }
    default:
      throw new ServiceError(400, 'Unknown action.')
  }
}
