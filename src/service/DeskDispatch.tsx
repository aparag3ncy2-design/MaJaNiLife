import { useState, type FormEvent } from 'react'
import { Car, CaretRight } from '../icons'
import { findPlace } from '../places'
import {
  changed,
  ChangedRecord,
  Empty,
  FormTitle,
  limitedDesk,
  matches,
  Search,
  textField,
  time,
  useDeskListPosition,
  type DeskProps,
} from './DeskControls'
import { roomLabel, type Guest } from './model'
import {
  requestTypes,
  type RequestKind,
  type StayRequest,
  type Team,
  type Transfer,
} from './weddingModel'

export const teamLabels: Record<Team, string> = {
  hospitality: 'Hospitality',
  transport: 'Transport',
  planner: 'Wedding planners',
  mart: 'MJ Mart',
  eventOwner: 'Event owner',
  delivery: 'Delivery',
  medical: 'Medical',
  hotel: 'Hotel',
}
const labels: Record<RequestKind, string> = {
  buggy: 'Buggy',
  transfer: 'Transfer',
  housekeeping: 'Housekeeping',
  towels: 'Extra towels',
  luggage: 'Luggage',
  checkout: 'Checkout',
  special: 'Special request',
  lost: 'Lost property',
  room: 'Room correction',
  medical: 'Medical help',
}
export function requestActive(request: StayRequest) {
  return request.status === 'Received' || request.status === 'Confirmed'
}

const transferFields = {
  time: ['Pickup time · IST', 80],
  pickup: ['Meeting point', 120],
  driver: ['Driver name', 80],
  phone: ['Driver phone', 24],
  vehicle: ['Vehicle and number', 80],
} as const
const transferKeys = Object.keys(transferFields) as (keyof Transfer)[]
function readTransfer(fields: FormData, prefix: string): Transfer {
  return Object.fromEntries(transferKeys.map((k) => [k, textField(fields, prefix + k)]))
}

function RideFields({ prefix, value }: { prefix: string; value?: Transfer }) {
  return (
    <div className="desk-fields">
      {transferKeys.map((k) => (
        <label key={k}>
          {transferFields[k][0]}
          <input
            name={prefix + k}
            type={k === 'phone' ? 'tel' : 'text'}
            maxLength={transferFields[k][1]}
            defaultValue={value?.[k]}
            placeholder={k === 'time' ? '15 Feb, 9 AM' : undefined}
          />
        </label>
      ))}
    </div>
  )
}

const journeys = ['arrival', 'departure'] as const
export function Transfers({ data, send, busy }: DeskProps) {
  const readOnly = limitedDesk(data.team)
  const listHeading = useDeskListPosition()
  const [guest, setGuest] = useState<Guest>()
  const [query, setQuery] = useState('')
  const close = () => setGuest(undefined)
  if (guest && !readOnly) {
    const latest = data.guests.find((g) => g.id === guest.id)
    if (!latest?.active || latest.name !== guest.name ||
        journeys.some((j) => JSON.stringify(latest.stay?.[j]) !== JSON.stringify(guest.stay?.[j])))
      return <ChangedRecord close={close} />
    const id = guest.id
    async function save(e: FormEvent<HTMLFormElement>) {
      e.preventDefault()
      const fields = new FormData(e.currentTarget)
      const stay = {
        arrival: readTransfer(fields, 'arrival'),
        departure: readTransfer(fields, 'departure'),
      }
      if (await send({ action: 'saveStay', id, stay })) close()
    }
    return (
      <form onSubmit={save} autoComplete="off">
        <FormTitle title={guest.name} busy={busy} close={close} />
        <fieldset disabled={busy}>
          <p>Only this guest can see these transfers in My Stay.</p>
          {journeys.map((j) => (
            <details className="desk-fold" key={j} open={j === 'arrival'}>
              <summary>
                <Car aria-hidden size={18} />
                {j === 'arrival' ? 'Arrival' : 'Departure'}
              </summary>
              <RideFields prefix={j} value={guest.stay?.[j]} />
            </details>
          ))}
          <button className="desk-primary">Save transfers</button>
        </fieldset>
      </form>
    )
  }
  const guests = data.guests.filter(
    (g) =>
      g.active !== false &&
      g.name &&
      matches(query, g.name, roomLabel(g.room), ...journeys.map((j) => g.stay?.[j]?.driver ?? '')),
  )
  return (
    <>
      <div className="desk-bar" ref={listHeading}>
        <h3>Guest transfers</h3>
      </div>
      {readOnly && <small>Arrival and departure times only</small>}
      <Search label={readOnly ? 'Guest or room' : 'Guest or driver'} value={query} change={setQuery} />
      {!guests.length && <Empty query={query} message="Guests will appear after registration." />}
      {guests.map((g) => readOnly ? (
        <div key={g.id} className="desk-guest">
          <span>
            {g.name} · {roomLabel(g.room)}
            <small>Arrival · {g.stay?.arrival?.time || 'Pending'}</small>
            <small>Departure · {g.stay?.departure?.time || 'Pending'}</small>
          </span>
        </div>
      ) : (
        <button key={g.id} className="desk-guest" disabled={busy} onClick={() => setGuest(g)}>
          <span>
            {g.name}
            {journeys.map((j) => {
              const trip = g.stay?.[j]
              if (!trip || !Object.values(trip).some(Boolean)) return null
              return (
                <small key={j}>
                  {[
                    j === 'arrival' ? 'In' : 'Out',
                    trip.time,
                    trip.driver || trip.pickup || 'Driver pending',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )
            })}
          </span>
          <CaretRight size={17} aria-hidden />
        </button>
      ))}
    </>
  )
}

function route(request: StayRequest) {
  return [request.pickup, request.destination]
    .map((id) => id && (findPlace(id)?.name ?? id))
    .filter(Boolean)
    .join(' → ')
}

function RequestForm({
  request,
  busy,
  send,
  close,
}: Pick<DeskProps, 'busy' | 'send'> & { request: StayRequest; close: () => void }) {
  const [status, setStatus] = useState(request.status)
  const final = status === 'Completed' || status === 'Cancelled'
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    if (
      await send({
        action: 'updateRequest',
        id: request.id,
        status,
        assignee: textField(fields, 'assignee'),
        reply: textField(fields, 'reply'),
        transport: request.team === 'transport' ? readTransfer(fields, 'ride') : undefined,
      })
    )
      close()
  }
  return (
    <form onSubmit={save} autoComplete="off">
      <FormTitle title={labels[request.kind]} close={close} busy={busy} />
      <fieldset disabled={busy}>
        <div className="desk-request">
          <strong>
            {request.name} · {roomLabel(request.room)}
          </strong>
          {route(request) && <span>{route(request)}</span>}
          {request.note && <p>{request.note}</p>}
        </div>
        <label>
          Assigned to
          <input
            name="assignee"
            maxLength={70}
            defaultValue={request.assignee}
            placeholder="Staff name"
          />
        </label>
        {request.team === 'transport' && <RideFields prefix="ride" value={request.transport} />}
        <label>
          Private reply
          <textarea rows={2} name="reply" maxLength={300} defaultValue={request.reply}
            required={status === 'Cancelled'} />
        </label>
        <label>
          Status
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as StayRequest['status'])}
          >
            {request.status === 'Received' && <option>Received</option>}
            <option>Confirmed</option>
            <option>Completed</option>
            <option>Cancelled</option>
          </select>
        </label>
        {final && <small>{status === 'Cancelled' ? 'Explain why in the private reply. ' : ''}
          This will close the request and move it to History.</small>}
        <button className={status === 'Cancelled' ? 'desk-danger' : 'desk-primary'}>
          {status === 'Cancelled'
            ? 'Cancel request'
            : status === 'Completed'
              ? 'Mark complete'
              : 'Save update'}
        </button>
      </fieldset>
    </form>
  )
}

