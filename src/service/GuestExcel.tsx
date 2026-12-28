import { useMemo, useRef, useState } from 'react'
import { CaretRight, RoomKey, line } from '../icons'
import type { DeskProps } from './DeskControls'
import { planGuestImport, planRoomImport, type GuestRow } from './guestImport.mjs'
import type { GuestColumns } from './guestWorkbook'
import { roomLabel, type Guest } from './model'
import { isRoomNumber, roomKey } from './room.mjs'
import { RoommateEditor } from './RoommateEditor'
import { GuestCheck, type GuestSelection } from './GuestBatch'
import './guestExcel.css'

const Sheet = line('M4 3h16v18H4ZM4 9h16M4 15h16M10 9v12')
const Plus = line('M5 12h14M12 5v14')
type Uploaded = Awaited<ReturnType<typeof import('./guestWorkbook').readGuestSheet>>
type Props = DeskProps & { edit?: (guest: Guest) => void; selection?: GuestSelection }
const labels = { add: 'New guest', assign: 'Fill blanks', match: 'Unchanged', error: 'Check row' }
const fields = [
  ['name', 'Full name'],
  ['mobile', 'Sign-in phone'],
  ['room', 'Room number'],
] as const
const rooms = new Intl.Collator('en', { numeric: true })

function RoomEditor({ data, busy, send, guest, close }: DeskProps & { guest: Guest; close: () => void }) {
  const [value, setValue] = useState(guest.room)
  const room = value.trim()
  const invalid = !!room && !isRoomNumber(room)
  const changed = !data.guests.some(g => g.id === guest.id && g.active &&
    g.room === guest.room && g.name === guest.name)
  const disabled = busy || changed || invalid || room === guest.room
  return (
    <form onSubmit={async e => {
      e.preventDefault()
      if (disabled) return
      const result = await send({ action: 'setGuestRoom', id: guest.id, room, previous: guest.room })
      if (result?.role === 'admin') close()
    }}>
      <fieldset disabled={busy}>
        <legend>{guest.name} · {roomLabel(guest.room)}</legend>
        <label>Room or suite
          <input value={value} maxLength={32} autoComplete="off" aria-invalid={invalid}
            onChange={e => setValue(e.target.value)} />
        </label>
        {changed && <p className="desk-error" role="alert">These details changed. Reopen the guest before saving.</p>}
        {invalid && <p className="desk-error" role="alert">Enter a room number or leave it blank.</p>}
        <small>Clear the field to unassign the room. Guests sharing a room see each other’s names.</small>
        {guest.room && guest.room !== room && (
          <label className="desk-check">
            <input key={room} type="checkbox" required />
            I’ve checked open requests. They retain their original room and the guest must sign in again.
          </label>
        )}
        <div className="desk-actions">
          <button className="desk-light" type="button" onClick={close}>Back to rooms</button>
          <button className="desk-primary" disabled={disabled} type="submit">Save room</button>
        </div>
      </fieldset>
    </form>
  )
}

