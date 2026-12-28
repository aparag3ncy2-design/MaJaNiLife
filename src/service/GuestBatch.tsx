import { useEffect, useRef, useState } from 'react'
import { requestActive } from './DeskDispatch'
import type { DeskProps } from './DeskControls'
import { roomLabel, type Guest } from './model'
import './guestBatch.css'

const limit = 500
type Action = 'deleteGuests' | 'resetGuestPasswords'
export type GuestSelection = {
  chosen: Map<string, Guest>
  toggle: (guests: Guest[], on: boolean) => void
  clear: () => void
  busy: boolean
}

export function useGuestSelection(owner: boolean, busy: boolean): GuestSelection | undefined {
  const [chosen, setChosen] = useState(new Map<string, Guest>())
  if (!owner) return
  function toggle(guests: Guest[], on: boolean) {
    setChosen(old => {
      const next = new Map(old)
      for (const g of guests) {
        if (!on) next.delete(g.id)
        // Keep the reviewed version, even when another desk edits a selected guest.
        else if (g.deleteVersion && !next.has(g.id) && next.size < limit) next.set(g.id, g)
      }
      return next
    })
  }
  return { chosen, toggle, busy, clear: () => setChosen(new Map()) }
}

type CheckProps = { selection: GuestSelection; guests: Guest[]; label: string }

export function GuestCheck({ selection, guests, label, showLabel = false }: CheckProps & { showLabel?: boolean }) {
  const { chosen, toggle, busy } = selection
  const count = guests.filter(g => chosen.has(g.id)).length
  const all = count === guests.length
  const mixed = count > 0 && !all
  const available = limit - chosen.size
  // A room is selected as a whole. Only the directory can explicitly offer
  // a smaller batch when there are more matches than available slots.
  const fits = showLabel ? available > 0 : guests.length - count <= available
  return (
    <label className="batch-tick">
      <input type="checkbox" aria-label={label} checked={all}
        ref={el => { if (el) el.indeterminate = mixed }}
        disabled={busy || (!count && !fits) || !guests.length}
        onChange={e => {
          const row = e.currentTarget.closest('.batch-all, .batch-guest, .batch-person, h4')
          toggle(guests, !all && fits)
          // When the action bar first appears, keep the tapped row above it.
          if (!chosen.size && row) requestAnimationFrame(() => {
            const target = showLabel ? row.nextElementSibling ?? row : row
            target.scrollIntoView({ block: 'nearest', behavior: 'instant' })
          })
        }} />
      {showLabel && label}
    </label>
  )
}

export function GuestSelectAll({ selection, guests, filtered }: Omit<CheckProps, 'label'> & { filtered: boolean }) {
  if (!guests.length) return null
  const count = guests.filter(g => selection.chosen.has(g.id)).length
  const available = limit - selection.chosen.size
  const partial = guests.length - count > available
  const label = partial
    ? available ? 'Select next ' + available : count ? 'Deselect matches' : 'Selection full'
    : guests.length === 1 ? 'Select guest' : 'Select all ' + guests.length + (filtered ? ' matches' : ' guests')
  return (
    <div className="batch-all">
      <GuestCheck selection={selection} guests={guests} label={label} showLabel />
      {partial && <small>Up to {limit} at a time</small>}
    </div>
  )
}

type BatchProps = DeskProps & { selection: GuestSelection; visible: Guest[] }

