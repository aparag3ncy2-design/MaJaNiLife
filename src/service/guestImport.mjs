import { guestMobile } from './guestPassword.mjs'
import { roomKey } from './room.mjs'

export const normalizeName = s => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
export const guestIdentity = (name, room) => roomKey(room) + ':' + normalizeName(name)

function field(value, max) {
  if (typeof value !== 'string' || value.length > max || /\p{Cc}/u.test(value)) return ''
  return value.trim().replace(/\s+/gu, ' ')
}

// The browser previews these rules. The service repeats them inside the write
// transaction using fresh records, including revoked and unassigned guests.
export function planGuestImport(input, guests) {
  if (!Array.isArray(input) || !input.length || input.length > 500)
    return { rows: [], errors: ['Choose a sheet with 1 to 500 guests.'] }
  const phones = new Map(), rooms = new Map()
  for (const g of guests) {
    const phone = guestMobile(g.stay?.mobile)
    if (phone) phones.set(phone, g)
    if (g.room && g.active) {
      const key = guestIdentity(g.name, g.room)
      // Reject ambiguous historical matches rather than choosing one guest.
      rooms.set(key, rooms.has(key) ? null : g)
    }
  }
  const seenPhones = new Set(), seenRooms = new Set()
  const errors = []
  const rows = input.map((source, index) => {
    const row = Number.isSafeInteger(source?.row) && source.row > 0 ? source.row : index + 2
    const name = field(source?.name, 70)
    const mobile = guestMobile(source?.mobile)
    const room = field(source?.room ?? '', 32)
    const entry = { row, name, mobile, room }
    function error(message) {
      errors.push('Row ' + row + ' — ' + message)
      return { ...entry, status: 'error', error: message }
    }

    const byPhone = phones.get(mobile)
    const pending = byPhone?.active && !byPhone.name && !byPhone.room
    // An exported guest list can contain sign-ins awaiting their first name.
    const unchangedPending = pending && source.name === '' && !source.room
    if (!name && !unchangedPending) return error('Enter a name of up to 70 characters.')
    if (!mobile) return error('Enter 10 digits for India or include + and the country code.')
    if ((source.room && !room) || (room && !roomKey(room)) ||
        (source.room != null && typeof source.room !== 'string'))
      return error('Check the room number or leave it blank.')
    if (seenPhones.has(mobile)) return error('This phone number occurs more than once.')
    seenPhones.add(mobile)
    const key = guestIdentity(name, room)
    if (room && seenRooms.has(key)) return error('This name and room occur more than once.')
    if (room) seenRooms.add(key)

    const byRoom = room ? rooms.get(key) : undefined
    if (byRoom === null) return error('Multiple guests match this name and room. Check Guests.')
    if (byPhone) {
      if (!byPhone.active) return error('Guest access is revoked. Check Guests first.')
      if (!pending && normalizeName(byPhone.name) !== normalizeName(name))
        return error('This phone belongs to a different name. Check Guests.')
      if (room && byPhone.room && roomKey(room) !== roomKey(byPhone.room))
        return error('Room differs from the saved assignment. Edit it in Guests.')
      if (byRoom && byPhone.id !== byRoom.id)
        return error('The name and room match a different guest.')
      return { ...entry, room: byPhone.room || room, id: byPhone.id,
        status: (pending && name) || (!byPhone.room && room) ? 'assign' : 'match' }
    }
    if (byRoom) {
      if (byRoom.stay?.mobile) return error('This name and room already have a different phone.')
      return { ...entry, room: byRoom.room, status: 'assign', id: byRoom.id }
    }
    return { ...entry, status: 'add' }
  })
  return { rows, errors }
}

// The wedding host can see names and rooms. They never need the mobile
// list to match a file. An ambiguous name must be resolved individually.
export function planRoomImport(input, guests) {
  const names = new Map()
  for (const guest of guests) {
    if (!guest.active || !guest.name) continue
    const key = normalizeName(guest.name)
    names.set(key, names.has(key) ? null : guest)
  }
  const errors = []
  const seen = new Set()
  const rows = input.map(({ row, name, room }) => {
    const entry = { row, name: field(name, 70), room: field(room, 32), mobile: '' }
    function error(message) {
      errors.push('Row ' + row + ' — ' + message)
      return { ...entry, status: 'error', error: message }
    }
    const key = normalizeName(entry.name)
    const guest = names.get(key)
    if (guest === null) return error('Multiple guests have this name. Edit the room individually.')
    if (!guest) return error('Use an existing guest’s full name.')
    if (seen.has(key)) return error('This guest appears more than once.')
    seen.add(key)
    if (room && !roomKey(entry.room)) return error('Check the room number.')
    if (entry.room && guest.room && roomKey(guest.room) !== roomKey(entry.room))
      return error('Room differs from the saved assignment. Edit it in Room assignments.')
    return { ...entry, id: guest.id, name: guest.name, room: guest.room || entry.room,
      status: !guest.room && entry.room ? 'assign' : 'match' }
  })
  return { rows, errors }
}