function RoomAssignments({ data, edit, busy, send, selection }: Props) {
  const [query, setQuery] = useState('')
  const [selected, select] = useState<Guest>()
  const [addingTo, setAddingTo] = useState('')
  const [notice, setNotice] = useState('')
  const roomsOnly = data.team === 'eventOwner'
  const groups = useMemo(() => {
    const assigned = new Map<string, Guest[]>()
    for (const guest of data.guests) {
      const key = roomKey(guest.room)
      if (!guest.active || !guest.name || (!key && !roomsOnly)) continue
      const group = assigned.get(key) ?? []
      group.push(guest)
      assigned.set(key, group)
    }
    return [...assigned.entries()].sort(([a], [b]) => rooms.compare(a, b))
  }, [data.guests, roomsOnly])
  const search = query.trim().toLowerCase()
  const visible = groups.filter(([key, people]) =>
    key.toLowerCase().includes(search) ||
    people.some(g => (roomLabel(g.room) + ' ' + g.name).toLowerCase().includes(search)),
  )
  return (
    <details className="desk-fold room-assignments">
      <summary><RoomKey size={19} aria-hidden />Room assignments · {groups.filter(([key]) => key).length}</summary>
      {addingTo && (
        <RoommateEditor data={data} busy={busy} send={send} room={addingTo}
          close={name => {
            setNotice(name ? `${name} added to ${roomLabel(addingTo)}.` : '')
            setAddingTo('')
          }} />
      )}
      {selected && roomsOnly && (
        <RoomEditor data={data} busy={busy} send={send} guest={selected} close={() => select(undefined)} />
      )}
      <div hidden={!!addingTo || !!selected}>
        <p>Roommates see each other’s names in My Stay. Select a name to change or clear the room.</p>
        {notice && <p className="desk-request" role="status">{notice}</p>}
        {groups.length > 0 && (
          <input type="search" className="room-roster-search" value={query}
            onChange={e => {
              setNotice('')
              setQuery(e.target.value)
            }}
            placeholder="Room number or guest name" aria-label="Search room assignments" />
        )}
        <div className="room-roster">
          {visible.map(([key, group]) => (
            <section key={key}>
              <h4>
                {selection && <GuestCheck selection={selection} guests={group}
                  label={'Select everyone in ' + roomLabel(group[0].room)} />}
                {roomLabel(group[0].room)} <small>{group.length} {group.length === 1 ? 'guest' : 'guests'}</small>
              </h4>
              {group.map(person => (
                <div key={person.id} className={selection ? 'batch-person' : undefined}>
                  {selection && <GuestCheck selection={selection} guests={[person]}
                    label={'Select roommate ' + person.name + ' · ' + roomLabel(person.room)} />}
                  <button type="button" disabled={busy}
                    onClick={() => {
                      setNotice('')
                      if (roomsOnly) select(person)
                      else edit?.(person)
                    }}
                    aria-label={'Edit assignment for ' + person.name + ' · ' + roomLabel(person.room)}>
                    {person.name}<CaretRight size={15} aria-hidden />
                  </button>
                </div>
              ))}
              {key && (
                <button type="button" className="room-add" disabled={busy}
                  aria-label={'Add roommate to ' + roomLabel(group[0].room)}
                  onClick={() => setAddingTo(group[0].room)}>
                  <Plus size={17} aria-hidden />Add roommate
                </button>
              )}
            </section>
          ))}
        </div>
        {!visible.length && <small>{search ? 'No rooms found.' : 'Assigned guests will appear here.'}</small>}
      </div>
    </details>
  )
}

