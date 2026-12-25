// A numbered unit can include a wing or suffix, e.g. A-204, 307B or Suite 42.
// Public venue names and directions never identify a delivery room.
const numberedUnit =
  /^(?:(?:room|suite|cottage|villa)[ -])?#?(?:[a-z]{1,2}[ -]?)?\d+(?:[ -]?[a-z]{1,2})?$/i

export function isRoomNumber(room) {
  return typeof room === 'string' && room.length <= 32 && numberedUnit.test(room)
}

// The desk can label a unit "Suite 042". Its numeric label stays "042".
export function roomNumber(room) {
  if (!isRoomNumber(room)) return ''
  return room.replace(/^(?:(?:room|suite|cottage|villa)[ -])?#?/i, '').toUpperCase()
}

// Preserve wing letters, suffixes and leading zeros across login and imports.
export function roomKey(value) {
  return roomNumber(value).replace(/[ -]/g, '')
}
