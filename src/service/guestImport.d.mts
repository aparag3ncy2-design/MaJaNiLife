import type { Guest } from './model'
export type GuestRow = { row: number; name: string; mobile: string; room: string }
export function normalizeName(name: string): string
export function guestIdentity(name: string, room: string): string
export function planGuestImport(rows: GuestRow[], guests: Guest[]): {
  rows: (GuestRow & { status: 'add' | 'match' | 'assign' | 'error'; error?: string; id?: string })[]
  errors: string[]
}
export function planRoomImport(rows: GuestRow[], guests: Guest[]): ReturnType<typeof planGuestImport>