function Review({ data, busy, send, sheet, close }: DeskProps & {
  sheet: Uploaded
  close: (message?: string) => void
}) {
  const [roomsOnly, restrictToRooms] = useState(data.team === 'eventOwner')
  const visibleFields = fields.filter(([key]) => !roomsOnly || key !== 'mobile')
  const [mapping, map] = useState(sheet.suggested)
  const [layout, setLayout] = useState('guest')
  const [others, setOthers] = useState<Omit<GuestColumns, 'room'>[]>([])
  const [edits, setEdits] = useState(new Map<number, GuestRow>())
  const [draft, change] = useState<{ index: number; value: GuestRow }>()
  const preview = useMemo(() => {
    try {
      // One room row may expand to several people. Keep their edits
      // separate using input order even when the preview is sorted.
      const rows = sheet.read(mapping, { roomsOnly, others, repeatRoom: layout === 'group' })
        .map((row, index) => edits.get(index) ?? row)
      return { rows, error: '' }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Check the selected columns.' }
    }
  }, [sheet, mapping, edits, layout, others, roomsOnly])
  // A change at another desk must be reflected before anyone confirms.
  const plan = useMemo(() => preview.rows &&
    (roomsOnly ? planRoomImport : planGuestImport)(preview.rows, data.guests), [preview, data.guests, roomsOnly])
  const added = plan?.rows.filter(r => r.status === 'add').length ?? 0
  const assigned = plan?.rows.filter(r => r.status === 'assign').length ?? 0
  const blocked = !!plan?.errors.length
  const changes = added + assigned
  const mappedCount = (others.length + 1) * (roomsOnly ? 1 : 2) + Number(mapping.room >= 0)
  const byRoom = plan?.rows.map((row, index) => ({ ...row, index })).sort((a, b) =>
    Number(!!b.error) - Number(!!a.error) ||
    rooms.compare(roomKey(a.room), roomKey(b.room)) || a.row - b.row,
  )

  function column(key: keyof GuestColumns, title: string, index = -1) {
    const value = index < 0 || key === 'room' ? mapping[key] : others[index][key]
    return (
      <label key={key}>{key === 'room' || !others.length ? title : `Guest ${index + 2} · ${title}`}
        <select value={value} onChange={e => {
          const next = Number(e.target.value)
          if (index < 0) map({ ...mapping, [key]: next })
          else setOthers(others.map((person, i) => i === index ? { ...person, [key]: next } : person))
        }}>
          <option value={-1}>Choose a column</option>
          {key === 'room' && layout === 'guest' && !roomsOnly && <option value={-2}>No room column</option>}
          {sheet.columns.map(column => (
            <option key={column.index} value={column.index}>{column.label}</option>
          ))}
        </select>
      </label>
    )
  }

  async function confirm() {
    if (!preview.rows || !plan || busy || draft || blocked || !changes) return
    const result = roomsOnly
      ? await send({ action: 'importRooms', rows: plan.rows.flatMap(row =>
          row.status === 'assign' && row.id ? [{ id: row.id, name: row.name, room: row.room, previous: '' }] : [],
        ) })
      : await send({ action: 'importGuests', rows: preview.rows })
    if (result?.role === 'admin') {
      close(`Guest list saved. ${result.guests.length} ${result.guests.length === 1 ? 'guest' : 'guests'} on file.`)
    }
  }

  return (
    <>
      <fieldset className="excel-columns" disabled={busy || !!draft || !!edits.size}>
        <legend>Match the headings in row {sheet.headerRow}</legend>
        {data.team !== 'eventOwner' && (
          <label className="desk-check excel-layout">
            <input type="checkbox" checked={roomsOnly} onChange={e => {
              restrictToRooms(e.target.checked)
              if (mapping.room === -2) map({ ...mapping, room: -1 })
            }} />
            Existing guests only · Match rooms by full name without phones
          </label>
        )}
        <label className="excel-layout">Spreadsheet layout
          <select value={layout} onChange={e => {
            const choice = e.target.value
            setLayout(choice)
            setOthers(choice === 'room' ? [{ name: -1, mobile: -1 }] : [])
            if (choice !== 'guest' && mapping.room === -2) map({ ...mapping, room: -1 })
          }}>
            <option value="guest">One guest per row</option>
            <option value="group">Room on first row of each group</option>
            <option value="room">One row per room, guests in columns</option>
          </select>
        </label>
        {visibleFields.map(([key, title]) => column(key, title))}
        {others.map((_, index) => (
          <div key={index} className="excel-additional">
            {visibleFields.map(([key, title]) => key === 'room' ? null : column(key, title, index))}
            {others.length > 1 && <button type="button" className="desk-light"
              onClick={() => setOthers(others.filter((_, i) => i !== index))}>Remove guest {index + 2} columns</button>}
          </div>
        ))}
        {layout === 'room' && mappedCount + (roomsOnly ? 1 : 2) <= sheet.columns.length &&
          <button className="desk-light" type="button"
            onClick={() => setOthers([...others, { name: -1, mobile: -1 }])}>Map another guest</button>}
      </fieldset>
      {layout === 'group' && <small>Blank room cells use the last room above them. A blank row ends the group.</small>}
      {!!edits.size && (
        <button type="button" className="desk-light" disabled={busy || !!draft}
          onClick={() => setEdits(new Map())}>
          Discard row edits to change columns
        </button>
      )}
      {preview.error && <p className="desk-error" role="status">{preview.error}</p>}
      {plan && (
        <>
          {mappedCount < sheet.columns.length && <small>Only mapped columns are included. {sheet.columns.length - mappedCount} left out.</small>}
          <p role="status">{added} new · {assigned} to update · {plan.rows.filter(r => r.status === 'match').length} unchanged</p>
          {blocked && <p className="desk-error" role="alert">{plan.errors.length} {plan.errors.length === 1 ? 'row needs' : 'rows need'} review. {plan.errors[0]}</p>}
          <ul className="excel-rows" aria-label="Import preview by room" tabIndex={0}>
            {byRoom?.map(r => (
              <li key={r.index}>
                {draft?.index === r.index ? (
                  <fieldset className="excel-draft">
                    <legend>Edit row {r.row} in this import</legend>
                    {visibleFields.map(([key, title]) => (
                      <label key={key}>{title}
                        <input value={draft.value[key]} type={key === 'mobile' ? 'tel' : 'text'}
                          autoComplete="off" onChange={e => change({ index: r.index, value: { ...draft.value, [key]: e.target.value } })} />
                      </label>
                    ))}
                    <div className="desk-actions">
                      <button className="desk-light" type="button" onClick={() => change(undefined)}>Undo</button>
                      <button className="desk-primary" type="button" onClick={() => {
                        setEdits(new Map(edits).set(r.index, draft.value))
                        change(undefined)
                      }}>Update preview</button>
                    </div>
                  </fieldset>
                ) : (
                  <>
                    <div className="excel-person">
                      <div><b>{roomLabel(r.room)}</b> · {r.name || 'Name pending'}<br />
                        <small>{!roomsOnly && (r.mobile || 'Missing phone') + ' · '}Row {r.row}</small>
                      </div>
                      <button type="button" className="desk-light" disabled={busy || !!draft}
                        aria-label={'Edit row ' + r.row + (others.length ? ' · ' + r.name : '')}
                        onClick={() => preview.rows && change({ index: r.index, value: preview.rows[r.index] })}>
                        Edit
                      </button>
                    </div>
                    {r.error
                      ? <small className="desk-error">{r.error}</small>
                      : <small>{labels[r.status]}{edits.has(r.index) && ' · Edited'}</small>}
                  </>
                )}
              </li>
            ))}
          </ul>
          <small>{roomsOnly ? 'Only missing room assignments are saved.' : 'Only new records and missing details are saved.'} Blank rooms keep existing assignments. Conflicts block the entire import. To move a guest, open Room assignments.</small>
          {!roomsOnly && assigned > 0 && <small>Check each sign-in phone with the guest before linking an existing account.</small>}
          {!blocked && changes === 0 && <p>All guests already match. No changes needed.</p>}
        </>
      )}
      <div className="desk-actions">
        <button type="button" className="desk-light" disabled={busy} onClick={() => close()}>
          Cancel
        </button>
        <button type="button" className="desk-primary" disabled={busy || !!draft || blocked || !changes}
          onClick={confirm}>
          Confirm import
        </button>
      </div>
    </>
  )
}

