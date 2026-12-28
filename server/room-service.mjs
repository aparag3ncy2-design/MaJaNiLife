import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { isRoomNumber, roomKey } from '../src/service/room.mjs'
import { orderLimit } from '../src/service/orderLimit.mjs'

import { flag, mobileNumber, requireValue, row, ServiceError, text } from './validation.mjs'
import { normalizeName } from '../src/service/guestImport.mjs'
import { guestLogin } from './guest-passwords.mjs'
import { importGuests, importRooms } from './guest-signups.mjs'
import { decodePhoto, validPhotoId } from './product-photos.mjs'
import { canTestPush, phoneAlerts, targetOrderPhones } from './push.mjs'
import {
  assertAccess,
  canDeliver,
  guestData,
  limitedTeams,
  patchStay,
  resetSharing,
  saveListing,
  teams,
  weddingSchema,
  weddingSnapshot,
  weddingStatements,
  writeWedding,
} from './wedding.mjs'

const approvalWindow = 10 * 60_000

const defaultCategories = ['Snacks', 'Drinks', 'Chocolates', 'Essentials']
const reservedCategories = ['food', 'all items', 'buy again', 'directory', 'sign in', 'sign out']
const staples = [
  ['kurkure', 'Kurkure', '1 pack', 'Snacks'],
  ['dairymilk', 'Dairy Milk', '1 bar', 'Chocolates'],
  ['bhujia', 'Bhujia', '1 pack', 'Snacks'],
  ['aampanna', 'Aam Panna', '1 serving', 'Drinks'],
  ['goodday', 'Good Day', '1 pack', 'Snacks'],
  ['coffee', 'Coffee', '1 serving', 'Drinks'],
  ['tictac', 'Tic Tac', '1 pack', 'Snacks'],
  ['wipes', 'Wet Wipes', '1 pack', 'Essentials'],
  ['lipbalm', 'Lip Balm', '1 stick', 'Essentials'],
  ['bandaid', 'Band-Aid', '1 strip', 'Essentials'],
]
const additions = [
  ['crocin', 'Crocin', 'Paracetamol', 'Essentials'],
  ['ors', 'ORS', '1 sachet', 'Essentials'],
]
const mart = [
  ['water', 'Drinking Water', 'Sealed bottle · 1 litre', 'Drinks'],
  ['dental', 'Dental Kit', 'Toothbrush & toothpaste', 'Essentials'],
  ['pads', 'Sanitary Pads', '1 pack', 'Essentials'],
  ['hairties', 'Hair Ties', '1 set', 'Essentials'],
  ['pins', 'Safety Pins', '1 set', 'Essentials'],
  ['tape', 'Fashion Tape', '1 pack', 'Essentials'],
  ['sewing', 'Sewing Kit', '1 kit', 'Essentials'],
  ['cable', 'Charging Cable', 'Specify your connector in the order notes', 'Essentials'],
  ['powerbank', 'Powerbank', 'On loan · Please return to hospitality', 'Essentials'],
]
// Promote the original blue captions once. Subsequent edits (including clearing
// a description or changing the photo) belong entirely to the team.
const guestDescriptions = {
  kurkure: 'For your midnight cravings.',
  dairymilk: 'Kuch meetha ho jaaye!',
  bhujia: 'A little taste of Rajasthan.',
  aampanna: 'Sip, sip, baraat!',
  goodday: 'Good day, better wedding.',
  coffee: 'Because the baraat is at 9 AM!',
  tictac: 'For those close-up conversations.',
  wipes: 'Haldi happens.',
  lipbalm: 'Udaipur winters are no joke.',
  bandaid: 'For when your juttis betray you.',
  crocin: 'Takes care of them all, paracetamol.',
  ors: 'Thank us later.',
  chai: 'Chai before the dance floor.',
  water: 'Hydrate between dances.',
  towels: 'A fresh start.',
  dental: 'Ready for the close-up.',
  pads: 'A little backup.',
  hairties: 'For the dance floor.',
  pins: 'Keep the pleats in place.',
  tape: 'For a secure fit.',
  sewing: 'A stitch in time.',
  cable: 'Stay connected.',
  powerbank: 'On loan for the celebrations.',
}
const originalDescriptions = [
  ...staples, ...additions, ...mart,
  ['chai', 'Masala Chai', 'Cardamom & ginger · 1 cup'],
  ['towels', 'Fresh Towels', 'Set of 2 bath towels'],
].map(([id, name, previous]) => [id, name, previous, guestDescriptions[id]])

const menuOrder = new Map([...staples, ...additions, ...mart].map(([id], index) => [id, index]))
const rank = ({ id }) => menuOrder.get(id) ?? menuOrder.size
const orderable = (name) =>
  /^crocin$/i.test(name.trim()) ||
  !/\b(?:crocin|paracetamol|acetaminophen|medicines?|medications?)\b/i.test(name)

const catalogTables = 'products p JOIN martCategories c ON c.name=p.category'

function menuProducts(rows, includeHidden = false) {
  return rows
    .filter((p) => includeHidden || (p.available && orderable(p.name)))
    .sort((a, b) => a.position - b.position || rank(a) - rank(b))
    .map(({ id, name, description, category, photo, price, available }) => ({
      id,
      name,
      description,
      category,
      photo,
      price,
      available: !!available,
    }))
}

// Each change has a WHERE clause. Gate the entire upgrade, including the feed
// revision, so cold starts preserve later staff edits and cached responses.
function menuMigration(version, ...changes) {
  const pending = 'AND NOT EXISTS (SELECT 1 FROM serviceMigrations WHERE name=?)'
  return [
    ...changes.map(({ sql, args = [] }) => ({ sql: `${sql} ${pending}`, args: [...args, version] })),
    { sql: `UPDATE serviceFeed SET revision=revision+1 WHERE id=1 ${pending}`, args: [version] },
    { sql: 'INSERT OR IGNORE INTO serviceMigrations VALUES (?)', args: [version] },
  ]
}

function addMenuItems(version, items) {
  return menuMigration(version, {
    sql: `WITH menu(id,name,description,category) AS (
      VALUES ${items.map(() => '(?,?,?,?)').join(',')}
    )
    INSERT OR IGNORE INTO products(id,name,description,category,photo,price,available)
      SELECT id,name,description,category,id,0,1 FROM menu
      WHERE NOT EXISTS (SELECT 1 FROM products p WHERE trim(p.name)=menu.name COLLATE NOCASE)`,
    args: items.flat(),
  })
}

