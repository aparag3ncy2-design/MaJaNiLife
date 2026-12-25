import { useState, type FormEvent } from 'react'
import { UsersThree } from '../icons'
import type { DeskProps } from './DeskControls'
import { normalizeName } from './guestImport.mjs'
import { guestMobile } from './guestPassword.mjs'
import { roomLabel, type Guest } from './model'
import { roomKey } from './room.mjs'

// A roommate is a guest in the same room. Keep one editable record per person.
export function RoommateEditor({ data, busy, send, room, close }: DeskProps & {
  room: string
  close: (added?: string) => void
}) {
  const canCreate = data.team === 'owner' || data.team === 'hospitality'
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, select] = useState<Guest>()
  const [fullName, setFullName] = useState('')
  const [mobile, setMobile] = useState('')
  const unit = roomKey(room)
  const guests = data.guests.filter(g => g.active && g.name)
  const occupants = guests.filter(g => roomKey(g.room) === unit)
  const search = normalizeName(query)
  const candidates = guests.filter(g => roomKey(g.room) !== unit &&
    normalizeName(g.name).includes(search)).sort((a, b) => Number(!!a.room) - Number(!!b.room))
  const name = creating ? fullName.trim() : selected?.name ?? ''
  const phone = creating && mobile.trim() ? guestMobile(mobile) : ''
  const registered = phone && data.guests.find(g => g.stay?.mobile === phone)
  const changed = !occupants.length || (!creating && selected && !guests.some(g =>
    g.id === selected.id && g.name === selected.name && g.room === selected.room))
  let error = ''
  if (changed) error = 'The room assignment changed. Go back and reopen the room.'
  else if (name && occupants.some(g => normalizeName(g.name) === normalizeName(name)))
    error = 'This name is already in the room. Check the guest details.'
  else if (creating && mobile.trim() && !phone)
    error = 'Enter 10 digits for India or include a country code.'
  else if (registered && (!registered.active || registered.name || registered.room))
    error = 'This number is already on file. Check the existing guest record.'

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || error || !name || (creating && !canCreate)) return
    const result = creating
      ? await send({ action: 'saveGuest', name, room, stay: phone ? { mobile: phone } : undefined })
      : selected && await send({ action: 'setGuestRoom', id: selected.id, room, previous: selected.room })
    if (result?.role === 'admin') close(name)
  }

  return (
    <form className="roommate-editor" onSubmit={save} autoComplete="off">
      <fieldset disabled={busy}>
        <legend>Add roommate to {roomLabel(room)}</legend>
        <p className="roommate-current"><UsersThree size={17} aria-hidden />{occupants.map(g => g.name).join(', ')}</p>
        {canCreate && (
          <div className="roommate-mode">
            <button type="button" aria-pressed={!creating} onClick={() => setCreating(false)}>Existing guest</button>
            <button type="button" aria-pressed={creating} onClick={() => setCreating(true)}>New guest</button>
          </div>
        )}
        {creating ? (
          <>
            <label>Full name
              <input required value={fullName} maxLength={70} placeholder="First name and surname"
                onChange={e => setFullName(e.target.value)} />
            </label>
            <label>Mobile number (optional)
              <input type="tel" value={mobile} maxLength={32} placeholder="For guest sign-in"
                onChange={e => setMobile(e.target.value)} />
            </label>
            <small>{registered && !error
              ? 'This number has a pending sign-in. Verify it with the guest before saving.'
              : 'A name alone appears in Shared with. Add a mobile number for sign-in.'}</small>
          </>
        ) : (
          <>
            <label>Find a guest
              <input type="search" value={query} placeholder="Search by name"
                onChange={e => { setQuery(e.target.value); select(undefined) }} />
            </label>
            {candidates.length ? (
              <div className="roommate-options">
                {candidates.map(g => (
                  <button type="button" key={g.id} aria-pressed={selected?.id === g.id}
                    onClick={() => select(g)}>
                    <span>{g.name}</span>
                    <span>{g.room ? roomLabel(g.room) : 'Unassigned'}</span>
                  </button>
                ))}
              </div>
            ) : <small>No other guests found.</small>}
            {selected && !error && (selected.room ? (
              <label className="desk-check">
                <input type="checkbox" required key={selected.id} />
                Move {selected.name} from {roomLabel(selected.room)} to {roomLabel(room)}.
                Open requests keep the old room and the guest must sign in again.
              </label>
            ) : <p>{selected.name} will join {roomLabel(room)}.</p>)}
          </>
        )}
        {error && <p className="desk-error" role="alert">{error}</p>}
        <div className="desk-actions">
          <button type="button" className="desk-light" onClick={() => close()}>Back to rooms</button>
          <button type="submit" className="desk-primary" disabled={!name || !!error}>Add roommate</button>
        </div>
      </fieldset>
    </form>
  )
}
