import { randomUUID } from 'node:crypto'
import { planGuestImport, planRoomImport } from '../src/service/guestImport.mjs'
import { requireValue } from './validation.mjs'

// Room-only import. Read and validate the entire sheet inside the write
// transaction. No contacts, profiles, or new guest identities are accepted.
export async function importRooms(tx, rows) {
  requireValue(Array.isArray(rows) && rows.length >= 1 && rows.length <= 500,
    'Choose a sheet with 1 to 500 guests.')
  const input = rows.map((item, index) => {
    requireValue(item && typeof item === 'object' && !Array.isArray(item) &&
      Object.keys(item).every(key => ['id', 'name', 'room', 'previous'].includes(key)),
      'Only room assignments can be imported here.')
    return { ...item, row: index + 1 }
  })
  const current = await tx.execute(`SELECT g.id,g.name,g.room,g.active,
    EXISTS (SELECT 1 FROM orders WHERE guestId=g.id AND status NOT IN ('Delivered','Cancelled')) AS pending
    FROM guests g WHERE g.active=1 AND g.name<>''`)
  const pending = new Set(current.rows.filter(g => g.pending).map(g => g.id))
  const plan = planRoomImport(input, current.rows)
  requireValue(!plan.errors.length, plan.errors[0])
  const updates = plan.rows.map(({ id, status, room }, index) => {
    requireValue(status === 'assign' && id === input[index].id &&
      input[index].previous === '' && !pending.has(id),
      'Check guest names, existing assignments and open orders. Preview the sheet again.', 409)
    return {
      sql: "UPDATE guests SET room=?,listed=0 WHERE id=? AND active=1 AND room=''",
      args: [room, id],
    }
  })
  await tx.batch(updates)
}

// Work from one fresh snapshot. Concurrent desk changes cause the entire
// validation to run again when the private database retries a write.
export async function importGuests(tx, rows, team, saveGuest) {
  const current = await tx.execute(`SELECT g.id,g.name,g.room,g.active,s.mobile FROM guestDirectory g
    LEFT JOIN stays s ON s.guestId=g.id`)
  const guests = current.rows.map(g => ({ ...g, stay: { mobile: g.mobile } }))
  const plan = planGuestImport(rows, guests)
  requireValue(!plan.errors.length, plan.errors[0])
  const existing = new Map(guests.map(g => [g.id, g]))
  const additions = []
  for (const item of plan.rows) {
    if (item.status === 'match') continue
    if (item.status === 'assign') {
      const guest = existing.get(item.id)
      // Keep normal checks, consent resets and session invalidation on edits.
      await saveGuest(tx, { action: 'saveGuest', id: guest.id, name: guest.name || item.name,
        room: item.room, stay: { mobile: item.mobile } }, team)
      continue
    }
    // The shared plan checked all phone and name/room collisions up front.
    // Batch new guests without re-reading the entire guest list per row.
    const id = randomUUID()
    additions.push(
      { sql: 'INSERT INTO guests(id,name,room) VALUES(?,?,?)', args: [id, item.name, item.room] },
      { sql: "INSERT INTO stays(guestId,mobile,profile) VALUES(?,?,'{}')", args: [id, item.mobile] },
    )
  }
  if (additions.length) await tx.batch(additions)
}