const schema = [
  `CREATE TABLE IF NOT EXISTS guests (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, room TEXT NOT NULL,
    codeHash TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 1, listed INTEGER NOT NULL DEFAULT 0
  )`,
  // Closed tickets have non-null guest references. Their stripped records
  // must never be offered as editable or restorable guest accounts.
  'CREATE TABLE IF NOT EXISTS deletedGuests (guestId TEXT PRIMARY KEY NOT NULL REFERENCES guests(id))',
  `CREATE VIEW IF NOT EXISTS guestDirectory AS
    SELECT * FROM guests WHERE id NOT IN (SELECT guestId FROM deletedGuests)`,
  // Separate from retired, staff-issued passwords which may still be present
  // in older stores and were not bound to the current phone number.
  `CREATE TABLE IF NOT EXISTS guestLogins (
    guestId TEXT PRIMARY KEY REFERENCES guests(id) ON DELETE CASCADE,
    salt TEXT NOT NULL, verifier TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL,
    category TEXT NOT NULL, photo TEXT NOT NULL, price INTEGER NOT NULL,
    available INTEGER NOT NULL
  )`,
  // Keep the original order details even after the guest or menu changes.
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, guestId TEXT NOT NULL REFERENCES guests(id),
    name TEXT NOT NULL, room TEXT NOT NULL, destination TEXT NOT NULL, note TEXT NOT NULL,
    items TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL, createdAt INTEGER NOT NULL,
    retryKey TEXT NOT NULL, requestHash TEXT NOT NULL, UNIQUE(guestId, retryKey)
  )`,
  'CREATE INDEX IF NOT EXISTS ordersGuest ON orders(guestId, createdAt DESC)',
  'CREATE INDEX IF NOT EXISTS ordersTime ON orders(createdAt DESC)',
  // Existing databases can add optional delivery preferences without rebuilding orders.
  `CREATE TABLE IF NOT EXISTS deliveryRequests (
    orderId TEXT PRIMARY KEY REFERENCES orders(id), scheduledFor INTEGER, priority INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    tokenHash TEXT PRIMARY KEY, guestId TEXT REFERENCES guests(id), expires INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS martSessions (
    tokenHash TEXT PRIMARY KEY REFERENCES sessions(tokenHash) ON DELETE CASCADE,
    id TEXT UNIQUE NOT NULL, named INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS deviceAccess (
    deviceId TEXT PRIMARY KEY REFERENCES martSessions(id) ON DELETE CASCADE,
    createdAt INTEGER NOT NULL, approved INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS martReceipts (
    orderId TEXT PRIMARY KEY REFERENCES orders(id),
    martId TEXT NOT NULL REFERENCES martSessions(id) ON DELETE CASCADE
  )`,
  'CREATE INDEX IF NOT EXISTS receiptsBySession ON martReceipts(martId)',
  'CREATE TABLE IF NOT EXISTS attempts (ipHash TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS serviceFeed (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL)',
  'INSERT OR IGNORE INTO serviceFeed VALUES (1,1)',
  // Convert old menus only. Historical receipts remain as originally placed.
  'UPDATE serviceFeed SET revision=revision+1 WHERE id=1 AND EXISTS (SELECT 1 FROM products WHERE price<>0)',
  'UPDATE products SET price=0 WHERE price<>0',
  // Seed once, in the same transaction as the revision and migration marker.
  // Leave staff edits and previously added items with matching names intact.
  'CREATE TABLE IF NOT EXISTS serviceMigrations (name TEXT PRIMARY KEY)',
  ...addMenuItems('staples-v1', staples),
  ...addMenuItems('staples-v2', additions),
  ...addMenuItems('mart-v3', mart),
  ...menuMigration(
    'mart-v4',
    {
      sql: `UPDATE products SET description='Paracetamol'
        WHERE id='crocin' AND description='Paracetamol · Desk only'`,
    },
    {
      sql: `UPDATE products SET name='Powerbank' WHERE id='powerbank' AND name='Power bank'
        AND NOT EXISTS (SELECT 1 FROM products WHERE trim(name)='Powerbank' COLLATE NOCASE)`,
    },
  ),
  ...menuMigration(
    'mart-v5',
    {
      // Only retire the old duplicate when the sealed bottle is orderable.
      sql: `UPDATE products SET available=0, name='Bisleri Water'
        WHERE name='water' AND lower(trim(description))='bisleri'
          AND category='Drinks' AND photo='water'
          AND EXISTS (SELECT 1 FROM products WHERE name='Drinking Water' COLLATE NOCASE
            AND category='Drinks' AND available=1)`,
    },
    {
      // Match known old labels exactly. Preserve custom names and past receipts.
      sql: `WITH labels(oldName,newName) AS (VALUES
          ('Drinking water','Drinking Water'), ('Dental kit','Dental Kit'),
          ('dental kit','Dental Kit'), ('Sanitary pads','Sanitary Pads'),
          ('Hair ties','Hair Ties'), ('Safety pins','Safety Pins'),
          ('Fashion tape','Fashion Tape'), ('Sewing kit','Sewing Kit'),
          ('Charging cable','Charging Cable'), ('Masala chai','Masala Chai'),
          ('Garden tacos','Garden Tacos'), ('Rajasthani thali','Rajasthani Thali'),
          ('Fresh towels','Fresh Towels'), ('towels','Towels'), ('snacks','Snacks'),
          ('tea','Tea'), ('south-ind-breakfast','South Indian Breakfast'),
          ('Dosa breakfast','South Indian Breakfast')
        )
        UPDATE products SET name=labels.newName FROM labels WHERE products.name=labels.oldName`,
    },
  ),
  'CREATE TABLE IF NOT EXISTS martCategories (position INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)',
  ...menuMigration(
    'mart-v6',
    {
      sql: `WITH defaults(position,name) AS (VALUES ${defaultCategories.map(() => '(?,?)').join(',')})
        INSERT OR IGNORE INTO martCategories(position,name)
        SELECT position,name FROM defaults WHERE 1`,
      args: defaultCategories.flatMap((name, index) => [index + 1, name]),
    },
    {
      // Retire the whole section without destroying past receipts or uploaded photos.
      sql: "UPDATE products SET available=0 WHERE lower(trim(category))='food'",
    },
    {
      // Match staff-created bars as well as the original seeded item. Only
      // migrate once so a subsequent manual reassignment always wins.
      sql: `UPDATE products SET category='Chocolates' WHERE category='Snacks'
        AND lower(replace(replace(trim(name),' ',''),'-','')) IN
          ('dairymilk','cadburydairymilk','snickers','kitkat','5star','fivestar',
           'milkybar','ferrerorocher','chocolate','chocolates','chocolatebar')`,
    },
  ),
  ...menuMigration(
    'mart-v7-descriptions',
    {
      sql: `WITH defaults(id,name,previous,caption) AS (
          VALUES ${originalDescriptions.map(() => '(?,?,?,?)').join(',')}
        )
        UPDATE products SET description=defaults.caption FROM defaults
        WHERE products.id=defaults.id AND products.name=defaults.name
          AND products.description=defaults.previous`,
      args: originalDescriptions.flat(),
    },
    {
      // Restored products have generated IDs and used the preset's caption.
      sql: `WITH restored(photo,name,caption) AS (VALUES ('chai','Tea',?),
          ('towels','Towels',?), ('dental','Dental Kit',?))
        UPDATE products SET description=restored.caption FROM restored
        WHERE products.name=restored.name AND products.photo=restored.photo
          AND products.description=''`,
      args: [guestDescriptions.chai, guestDescriptions.towels, guestDescriptions.dental],
    },
  ),
  ...weddingSchema,
  // Retire old guest sign-in methods. Staff sessions have no prefix.
  `DELETE FROM pushSubscriptions WHERE deviceId IN (
    SELECT id FROM martSessions WHERE (tokenHash LIKE 'mart:%' OR tokenHash LIKE 'password:%' OR tokenHash LIKE 'room-mobile:%')
  )`,
  "DELETE FROM sessions WHERE (tokenHash LIKE 'mart:%' OR tokenHash LIKE 'password:%' OR tokenHash LIKE 'room-mobile:%')",
]

const photos = [...menuOrder.keys(), 'chai', 'towels', 'none']
const stages = ['Placed', 'Preparing', 'On the way', 'Delivered']
const digest = (value) => createHash('sha256').update(value).digest()

// Confirm the account and stay the admin reviewed. The random salt changes
// on each password enrollment. Neither salt nor verifier is sent to the desk.
function deleteVersion({ id, name, room, active, listed, mobile, profile, salt }) {
  return digest(JSON.stringify([id, name, room, active, listed, mobile, profile, salt])).toString('base64url')
}

async function checkGuestIdentity(tx, { id, room, name }) {
  if (!room) return
  const key = roomKey(room)
  const { rows } = await tx.execute("SELECT id,room,name FROM guests WHERE active=1 AND room<>''")
  requireValue(
    !rows.some((g) =>
      g.id !== id && roomKey(g.room) === key && normalizeName(g.name) === normalizeName(name),
    ),
    'An active guest with this name already has this room. Edit the existing guest or include a middle name.',
    409,
  )
}

// libSQL may signal contention at transaction creation or at the first statement.
// Only retry an explicit busy error, never an ambiguous network failure.
async function retryBusy(start) {
  for (let i = 0; ; i++) {
    try {
      return await start()
    } catch (e) {
      if (e.code !== 'SQLITE_BUSY' || i >= 6) throw e
      await delay(10 * 2 ** i + Math.random() * 20)
    }
  }
}

// Keep reads on one database snapshot. None of the client-provided role or
// directory fields participate in access decisions.
// Only device-bound sessions can authenticate a guest. An approval belongs
// to one device only.
function selectSession(withBudget = false) {
  // Only the two desks that manage guests refresh on SMS usage changes.
  const usage = withBudget
    ? `CASE WHEN s.guestId IS NULL AND coalesce(t.team,'owner') IN ('owner','hospitality')
         THEN (SELECT used FROM smsBudget WHERE id=1) ELSE 0 END`
    : '0'
  return `SELECT s.tokenHash, s.guestId, m.id AS deviceId,
    CASE WHEN a.approved IS NOT 1 THEN m.id END AS martId, m.named, a.createdAt AS requestedAt,
    g.name, g.room, g.listed, g.active, st.profile, st.mobile,
    CASE WHEN s.guestId IS NULL THEN coalesce(t.team,'owner') END AS team, t.verifier,
    ${usage} AS smsUsed, (SELECT revision FROM serviceFeed WHERE id=1) + ${usage} AS revision
  FROM sessions s LEFT JOIN guests g ON g.id=s.guestId
  LEFT JOIN stays st ON st.guestId=s.guestId
  LEFT JOIN teamSessions t ON t.tokenHash=s.tokenHash
  LEFT JOIN martSessions m ON m.tokenHash=s.tokenHash
  LEFT JOIN deviceAccess a ON a.deviceId=m.id
  WHERE ((s.tokenHash=? AND s.guestId IS NULL) OR (s.tokenHash=? AND m.id IS NOT NULL))
    AND s.expires>? AND (s.guestId IS NULL OR g.active=1)`
}
// Narrow the query to the current unit. Validate with roomKey again before
// returning names so a malformed label cannot match a different room.
function unitSql(column) {
  return ['room', 'suite', 'villa', 'cottage', '#', ' ', '-'].reduce(
    (expr, part) => `replace(${expr},'${part}','')`, `lower(${column})`,
  )
}

const staffWindow = 300_000
const cooldownSeconds = [5, 10, 20, 30]

function staffRetry(previous, legacy, now) {
  // Old staff blocks keep their original expiry. New rows remember the last
  // failure for five minutes, independently of the shorter retry interval.
  const failures = previous?.failures ?? legacy?.failures ?? 0
  const delay = failures < 5 ? 0 : cooldownSeconds[Math.min(failures - 5, 3)] * 1000
  const until = legacy?.failures >= 5 ? legacy.expires
    : previous ? previous.expires - staffWindow + delay : 0
  const seconds = Math.ceil((until - now) / 1000)
  requireValue(seconds <= 0,
    `Too many tries. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`, 429)
  return failures
}

const sessionQuery = selectSession()
const orderFields = 'id,guestId,name,room,destination,note,items,total,status,createdAt'
const orderHistory = `SELECT ${orderFields},scheduledFor,priority,assignee,updatedAt,
  (SELECT reason FROM orderChanges WHERE orderId=orders.id AND action='Cancelled') AS cancelReason FROM orders
  LEFT JOIN deliveryRequests ON deliveryRequests.orderId=orders.id
  LEFT JOIN deliveryAssignees ON deliveryAssignees.orderId=orders.id`

export class RoomService {
  constructor(db, adminSecret, demo, teamSecrets = {}, adminPin, staffCodes = {}, smsOtp = demo?.otp) {
    this.db = db
    this.demo = demo
    this.smsOtp = smsOtp
    this.secret = adminSecret
    this.credentials = []
    const add = (team, key, minimum) => {
      if (typeof key !== 'string' || key.length < minimum || key.length > 256 || key === adminSecret)
        throw new Error('Invalid team credential configuration')
      const verifier = this.sessionHash(key)
      if (this.credentials.some((entry) => entry.verifier === verifier))
        throw new Error('Duplicate team credential configuration')
      this.credentials.push({ team, verifier, digest: digest(key) })
    }
    // PIN sessions use the same revocable verifier as other team credentials.
    // Keep the independent owner secret for session signing and recovery.
    if (adminPin) {
      if (
        typeof adminPin !== 'string' ||
        adminPin.trim().length < 6 ||
        adminPin.length > 256 ||
        adminPin === adminSecret ||
        isRoomNumber(adminPin)
      )
        throw new Error('Invalid admin PIN configuration')
      add('owner', adminPin, 6)
    }
    for (const team of teams) {
      const key = teamSecrets[team]
      if (key) add(team, key, demo ? 1 : 24)
    }
    // Individual credentials reuse teamSessions. Removing one verifier only
    // invalidates the sessions signed in with that specific credential.
    if (!staffCodes || typeof staffCodes !== 'object' || Array.isArray(staffCodes))
      throw new Error('Invalid staff codes configuration')
    for (const [team, codes] of Object.entries(staffCodes)) {
      if (!(teams.includes(team) || limitedTeams.includes(team)) || !Array.isArray(codes))
        throw new Error('Invalid staff codes configuration')
      for (const key of codes) {
        if (typeof key !== 'string' || key !== key.trim() || isRoomNumber(key))
          throw new Error('Invalid staff code')
        add(team, key, 24)
      }
    }
  }

  async ready() {
    this.initialized ??= retryBusy(() =>
      this.db.batch([...schema, ...(this.smsOtp?.schema ?? []), ...(this.demo?.fixtures ?? [])], 'write'),
    ).catch((e) => {
      this.initialized = null
      throw e
    })
    await this.initialized
  }

  sessionHash(token) {
    return createHmac('sha256', this.secret).update(token).digest('hex')
  }

  sessionKeys(token) {
    const hash = this.sessionHash(token)
    // Sessions are valid only for the sign-in method used by this device.
    return [hash, (this.smsOtp ? 'sms:' : 'guest-login:') + hash]
  }

  // This read never depends on a session, even when the browser sends a staff cookie.
  async publicCatalog() {
    await this.ready()
    const [catalog, stored] = await this.db.batch(
      [
        `SELECT p.*,c.position FROM ${catalogTables} WHERE p.available=1 ORDER BY p.rowid`,
        'SELECT settings FROM weddingSettings WHERE id=1',
      ],
      'read',
    )
    const { martOpen, martClose, martPaused } = JSON.parse(stored.rows[0]?.settings ?? '{}')
    return { products: menuProducts(catalog.rows), settings: { martOpen, martClose, martPaused } }
  }

  async anonymous() {
    await this.ready()
    const [stored, events] = await this.db.batch(
      ['SELECT settings FROM weddingSettings WHERE id=1', 'SELECT event FROM eventUpdates'],
      'read',
    )
    const hospitality = JSON.parse(stored.rows[0]?.settings ?? '{}').contacts?.hospitality
    return {
      role: null,
      ...(events.rows.length && { updates: events.rows.map(({ event }) => JSON.parse(event)) }),
      ...(this.demo && { demo: true }),
      ...(hospitality && { settings: { contacts: { hospitality } } }),
    }
  }

  validSession(actor) {
    if (!actor || actor.guestId || (actor.team === 'owner' && actor.verifier === null)) return actor
    return this.credentials.some((c) => c.team === actor.team && c.verifier === actor.verifier)
      ? actor
      : undefined
  }

  async snapshot(token, validator) {
    if (!token) return { body: await this.anonymous() }
    await this.ready()
    const now = Date.now()
    const args = [...this.sessionKeys(token), now]
    // Scope validators to a single login. The first query always checks expiry
    // and revocation. A matching revision makes the larger queries empty.
    const sessionSql = this.smsOtp?.limit ? selectSession(true) : sessionQuery
    const tag = digest(this.smsOtp ? 'sms:' + (this.smsOtp.limit ?? 0) + ':' + token : token).toString('base64url').slice(0, 22)
    const known = /^"([\w-]{22})\.([1-9]\d{0,14})"$/.exec(validator)
    const revision = known?.[1] === tag ? Number(known[2]) : -1
    const query = (sql, ...values) => ({
      sql: `WITH me AS (SELECT * FROM (${sessionSql}) WHERE revision<>?) ${sql}`,
      args: [...args, revision, ...values],
    })
    const [session, catalog, categories, directory, history, pending, roommates, ...wedding] = await this.db.batch(
      [
        { sql: sessionSql, args },
        query(`SELECT p.*,c.position FROM me CROSS JOIN ${catalogTables}
          WHERE me.team IN ('owner','mart','delivery','eventOwner') OR (me.guestId IS NOT NULL AND p.available=1)
          ORDER BY p.rowid`),
        query(`SELECT c.name FROM me CROSS JOIN martCategories c
          WHERE me.team IN ('owner','mart','delivery','eventOwner') ORDER BY c.position`),
        query(`SELECT g.id,g.name,g.room,g.listed,g.active,st.profile,st.mobile,p.salt
        FROM me CROSS JOIN guestDirectory g LEFT JOIN stays st ON st.guestId=g.id
        LEFT JOIN guestLogins p ON me.team='owner' AND p.guestId=g.id
        WHERE me.team IN ('owner','hospitality')
          OR (me.team IN ('transport','delivery','eventOwner') AND g.active=1 AND g.name<>'')
        ORDER BY g.name COLLATE NOCASE`),
        query(`${orderHistory} WHERE guestId = (SELECT guestId FROM me)
        AND ((SELECT martId FROM me) IS NULL OR id IN
          (SELECT orderId FROM martReceipts WHERE martId=(SELECT martId FROM me)))
        UNION ALL ${orderHistory} WHERE EXISTS (SELECT 1 FROM me WHERE team IN ('owner','mart','delivery','eventOwner'))
        ORDER BY createdAt DESC`),
        query(`SELECT s.guestId, a.deviceId, a.createdAt FROM me CROSS JOIN deviceAccess a
          JOIN martSessions m ON m.id=a.deviceId JOIN sessions s ON s.tokenHash=m.tokenHash
          WHERE me.team IN ('owner','hospitality') AND a.approved=0
            AND a.createdAt > ? AND s.expires > ?
          ORDER BY a.createdAt DESC`, now - approvalWindow, now),
        query(`SELECT g.name,g.room FROM me JOIN guests g ON g.id<>me.guestId
          WHERE me.guestId IS NOT NULL AND me.room<>'' AND g.active=1 AND trim(g.name)<>''
            AND ${unitSql('me.room')}=${unitSql('g.room')}
          ORDER BY g.name COLLATE NOCASE`),
        ...weddingStatements(query),
      ],
      'read',
    )
    const actor = this.validSession(session.rows[0])
    if (!actor) return { body: await this.anonymous() }
    const etag = `"${tag}.${actor.revision}"`
    if (actor.revision === revision) return { etag }
    const guide = weddingSnapshot(wedding, actor.team)
    const orders = history.rows.map(({ scheduledFor, priority, assignee, updatedAt, cancelReason, ...o }) => ({
      updatedAt: updatedAt ?? undefined,
      assignee: assignee || undefined,
      cancelReason: cancelReason || undefined,
      ...o,
      items: JSON.parse(o.items),
      scheduledFor: scheduledFor ?? undefined,
      priority: !!priority,
    }))
    const unit = actor.guestId && roomKey(actor.room)
    const sharedWith = unit
      ? roommates.rows.filter(g => roomKey(g.room) === unit).map(g => g.name)
      : []
    if (actor.martId) {
      const { wing, checkout, roomPlaceId } = JSON.parse(actor.profile ?? '{}')
      const name = actor.named ? actor.name : ''
      const hideIdentity = (item) => ({ ...item, guestId: actor.martId, name, assignee: undefined })
      return {
        etag,
        body: {
          role: 'guest',
          deviceId: actor.deviceId,
          roomOnly: true,
          demo: !!this.demo,
          accessRequestedAt: actor.requestedAt ?? undefined,
          guest: {
            id: actor.martId, room: actor.room, name: unit ? actor.name : name, active: true, listed: false,
            stay: { wing, checkout, roomPlaceId },
          },
          products: menuProducts(catalog.rows),
          orders: orders.map(hideIdentity),
          directory: [],
          sharedWith,
          ...guide,
          requests: guide.requests.map(hideIdentity),
        },
      }
    }
    const common = {
      demo: !!this.demo,
      ...guide,
      products: menuProducts(catalog.rows, !actor.guestId),
      orders,
    }
    const requestsByGuest = Map.groupBy(pending.rows, (r) => r.guestId)
    const body = !actor.guestId
      ? {
          ...common,
          role: 'admin',
          team: actor.team,
          categories: categories.rows.map((c) => c.name),
          ...(this.smsOtp && ['owner', 'hospitality'].includes(actor.team) && {
            smsUsage: { used: actor.smsUsed, limit: this.smsOtp.limit ?? 0 },
          }),
          ...(canTestPush(actor) && { canTestPush: true }),
          guests: directory.rows.map((g) => {
            const data = guestData(g, actor.team)
            if (actor.team === 'owner') data.deleteVersion = deleteVersion(g)
            const devices = requestsByGuest.get(g.id)
            if (devices)
              data.accessRequests = devices.map(({ deviceId, createdAt }) => ({ id: deviceId, createdAt }))
            return data
          }),
        }
      : {
          ...common,
          role: 'guest',
          deviceId: actor.deviceId,
          guest: guestData({ ...actor, id: actor.guestId }),
          directory: [],
          sharedWith,
        }
    // Approval windows expire without a write. Poll the desk until its
    // pending list clears, even if the database revision has not changed.
    return pending.rows.length ? { body } : { etag, body }
  }

  async transaction(work) {
    await this.ready()
    return retryBusy(async () => {
      const tx = await this.db.transaction('write')
      try {
        const result = await work(tx)
        await tx.commit()
        return result
      } catch (error) {
        // Release a remote write lock even when validation fails mid-order.
        if (!tx.closed) await tx.rollback()
        throw error
      } finally {
        tx.close()
      }
    })
  }

  async startSession(tx, token, previous, guestId, credential, room) {
    const seconds = guestId ? (this.smsOtp ? 72 : 30 * 24) * 3600 : 8 * 3600
    const hash = this.sessionKeys(token)[room ? 1 : 0]
    const now = Date.now()
    await tx.batch([
      {
        sql: 'DELETE FROM pushSubscriptions WHERE deviceId IN (SELECT id FROM martSessions WHERE tokenHash IN (?,?))',
        args: this.sessionKeys(previous),
      },
      {
        sql: 'DELETE FROM sessions WHERE tokenHash IN (?,?) OR expires<=?',
        args: [...this.sessionKeys(previous), now],
      },
      {
        sql: 'INSERT INTO sessions(tokenHash, guestId, expires) VALUES(?,?,?)',
        args: [hash, guestId, now + seconds * 1000],
      },
    ])
    if (room) {
      await tx.execute({
        sql: 'INSERT INTO martSessions(tokenHash,id,named) VALUES(?,?,?)',
        args: [hash, randomUUID(), Number(!!room.named)],
      })
    } else if (credential) {
      await tx.execute({
        sql: 'INSERT INTO teamSessions(tokenHash,team,verifier) VALUES(?,?,?)',
        args: [hash, credential.team, credential.verifier],
      })
    }
    return { seconds }
  }

  async login(data, ipHash, token, previous) {
    if (data.room !== undefined || data.mobile !== undefined || data.password !== undefined)
      return guestLogin(this, data, ipHash, token, previous)
    const { code, staff: staffOnly, roomLogin, unified, name } = data
    requireValue(typeof code === 'string' && code.length > 0 && code.length <= 256)
    // Pick a retry budget by format before checking credentials. A mistyped
    // staff code must count towards the same limit as the legacy staff form.
    const single = unified === true
    const staffLogin = single ? !isRoomNumber(code.trim()) : staffOnly === true
    const mixed = roomLogin !== undefined || name !== undefined ||
      (single ? staffOnly !== undefined : unified !== undefined)
    const attemptKey = staffLogin ? 'staff-retry:' + ipHash : ipHash
    const oldKey = 'staff:' + ipHash
    const login = await this.transaction(async (tx) => {
      const now = Date.now()
      const [, attempts] = await tx.batch([
        { sql: 'DELETE FROM attempts WHERE expires <= ?', args: [now] },
        { sql: 'SELECT * FROM attempts WHERE ipHash IN (?,?)', args: [attemptKey, staffLogin ? oldKey : attemptKey] },
      ])
      const prior = attempts.rows.find(r => r.ipHash === attemptKey)
      const legacy = attempts.rows.find(r => r.ipHash === oldKey)
      const failures = staffLogin ? staffRetry(prior, legacy, now) : prior?.failures ?? 0
      requireValue(
        staffLogin || failures < 15,
        'Too many tries. Wait five minutes before signing in again.',
        429,
      )
      if (staffLogin && !mixed) {
        const submitted = digest(code)
        const fullCode = timingSafeEqual(submitted, digest(this.secret))
        const credential = this.credentials.find((entry) => timingSafeEqual(submitted, entry.digest))
        if (fullCode || credential) return this.startSession(tx, token, previous, null, credential)
      }
      await tx.execute({
        sql: `INSERT INTO attempts(ipHash, failures, expires) VALUES (?, ?, ?)
          ON CONFLICT(ipHash) DO UPDATE SET failures=excluded.failures,expires=excluded.expires`,
        args: [attemptKey, failures + 1, staffLogin ? now + staffWindow : prior?.expires ?? now + 300_000],
      })
      return 0 // Commit the failed attempt before returning a 401.
    })
    requireValue(
      login,
      single
        ? 'Check your sign-in details or contact hospitality.'
        : staffLogin
          ? 'That access code is invalid or expired.'
          : 'Check your mobile number and password.',
      401,
    )
    return login
  }

  async manageAlerts(token, data, expectedActor, enqueue) {
    requireValue(token, 'Please sign in again.', 401)
    // Keep the queue idempotency key and target time stable on a storage retry.
    const check = (data?.action === 'testSound' || data?.action === 'testOrder') && {
      id: (data.action === 'testOrder' ? 'order-test-' : 'developer-sound-') + randomUUID(),
      scheduledFor: Date.now() + 15_000, enqueue,
    }
    const result = await this.transaction(async (tx) => {
      const me = this.validSession(await row(tx, sessionQuery, ...this.sessionKeys(token), Date.now()))
      requireValue(me, 'Please sign in again.', 401)
      requireValue((me.martId || me.guestId || 'admin') === expectedActor,
        'The signed-in account changed. Refresh to continue.', 409)
      if (data?.action === 'checkQueue') {
        requireValue(me.team === 'owner', 'Owner access required.', 403)
        return
      }
      return phoneAlerts(tx, me, data, check)
    })
    // Let the owner verify a deployment without ever creating a guest message.
    if (data?.action === 'checkQueue') {
      const id = 'check-' + randomUUID()
      await enqueue(id, Date.now() + 5000)
      return { id }
    }
    return result
  }

  async write(token, data, expectedActor, enqueue, productPhotos) {
    requireValue(token, 'Please sign in again.', 401)
    const dispatch = { id: randomUUID(), enqueue }
    // A concurrent database write can retry this transaction. Upload at most
    // once, and keep the existing photo until the catalogue change commits.
    let uploaded, retired
    const result = await this.transaction(async (tx) => {
      // Every change to the feed and its revision commits or rolls back together.
      const [session] = await tx.batch([
        { sql: sessionQuery, args: [...this.sessionKeys(token), Date.now()] },
        ...(data.action === 'logout'
          ? []
          : ['UPDATE serviceFeed SET revision=revision+1 WHERE id=1']),
      ])
      const me = this.validSession(session.rows[0])
      requireValue(me, 'Please sign in again.', 401)
      requireValue(
        (me.martId || me.guestId || 'admin') === expectedActor,
        'The signed-in account changed. Refresh to continue.',
        409,
      )
      if (data.action === 'logout') {
        if (me.deviceId)
          await tx.execute({ sql: 'DELETE FROM pushSubscriptions WHERE deviceId=?', args: [me.deviceId] })
        await tx.execute({ sql: 'DELETE FROM sessions WHERE tokenHash=?', args: [me.tokenHash] })
        return
      }
      if (data.action === 'status') {
        if (!me.guestId) assertAccess(me, 'mart', ...limitedTeams)
        return changeStatus(tx, me, data)
      }
      if (me.guestId && data.action === 'order') return placeOrder(tx, me, data)
      if (me.guestId && data.action === 'request') return writeWedding(tx, me, data)
      if (data.action === 'requestAccess') {
        requireValue(me.martId, 'Guest sign-in required.', 403)
        requireValue(me.name, 'Ask hospitality to add your name before requesting private details.', 403)
        return requestAccess(tx, me)
      }
      requireValue(!me.martId, 'Ask hospitality to confirm this device.', 403)
      if (data.action === 'approveDevice') {
        assertAccess(me, 'hospitality')
        const now = Date.now()
        const result = await tx.execute({
          sql: `UPDATE deviceAccess SET approved=1 WHERE deviceId=? AND approved=0
            AND createdAt>? AND deviceId IN (
              SELECT m.id FROM martSessions m JOIN sessions s ON s.tokenHash=m.tokenHash
              JOIN guests g ON g.id=s.guestId WHERE g.active=1 AND s.expires>?
            )`,
          args: [text(data.id, 64), now - approvalWindow, now],
        })
        requireValue(result.rowsAffected, 'Device request expired. Check the guest’s phone.', 409)
        return
      }
      if (me.guestId && data.action === 'listing') return saveListing(tx, me, data)
      if (data.action === 'setAvailability') {
        assertAccess(me, 'mart', 'eventOwner')
        const changed = await tx.execute({
          sql: 'UPDATE products SET available=? WHERE id=? AND available=?',
          args: [flag(data.available), text(data.id, 64), flag(data.previous)],
        })
        requireValue(changed.rowsAffected, 'Product availability changed. Refresh and try again.', 409)
        return
      }
      if (['addCategory', 'updateCategory', 'removeCategory'].includes(data.action)) {
        assertAccess(me, 'mart', 'eventOwner')
        return editCategory(tx, data)
      }
      if (data.action === 'saveProduct' || data.action === 'deleteProduct') {
        assertAccess(me, 'mart')
        retired = await editProduct(tx, data, async () => {
          if (uploaded) return uploaded
          const bytes = decodePhoto(data.image)
          const id = 'upload-' + randomUUID()
          try {
            await productPhotos.write(id, bytes)
          } catch {
            throw new ServiceError(503, 'Couldn’t upload the photo. Please try again.')
          }
          uploaded = id
          return id
        })
        return
      }
      if (data.action === 'setGuestRoom') {
        assertAccess(me, 'hospitality', 'eventOwner')
        requireValue(Object.keys(data).every(key => ['action','id','room','previous'].includes(key)),
          'Only the room can be changed here.', 403)
        const guest = await row(tx, "SELECT id,name,room FROM guests WHERE active=1 AND name<>'' AND id=?",
          text(data.id, 64))
        requireValue(guest && guest.room === data.previous, 'Guest assignment changed. Refresh and try again.', 409)
        // Reuse the open-order check and session reset, without accepting any
        // guest identity or profile fields from this limited editor.
        await saveGuest(tx, { action: 'saveGuest', id: guest.id, name: guest.name, room: data.room }, me.team)
        return
      }
      if (data.action === 'importRooms') {
        assertAccess(me, 'hospitality', 'eventOwner')
        return importRooms(tx, data.rows)
      }
      if (data.action === 'importGuests') {
        assertAccess(me, 'hospitality')
        return importGuests(tx, data.rows, me.team, saveGuest)
      }
      if (['deleteGuest', 'deleteGuests', 'resetGuestPasswords'].includes(data.action)) {
        assertAccess(me)
        requireValue(!this.smsOtp || data.action !== 'resetGuestPasswords',
          'Passwords are unavailable during code sign-in.', 409)
        return changeGuestAccounts(tx, data)
      }
      if (['saveGuest', 'restore', 'revoke', 'signOutGuest', 'resetGuestPassword'].includes(data.action)) {
        assertAccess(me, 'hospitality')
        if (this.smsOtp?.limit && data.action === 'signOutGuest') {
          await tx.execute({ sql: 'DELETE FROM smsChallenges WHERE guestId=?', args: [text(data.id, 64)] })
        }
        await saveGuest(tx, data, me.team)
        return
      }
      return writeWedding(tx, me, data, dispatch)
    }).catch(async (error) => {
      // If the database response was lost, the new photo may already be live.
      if (uploaded) {
        try {
          const [check] = await this.db.batch(
            [{ sql: 'SELECT 1 FROM products WHERE photo=?', args: [uploaded] }], 'read',
          )
          if (!check.rows.length) await productPhotos.remove(uploaded)
        } catch {
          console.warn('Could not verify an unfinished product upload')
        }
      }
      throw error
    })
    // Only the successful insert returns notifyOrders. Neither a retried
    // Blob write nor a guest replaying a receipt can ring the desk twice.
    if (result?.notifyOrders) {
      try {
        await enqueue('order-' + result.orderId, Date.now())
      } catch {
        console.warn('MJ Mart order saved but phone alert unavailable')
      }
      return { orderId: result.orderId }
    }
    if (validPhotoId(retired)) {
      try {
        await productPhotos.remove(retired)
      } catch {
        console.warn('Could not remove a retired product photo')
      }
    }
    return result
  }
}

// Guest sign-in grants service access only. For personal records the desk
// checks the specific phone in person. Never approve every device in a room.
async function requestAccess(tx, me) {
  const now = Date.now()
  if (me.requestedAt && me.requestedAt > now - approvalWindow) return
  // The same guest's pending requests must have distinct displayed times.
  const duplicate = await row(tx, `SELECT 1 FROM deviceAccess a
    JOIN martSessions m ON m.id=a.deviceId JOIN sessions s ON s.tokenHash=m.tokenHash
    WHERE s.guestId=? AND a.approved=0 AND a.createdAt>=?`, me.guestId, Math.floor(now / 1000) * 1000)
  requireValue(!duplicate, 'Please try again in a moment.', 409)
  await tx.execute({
    sql: `INSERT INTO deviceAccess(deviceId,createdAt) VALUES(?,?)
      ON CONFLICT(deviceId) DO UPDATE SET createdAt=excluded.createdAt`,
    args: [me.martId, now],
  })
}

async function editCategory(tx, data) {
  const name = text(data.name, 32).normalize('NFC')
  const { rows } = await tx.execute('SELECT name,position FROM martCategories ORDER BY position')
  const categories = rows.map((c) => c.name)
  function checkName(candidate, original) {
    const key = normalizeName(candidate)
    requireValue(!reservedCategories.includes(key), 'Choose another category name.')
    requireValue(
      !categories.some((c) => c !== original && normalizeName(c) === key),
      'This category already exists.', 409,
    )
    return key
  }
  if (data.action === 'addCategory') {
    const key = checkName(name)
    // Restore the default position only if staff haven't put something else there.
    const index = defaultCategories.findIndex((c) => normalizeName(c) === key)
    const next = Math.max(rows.at(-1)?.position ?? 0, defaultCategories.length) + 1
    const occupied = rows.some((row) => row.position === index + 1)
    await tx.execute({
      sql: 'INSERT INTO martCategories(position,name) VALUES (?,?)',
      args: [index < 0 || occupied ? next : index + 1, defaultCategories[index] ?? name],
    })
    return
  }
  requireValue(categories.includes(name), 'This category has already been removed.', 409)
  if (data.action === 'updateCategory') {
    requireValue(
      Array.isArray(data.previous) && data.previous.length === categories.length &&
        categories.every((category, index) => category === data.previous[index]),
      'Categories changed. Reopen the category to edit it.', 409,
    )
    const nextName = text(data.nextName, 32).normalize('NFC')
    checkName(nextName, name)
    requireValue(
      Number.isInteger(data.position) && data.position >= 1 && data.position <= rows.length,
      'Choose a valid display position.',
    )
    const from = categories.indexOf(name)
    const to = data.position - 1
    const edits = []
    if (from !== to) {
      // Free one slot inside the transaction, then shift just the rows between
      // the old and new positions. Preserve any gaps left by removed categories.
      edits.push({ sql: 'UPDATE martCategories SET position=0 WHERE name=?', args: [name] })
      const step = Math.sign(to - from)
      for (let i = from; i !== to; i += step) {
        edits.push({
          sql: 'UPDATE martCategories SET position=? WHERE name=?',
          args: [rows[i].position, categories[i + step]],
        })
      }
    }
    edits.push({
      sql: 'UPDATE martCategories SET position=?,name=? WHERE name=?',
      args: [rows[to].position, nextName, name],
    })
    if (nextName !== name)
      edits.push({ sql: 'UPDATE products SET category=? WHERE category=?', args: [nextName, name] })
    await tx.batch(edits)
    return
  }
  requireValue(categories.length > 1, 'Keep at least one category.', 409)
  const occupied = await row(tx, 'SELECT 1 FROM products WHERE category=? LIMIT 1', name)
  if (occupied) {
    requireValue(
      data.moveTo !== name && categories.includes(data.moveTo),
      'Choose another category for these products.', 409,
    )
    await tx.execute({
      sql: 'UPDATE products SET category=? WHERE category=?',
      args: [data.moveTo, name],
    })
  }
  await tx.execute({ sql: 'DELETE FROM martCategories WHERE name=?', args: [name] })
}

async function editProduct(tx, data, upload) {
  const deleting = data.action === 'deleteProduct'
  const p = data.product
  const id = deleting ? text(data.id, 64) : p?.id
  let current
  if (id !== undefined) {
    const stored = await row(tx, `SELECT p.* FROM ${catalogTables} WHERE p.id=?`, text(id, 64))
    requireValue(stored, 'Product not found.', 404)
    current = menuProducts([stored], true)[0]
    if (deleting || data.previous !== undefined) {
      requireValue(
        Object.keys(current).every((key) => current[key] === data.previous?.[key]),
        'This product changed. Reopen it before continuing.', 409,
      )
    }
  }
  if (deleting) {
    // Each order keeps its own snapshot of the items as placed.
    await tx.execute({ sql: 'DELETE FROM products WHERE id=?', args: [current.id] })
    return current.photo
  }
  requireValue(p && typeof p.category === 'string' && p.price === 0)
  requireValue(
    await row(tx, 'SELECT 1 FROM martCategories WHERE name=?', p.category),
    'Choose a current MJ Mart category.',
  )
  // An upload belongs to just one item, so retiring it cannot break another.
  requireValue(photos.includes(p.photo) || (current && current.photo === p.photo))
  const name = text(p.name, 70)
  const description = text(p.description, 140, false)
  const available = flag(p.available)
  requireValue(!available || orderable(name), 'This item is not available for MJ Mart orders.')
  const photo = data.image === undefined ? p.photo : await upload()
  const values = [name, description, p.category, photo, 0, available]
  if (!current) {
    await tx.execute({
      sql: 'INSERT INTO products(name,description,category,photo,price,available,id) VALUES (?,?,?,?,?,?,?)',
      args: [...values, randomUUID()],
    })
  } else {
    await tx.execute({
      sql: 'UPDATE products SET name=?,description=?,category=?,photo=?,price=?,available=? WHERE id=?',
      args: [...values, current.id],
    })
    if (current.photo !== photo) return current.photo
  }
}

// Always act on explicit, reviewed IDs, never a filter or the whole directory.
// Recheck the entire selection in the same transaction on every write retry.
async function changeGuestAccounts(tx, data) {
  const single = data.action === 'deleteGuest'
  const reset = data.action === 'resetGuestPasswords'
  const guests = single ? [data] : data.guests
  requireValue(Array.isArray(guests) && guests.length >= 1 && guests.length <= 500,
    'Select between 1 and 500 guests.')
  if (!single) requireValue(Object.keys(data).every(key => ['action', 'guests'].includes(key)))
  const versions = new Map()
  for (const item of guests) {
    const id = text(item?.id, 64)
    if (!single) requireValue(id === item.id && !versions.has(id) &&
      typeof item.version === 'string' && item.version.trim() && item.version.length <= 64 &&
      Object.keys(item).every(key => ['id', 'version'].includes(key)), 'Check the selected guests.')
    versions.set(id, item.version)
  }
  const ids = [...versions.keys()]
  const selected = `IN (${ids.map(() => '?').join(',')})`
  const { rows } = await tx.execute({
    sql: `SELECT g.id,g.name,g.room,g.active,g.listed,s.mobile,s.profile,p.salt
      FROM guestDirectory g LEFT JOIN stays s ON s.guestId=g.id
      LEFT JOIN guestLogins p ON p.guestId=g.id WHERE g.id ${selected}`,
    args: ids,
  })
  if (single) requireValue(rows.length, 'Guest not found.', 404)
  requireValue(rows.length === ids.length && rows.every(g => versions.get(g.id) === deleteVersion(g)),
    single ? 'Guest details changed. Reopen the guest before deleting.'
      : 'Guest details changed. Refresh and review your selection again.', 409)

  const changes = [
    `DELETE FROM pushDeliveries WHERE state='pending' AND subscriptionId IN
      (SELECT id FROM pushSubscriptions WHERE guestId ${selected})`,
    `DELETE FROM pushSubscriptions WHERE guestId ${selected}`,
    `DELETE FROM sessions WHERE guestId ${selected}`,
    `DELETE FROM guestLogins WHERE guestId ${selected}`,
  ]
  if (reset) {
    requireValue(rows.every(g => g.active && g.mobile),
      'Only active guests with a mobile number can reset their password.', 409)
  } else {
    const pending = await row(tx, `SELECT 1 FROM guests g WHERE g.id ${selected} AND (
      EXISTS (SELECT 1 FROM orders WHERE guestId=g.id AND status NOT IN ('Delivered','Cancelled')) OR
      EXISTS (SELECT 1 FROM stayRequests WHERE guestId=g.id AND status NOT IN ('Completed','Cancelled'))
    ) LIMIT 1`, ...ids)
    requireValue(!pending, 'Complete or cancel open orders and requests before deleting guests.', 409)
    // The local code-sign-in tables can remain after switching back to passwords.
    const codes = await row(tx, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='smsChallenges'")
    if (codes) changes.push(
      `DELETE FROM smsChallenges WHERE guestId ${selected}`,
      `DELETE FROM smsRegistrations WHERE guestId ${selected}`,
    )
    // Retain only the stripped guest references required by closed tickets.
    changes.push(
      `DELETE FROM stays WHERE guestId ${selected}`,
      `INSERT INTO deletedGuests(guestId) SELECT g.id FROM guests g WHERE g.id ${selected} AND (
        EXISTS (SELECT 1 FROM orders WHERE guestId=g.id) OR
        EXISTS (SELECT 1 FROM stayRequests WHERE guestId=g.id)
      )`,
      `DELETE FROM guests WHERE id ${selected} AND id NOT IN (SELECT guestId FROM deletedGuests)`,
      `UPDATE guests SET name='Deleted guest',room='',codeHash=NULL,active=0,listed=0 WHERE id ${selected}`,
    )
  }
  await tx.batch(changes.map(sql => ({ sql, args: ids })))
}

async function saveGuest(tx, data, team) {
  if (data.action === 'saveGuest') {
    requireValue(data.password === undefined, 'Guests choose their own password at sign-in.')
    const name = text(data.name, 70)
    const room = text(data.room, 32, false)
    requireValue(
      !room || isRoomNumber(room),
      'Enter a room number such as 204 or Suite 42, or leave it blank until check-in.',
    )
    // An arriving guest may have signed in while the Add guest form was open.
    // Only adopt a blank, active record. Named or revoked records still have
    // to be handled explicitly by ID.
    let id = data.id === undefined ? undefined : text(data.id, 64)
    if (!id && data.stay?.mobile) {
      const pending = await row(tx, `SELECT g.id FROM guests g JOIN stays s ON s.guestId=g.id
        WHERE s.mobile=? AND g.active=1 AND g.name='' AND g.room=''`, mobileNumber(data.stay.mobile))
      id = pending?.id
    }
    if (!id) {
      id = randomUUID()
      await checkGuestIdentity(tx, { id, room, name })
      await tx.execute({
        sql: 'INSERT INTO guests(id,name,room) VALUES (?,?,?)',
        args: [id, name, room],
      })
      if (data.stay !== undefined) await patchStay(tx, id, data.stay, team)
      return id
    }
    const guest = await row(tx, 'SELECT room,name,active FROM guestDirectory WHERE id=?', id)
    requireValue(guest, 'Guest not found.', 404)
    if (guest.active) await checkGuestIdentity(tx, { id, room, name })
    if (room !== guest.room) {
      const pending = await row(
        tx,
        "SELECT 1 FROM orders WHERE guestId=? AND status NOT IN ('Delivered','Cancelled') LIMIT 1",
        id,
      )
      requireValue(!pending, 'Complete or cancel open orders before changing rooms.', 409)
    }
    await tx.execute({
      sql: 'UPDATE guests SET name=?,room=?,listed=CASE WHEN room=? AND name=? THEN listed ELSE 0 END WHERE id=?',
      args: [name, room, room, name, id],
    })
    // Completing a phone-only account and assigning its first room keep
    // the guest signed in. A phone change still ends sessions in patchStay.
    if ((guest.name && name !== guest.name) || (guest.room && room !== guest.room)) {
      await resetSharing(tx, id)
      await tx.execute({ sql: 'DELETE FROM pushSubscriptions WHERE guestId=?', args: [id] })
      await tx.execute({ sql: 'DELETE FROM sessions WHERE guestId=?', args: [id] })
    }
    if (data.stay !== undefined) await patchStay(tx, id, data.stay, team)
    return id
  }
  const id = text(data.id, 64)
  const guest = await row(tx, 'SELECT id,room,name FROM guestDirectory WHERE id=?', id)
  requireValue(guest, 'Guest not found.', 404)
  if (data.action === 'restore') await checkGuestIdentity(tx, guest)
  await tx.execute({ sql: 'DELETE FROM pushSubscriptions WHERE guestId=?', args: [id] })
  if (data.action === 'resetGuestPassword') {
    await tx.execute({ sql: 'DELETE FROM guestLogins WHERE guestId=?', args: [id] })
  }
  if (data.action === 'signOutGuest' || data.action === 'resetGuestPassword') {
    await tx.execute({ sql: 'DELETE FROM sessions WHERE guestId=?', args: [id] })
    return
  }
  const [updated] = await tx.batch([
    {
      sql: 'UPDATE guests SET active=?, codeHash=NULL, listed=0 WHERE id=?',
      args: [Number(data.action === 'restore'), id],
    },
    { sql: 'DELETE FROM sessions WHERE guestId=?', args: [id] },
  ])
  requireValue(updated.rowsAffected, 'Guest not found.', 404)
  await resetSharing(tx, id)
}

async function placeOrder(tx, me, data) {
  const { key, items, scheduledFor, priority = false, destination = 'room' } = data
  requireValue(typeof priority === 'boolean')
  requireValue(scheduledFor === undefined || Number.isSafeInteger(scheduledFor))
  requireValue(typeof key === 'string' && /^[\w-]{8,80}$/.test(key))
  // Allow the old payload size for retries of orders already in the ledger.
  requireValue(Array.isArray(items) && items.length > 0 && items.length <= 25)
  requireValue(
    me.name?.trim() && isRoomNumber(me.room),
    'Ask hospitality to confirm your name and room number before ordering.',
    409,
  )
  // Older clients may send a venue. Reject it rather than silently rerouting the order.
  requireValue(destination === 'room', 'Orders can only be delivered to your assigned room.')
  const room = text(data.room, 32)
  const note = text(data.note, 180, false)
  const cart = items.map((item) => {
    requireValue(item && Number.isSafeInteger(item.quantity) && item.quantity > 0)
    requireValue(Number.isInteger(item.price))
    return {
      id: text(item.id, 64),
      name: text(item.name, 70),
      quantity: item.quantity,
      price: item.price,
    }
  })
  const ids = cart.map((line) => line.id)
  requireValue(new Set(ids).size === ids.length)
  // Preserve retry keys for ordinary orders placed before scheduling was available.
  const requestHash = digest(
    JSON.stringify({
      room,
      destination,
      note,
      cart,
      scheduledFor,
      priority: priority || undefined,
    }),
  ).toString('hex')
  const [history, catalog] = await tx.batch([
    {
      sql: `SELECT id,requestHash,martId FROM orders
        LEFT JOIN martReceipts ON martReceipts.orderId=orders.id WHERE guestId=? AND retryKey=?`,
      args: [me.guestId, key],
    },
    {
      sql: `SELECT p.id,p.name FROM ${catalogTables}
        WHERE p.available=1 AND p.id IN (${ids.map(() => '?').join(',')})`,
      args: ids,
    },
  ])
  const previous = history.rows[0]
  if (previous) {
    requireValue(
      (!me.martId || previous.martId === me.martId) && previous.requestHash === requestHash,
      'This order reference was already used. Review your orders.',
      409,
    )
    return { orderId: previous.id }
  }
  const limit = orderLimit(cart)
  requireValue(!limit, limit)
  const now = Date.now()
  // A retry of a committed request must still succeed after the selected time passes.
  if (scheduledFor !== undefined)
    requireValue(
      scheduledFor > now && scheduledFor <= now + 86_400_000,
      'Choose a delivery time within the next 24 hours.',
    )
  await canDeliver(tx, scheduledFor ?? now)
  requireValue(room === me.room, 'Your assigned room changed. Please review your delivery.', 409)
  const lines = cart.map(({ id, name, price, quantity }) => {
    const p = catalog.rows.find((product) => product.id === id)
    requireValue(
      p && p.name === name && orderable(p.name) && price === 0,
      'An item changed. Review your cart and try again.',
      409,
    )
    return { ...p, price: 0, quantity }
  })
  const assigned = /^(room|suite|cottage|villa)\b/i.test(me.room) ? me.room : 'Room ' + me.room
  const orderId = randomUUID()
  await tx.execute({
    sql: `INSERT INTO orders (${orderFields},retryKey,requestHash) VALUES (?,?,?,?,?,?,?,?,'Placed',?,?,?)`,
    args: [
      orderId,
      me.guestId,
      me.name,
      me.room,
      assigned,
      note,
      JSON.stringify(lines),
      0,
      now,
      key,
      requestHash,
    ],
  })
  if (me.martId) {
    await tx.execute({
      sql: 'INSERT INTO martReceipts(orderId,martId) VALUES(?,?)',
      args: [orderId, me.martId],
    })
  }
  if (scheduledFor !== undefined || priority) {
    await tx.execute({
      sql: 'INSERT INTO deliveryRequests(orderId,scheduledFor,priority) VALUES (?,?,?)',
      args: [orderId, scheduledFor ?? null, Number(priority)],
    })
  }
  if (await targetOrderPhones(tx, orderId, now)) return { orderId, notifyOrders: true }
  return { orderId }
}

async function changeStatus(tx, me, data) {
  const { id, status } = data
  const twoSteps = limitedTeams.includes(me.team)
  if (twoSteps) {
    requireValue(['Preparing', 'Delivered'].includes(status) && !data.correction && !data.confirmEarly,
      'Only packing and delivery are available here.', 403)
  }
  const order = await row(
    tx,
    `SELECT o.guestId,o.status,o.room,martId,scheduledFor,assignee,updatedAt FROM orders o
      LEFT JOIN martReceipts r ON r.orderId=o.id
      LEFT JOIN deliveryRequests d ON d.orderId=o.id
      LEFT JOIN deliveryAssignees a ON a.orderId=o.id WHERE o.id=?`,
    text(id, 64),
  )
  requireValue(
    order && (!me.guestId || order.guestId === me.guestId) && (!me.martId || order.martId === me.martId),
    'Order not found.',
    404,
  )
  if (me.guestId)
    requireValue(
      status === 'Cancelled' && order.status === 'Placed',
      'Only new orders can be cancelled.',
      409,
    )
  const now = Date.now()
  if (data.correction === true) {
    requireValue(
      !me.guestId && order.status === 'Delivered' && status === 'On the way' &&
        order.updatedAt >= now - 15 * 60_000,
      'Only a delivery marked in the last 15 minutes can be reopened.',
      409,
    )
    const guest = await row(tx, 'SELECT active,room FROM guests WHERE id=?', order.guestId)
    requireValue(
      guest?.active && guest.room === order.room,
      'The guest assignment has changed. Check with hospitality.',
      409,
    )
  } else {
    // Full desks retain their dispatch stage. A delivery or event admin
    // may also finish an order already dispatched by a full desk.
    const next = twoSteps && order.status === 'Preparing'
      ? 'Delivered' : stages[stages.indexOf(order.status) + 1]
    requireValue(
      stages.includes(order.status) && order.status !== 'Delivered' &&
        (status === 'Cancelled' || status === next),
      'That order is at a different stage. Refresh and try again.',
      409,
    )
    if (status !== 'Cancelled' && order.scheduledFor > now) {
      requireValue(data.confirmEarly === true, 'Confirm the early delivery time first.', 409)
      requireValue(
        status === 'Preparing' || order.assignee,
        'Assign a team member before dispatching an early delivery.',
        409,
      )
    }
  }
  if (status === 'Cancelled' || data.correction === true) {
    const reason = me.guestId
      ? 'Cancelled by guest'
      : text(data.correction === true ? data.correctionReason : data.cancelReason, 180)
    await tx.execute({
      sql: 'INSERT INTO orderChanges(orderId,action,reason,createdAt) VALUES(?,?,?,?)',
      args: [id, status, reason, now],
    })
  }
  await tx.batch([
    { sql: 'UPDATE orders SET status=? WHERE id=?', args: [status, id] },
    {
      sql: `INSERT INTO deliveryAssignees(orderId,updatedAt) VALUES (?,?)
        ON CONFLICT(orderId) DO UPDATE SET updatedAt=excluded.updatedAt`,
      args: [id, now],
    },
  ])
}