function Review({ data, selection, visible, busy, send, action, close }: BatchProps & {
  action: Action
  close: (notice?: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  const deleting = action === 'deleteGuests'
  const current = new Map(data.guests.map(g => [g.id, g]))
  const open = new Set(data.orders.filter(o => o.status !== 'Delivered' && o.status !== 'Cancelled').map(o => o.guestId))
  for (const r of data.requests ?? []) if (requestActive(r)) open.add(r.guestId)
  function problem(g: Guest) {
    if (!g.deleteVersion || current.get(g.id)?.deleteVersion !== g.deleteVersion) return 'Record changed or removed'
    if (deleting) return open.has(g.id) ? 'Open order or request' : ''
    if (!g.active) return 'Access revoked'
    return g.stay?.mobile ? '' : 'No mobile number'
  }
  const guests = [...selection.chosen.values()]
  const blocked = guests.filter(problem)
  const n = guests.length
  const hidden = n - visible.filter(g => selection.chosen.has(g.id)).length
  const count = n + (deleting ? ' guest' : ' password') + (n === 1 ? '' : 's')
  const title = (deleting ? 'Delete ' : 'Reset ') + count
  const disabled = busy || !acknowledged || !!blocked.length || !n
  async function confirm() {
    if (disabled) return
    dialog.current?.close()
    const result = await send({ action, guests: guests.map(g => ({ id: g.id, version: g.deleteVersion! })) })
    if (result?.role === 'admin') {
      selection.clear()
      close(count + (deleting ? ' deleted' : ' reset'))
    } else close()
  }
  return (
    <dialog className="desk-confirm-delete batch-review" ref={dialog} aria-labelledby="batch-title"
      aria-describedby="batch-warning" onCancel={() => close()}>
      <h3 id="batch-title">{title}?</h3>
      <p id="batch-warning">{deleting
        ? 'This permanently removes profiles and room assignments and signs guests out everywhere. Past orders and requests stay on file. Phone numbers can register again.'
        : 'Guests keep their rooms and are signed out everywhere. Anyone who knows a guest’s number can set the next password. Ask each guest to sign in immediately.'}</p>
      {hidden > 0 && <p className="batch-warning">{hidden} selected outside your current search.</p>}
      {!!blocked.length && (
        <div className="batch-issues" role="alert">
          <strong>{blocked.length} can’t be processed. No changes made.</strong>
          <button className="desk-light" type="button" onClick={() => {
            setAcknowledged(false)
            selection.toggle(blocked, false)
            if (blocked.length === n) close()
          }}>Deselect {blocked.length} blocked</button>
        </div>
      )}
      <ul aria-label="Selected guests" tabIndex={0}>
        {guests.sort((a, b) => Number(!!problem(b)) - Number(!!problem(a))).map(g => (
          <li key={g.id}>
            <strong>{g.name || g.stay?.mobile || 'Guest'}</strong>
            <small>{[roomLabel(g.room), g.name && g.stay?.mobile].filter(Boolean).join(' · ')}</small>
            {problem(g) && <small className="batch-warning">{problem(g)}</small>}
          </li>
        ))}
      </ul>
      {!blocked.length && (
        <label className="batch-ack">
          <input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} />
          {deleting ? 'I’ve checked the list and understand deletion is permanent.' : 'I’ve verified the selected guests’ identities.'}
        </label>
      )}
      <div className="desk-actions">
        <button className="desk-light" type="button" onClick={() => close()}>Cancel</button>
        <button className={deleting ? 'desk-confirm-guest' : 'desk-primary'} type="button"
          disabled={disabled} onClick={confirm}>{title}</button>
      </div>
    </dialog>
  )
}

export function GuestActions(props: BatchProps) {
  const { selection, busy, data, visible } = props
  const [action, setAction] = useState<Action>()
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3200)
    return () => clearTimeout(timer)
  }, [notice])
  const n = selection.chosen.size
  const hidden = n - visible.filter(g => selection.chosen.has(g.id)).length
  if (!n) return notice ? <span className="desk-notice" role="status">{notice}</span> : null
  return (
    <>
      <div className="batch-bar" role="group" aria-label="Selected guest actions">
        <div>
          <strong role="status">{n} selected{hidden > 0 && <small> · {hidden} outside search</small>}</strong>
          <button type="button" disabled={busy} onClick={selection.clear}>Clear</button>
        </div>
        <div>
          {!data.smsUsage && <button type="button" disabled={busy} className="desk-primary"
            onClick={() => setAction('resetGuestPasswords')}>Reset passwords</button>}
          <button type="button" disabled={busy} className="desk-confirm-guest"
            onClick={() => setAction('deleteGuests')}>Delete</button>
        </div>
      </div>
      {action && <Review {...props} action={action}
        close={message => { setAction(undefined); setNotice(message ?? '') }} />}
    </>
  )
}