const departments = [...new Set(Object.values(requestTypes))]
export function Requests({ data, send, busy }: DeskProps) {
  const readOnly = limitedDesk(data.team)
  const listHeading = useDeskListPosition()
  const [history, setHistory] = useState(false)
  const [query, setQuery] = useState('')
  const [team, setTeam] = useState('')
  const [edit, setEdit] = useState<StayRequest>()
  const requests = data.requests ?? []
  if (edit && !readOnly) {
    const close = () => setEdit(undefined)
    if (changed(edit, requests)) return <ChangedRecord close={close} />
    return <RequestForm request={edit} send={send} busy={busy} close={close} />
  }
  const queue = requests
    .filter((r) => requestActive(r) !== history && (!team || team === r.team))
    .sort((a, b) =>
      history
        ? (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt)
        : Number(b.kind === 'medical') - Number(a.kind === 'medical') || a.createdAt - b.createdAt,
    )
  const tickets = queue.filter((r) =>
    matches(query, r.name, roomLabel(r.room), labels[r.kind], r.assignee ?? '', route(r)),
  )
  return (
    <>
      <div className="desk-bar" ref={listHeading}>
        <h3>
          {history ? 'History' : 'Open'} · {queue.length}
        </h3>
        <button
          className="desk-light"
          onClick={() => {
            setHistory(!history)
            setQuery('')
          }}
        >
          {history ? 'View open' : 'History'} <CaretRight size={14} aria-hidden />
        </button>
      </div>
      {readOnly && <small>Request summaries only · Medical requests are private.</small>}
      {(!data.team || data.team === 'owner' || readOnly) && (
        <select
          className="desk-filter"
          aria-label="Filter by team"
          value={team}
          onChange={(e) => setTeam(e.target.value)}
        >
          <option value="">All teams</option>
          {departments.filter(t => !readOnly || t !== 'medical').map((t) => (
            <option key={t} value={t}>
              {teamLabels[t]}
            </option>
          ))}
        </select>
      )}
      {(queue.length > 0 || query) && (
        <Search label="Name, room or request" value={query} change={setQuery} />
      )}
      {!tickets.length && (
        <Empty query={query} message={history ? 'No closed requests.' : 'No requests waiting.'} />
      )}
      {tickets.map((r) => (
        <article key={r.id} className="desk-ticket" data-priority={!history && r.kind === 'medical'}>
          <div className="desk-row">
            <small>
              {teamLabels[r.team]} · {time.format(r.createdAt)}
            </small>
            <strong className="desk-state" data-state={r.status}>
              {r.status}
            </strong>
          </div>
          <h3>{labels[r.kind]}</h3>
          <p>
            {r.name} · {roomLabel(r.room)}
          </p>
          {route(r) && <div className="desk-request">{route(r)}</div>}
          {r.note && <p className="desk-message">{r.note}</p>}
          {r.transport && <small>{Object.values(r.transport).filter(Boolean).join(' · ')}</small>}
          {r.reply && <small>Reply · {r.reply}</small>}
          <div className="desk-bar">
            {!readOnly && <small>{r.assignee ? 'Assigned to ' + r.assignee : 'Unassigned'}</small>}
            {history ? (
              r.updatedAt && <small>Closed · {time.format(r.updatedAt)}</small>
            ) : !readOnly && (
              <button className="desk-primary" disabled={busy} onClick={() => setEdit(r)}>
                Manage
              </button>
            )}
          </div>
        </article>
      ))}
    </>
  )
}