export function GuestExcel(props: Props) {
  const { team } = props.data
  if (team !== 'owner' && team !== 'hospitality' && team !== 'eventOwner') return null
  return <GuestTools key={team} {...props} />
}

function GuestTools(props: Props) {
  const { data, busy, send } = props
  const roomsOnly = data.team === 'eventOwner'
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; sheet: Uploaded; id: number }>()
  const nextFile = useRef(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const disabled = busy || loading

  async function choose(input: HTMLInputElement) {
    const selected = input.files?.[0]
    if (!selected) return
    input.value = ''
    setFile(undefined)
    setError('')
    setNotice('')
    setLoading(true)
    try {
      const { readGuestSheet } = await import('./guestWorkbook')
      const sheet = await readGuestSheet(selected)
      setFile({ name: selected.name, sheet, id: ++nextFile.current })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Choose an Excel workbook and try again.')
    } finally {
      setLoading(false)
    }
  }

  async function download(template: boolean) {
    if (roomsOnly) return
    setError('')
    setLoading(true)
    try {
      const { guestWorkbook } = await import('./guestWorkbook')
      const rows = template ? [] : data.guests.map(({ name, room, stay }) => ({
        name, mobile: stay?.mobile ?? '', room,
      }))
      const link = document.createElement('a')
      link.href = URL.createObjectURL(guestWorkbook(rows))
      link.download = template ? 'guest-template.xlsx' : 'guest-list.xlsx'
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } catch {
      setError('Couldn’t download the workbook. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <RoomAssignments {...props} />
      <details className="desk-fold guest-excel">
        <summary><Sheet size={18} aria-hidden />Guest list · CSV or Excel</summary>
        <div className="excel-body">
          <p>{roomsOnly
            ? 'Match full names to existing guests and fill missing rooms. Duplicate names require individual review.'
            : 'Include a full name and unique sign-in phone per guest. You can map one guest per row or several columns per room.'}</p>
          <div className="desk-actions">
            <input type="file" hidden ref={picker} accept=".xlsx,.csv" aria-label="Guest workbook"
              onChange={e => choose(e.currentTarget)} disabled={disabled} />
            <button type="button" className="desk-primary" disabled={disabled} onClick={() => picker.current?.click()}>
              Choose CSV or Excel file
            </button>
            {!roomsOnly && <button type="button" className="desk-light" disabled={disabled} onClick={() => download(true)}>
              Download template
            </button>}
          </div>
          <small>Excel (.xlsx) or CSV · First sheet with column headings · Up to 500 guests and 4 MB</small>
          {loading && <p role="status">Opening workbook…</p>}
          {error && <p className="desk-error" role="alert">{error}</p>}
          {notice && <p className="desk-request" role="status">{notice}</p>}
          {file && (
            <div className="excel-review">
              <strong>{file.name}</strong>
              <Review key={file.id} sheet={file.sheet} data={data} send={send} busy={disabled}
                close={message => {
                  setFile(undefined)
                  setNotice(message ?? '')
                }} />
            </div>
          )}
          {!roomsOnly && <div className="excel-export">
            <small>Keep this list private. It contains guest phone numbers and room assignments.</small>
            <button type="button" className="desk-light" disabled={disabled || !data.guests.length}
              onClick={() => download(false)}>
              Export guest list
            </button>
          </div>}
        </div>
      </details>
    </>
  )
}
