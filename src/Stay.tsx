import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bag,
  BellSimple,
  Car,
  CaretRight,
  Clock,
  Phone,
  RoomKey,
  ServiceBell,
  UsersThree,
  VenuePin,
  X,
  line,
  type Icon,
} from './icons'
import { buggyPlaces, desk } from './places'
import { OrderCard, PrivateDetails } from './service/GuestExtras'
import { time } from './service/ShopControls'
import { roomLabel, stageLabel, type GuestSnapshot, type Send } from './service/model'
import { requestTypes, type RequestKind, type Transfer } from './service/weddingModel'

const types: Record<RequestKind, string> = {
  buggy: 'Request a buggy',
  transfer: 'Transfer help',
  housekeeping: 'Housekeeping',
  towels: 'Extra towels',
  luggage: 'Luggage pickup',
  checkout: 'Checkout help',
  medical: 'Medical help',
  lost: 'Lost property',
  special: 'Special request',
  room: 'Room correction',
}
const Medical = line('M9 3h6v6h6v6h-6v6H9v-6H3V9h6z')
const Sliders = line(
  'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
)
const Suitcase = line(
  'M4 7h16q1 0 1 1v11q0 1-1 1H4q-1 0-1-1V8q0-1 1-1ZM9 7V4q0-1 1-1h4q1 0 1 1v3M8 7v13m8-13v13',
)
const contacts = ['reception', 'hospitality', 'transport', 'medical'] as const
const otherServices = ['towels', 'luggage', 'checkout', 'lost', 'special', 'room'] as const
const Housekeeping = line(
  'M4 17h16M3 20v-7q0-2 2-2h14q2 0 2 2v7M5 11V6q0-1 1-1h12q1 0 1 1v5M8 11V9h8v2M3 15h18',
)
const serviceIcons = {
  towels: line('M2 6h20M5 6v14h12V6a2 2 0 0 1 4 0v9h-4M5 16h12M5 13h12'),
  luggage: Suitcase,
  checkout: line('M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5'),
  lost: line('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6M8 8a2 2 0 1 1 3 1.8L10 11m0 2v.15'),
  special: line('M21 14a4 4 0 0 1-4 4H9l-6 4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4zM8 10.5h.1m3.9 0h.1m3.9 0h.1'),
  room: RoomKey,
}
const contactIcons = { reception: ServiceBell, hospitality: UsersThree, transport: Car, medical: Medical }
type Props = {
  setup: ReactNode
  connecting: boolean
  data: GuestSnapshot
  send: Send
  busy: boolean
  room: () => void
  alerts: () => void
  initial?: RequestKind | 'help'
  buggyStop?: string
}

function StaySection({
  icon: Symbol,
  title,
  status,
  children,
}: {
  icon: Icon
  title: string
  status?: string
  children: ReactNode
}) {
  return (
    <details onToggle={({ currentTarget }) => {
      if (currentTarget.open) currentTarget.scrollIntoView({ block: 'nearest' })
    }}>
      <summary className="stay-row">
        <Symbol size={21} aria-hidden />
        {title}
        {status && <span role="status">{status}</span>}
        <CaretRight aria-hidden />
      </summary>
      {children}
    </details>
  )
}

function TransferInfo({ trip }: { trip?: Transfer }) {
  if (!trip || !Object.values(trip).some(Boolean)) return <p>Awaiting transport details</p>
  return (
    <div className="trip">
      {trip.time && <b>{trip.time}</b>}
      {trip.pickup && <p>Pickup · {trip.pickup}</p>}
      {trip.vehicle && <p>Vehicle · {trip.vehicle}</p>}
      {trip.phone ? (
        <a href={'tel:' + trip.phone}>
          <Phone size={16} />
          {trip.driver || 'Driver'} · {trip.phone}
        </a>
      ) : (
        trip.driver && <p>{trip.driver}</p>
      )}
    </div>
  )
}

function HelpForm({
  kind,
  setKind,
  stopName,
  urgent,
  busy,
  send,
  done,
}: {
  kind: RequestKind
  stopName?: string
  urgent: string
  setKind: (type: RequestKind) => void
  busy: boolean
  send: Send
  done: () => void
}) {
  const [note, setNote] = useState('')
  const [pickup, from] = useState('')
  const [destination, to] = useState('')
  const buggy = kind === 'buggy'
  const detailsRequired = ['lost', 'special', 'room'].includes(kind)
  const last = useRef<{ body: string; id: string } | null>(null)
  function stop(label: string, value: string, choose: (v: string) => void, except?: string) {
    return (
      <label>
        {label}
        <select value={value} required onChange={(e) => choose(e.target.value)}>
          <option value="">Select a location</option>
          {buggyPlaces
            .filter((p) => p.name !== except)
            .map((p) => (
              <option key={p.id}>{p.name}</option>
            ))}
        </select>
      </label>
    )
  }
  return (
    <form
      className="guide-card help-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (detailsRequired && !note.trim()) return
        const request = { kind, note: note.trim(), ...(buggy ? { pickup, destination } : {}) }
        const body = JSON.stringify(request)
        if (last.current?.body !== body) last.current = { body, id: crypto.randomUUID() }
        if (await send({ action: 'request', requestId: last.current.id, request })) done()
      }}
    >
      <label>
        How can we help?
        <select value={kind} onChange={(e) => setKind(e.target.value as RequestKind)}>
          {Object.entries(types).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {buggy && (
        <>
          {stopName && (
            <div className="stop-choice">
              <p>{stopName}</p>
              <div className="guide-actions">
                <button
                  type="button"
                  aria-pressed={pickup === stopName}
                  onClick={() => {
                    from(stopName)
                    if (destination === stopName) to('')
                  }}
                >
                  Pick me up here
                </button>
                <button
                  type="button"
                  aria-pressed={destination === stopName}
                  onClick={() => {
                    to(stopName)
                    if (pickup === stopName) from('')
                  }}
                >
                  Take me here
                </button>
              </div>
            </div>
          )}
          {stop('Pickup point', pickup, (v) => {
            from(v)
            if (destination === v) to('')
          })}
          {stop('Destination', destination, to, pickup)}
          <p>Wait for transport to confirm your pickup here.</p>
        </>
      )}
      {kind === 'medical' && (
        <a className="guide-action" href={urgent} aria-label="Call now for urgent medical help">
          <Phone size={18} aria-hidden />
          Call now for urgent help
        </a>
      )}
      <label>
        Note to {requestTypes[kind]}
        {detailsRequired && ' (required)'}
        <textarea
          required={detailsRequired}
          maxLength={300}
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            kind === 'lost'
              ? 'What did you lose and where?'
              : kind === 'room'
                ? 'Tell us what needs correcting'
                : kind === 'special'
                  ? 'What would you like help with?'
                  : 'Add details if needed'
          }
        />
      </label>
      <button className="guide-action" disabled={busy || (detailsRequired && !note.trim())}>
        {busy ? 'Sending…' : 'Send request'}
        <CaretRight size={17} />
      </button>
    </form>
  )
}

export function Stay({
  data,
  send,
  busy,
  room,
  alerts,
  initial,
  buggyStop,
  setup,
  connecting,
}: Props) {
  const { guest, orders, requests = [], settings } = data
  const { stay = {} } = guest
  const [kind, setKind] = useState<RequestKind | undefined>(
    initial === 'help' ? 'special' : initial,
  )
  const [submitted, setSubmitted] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  const previousOffset = useRef(0)
  useLayoutEffect(() => {
    // Switching between a request form and the list is a view change. Restore
    // the position before paint rather than sliding through unrelated cards.
    page.current?.scrollTo({
      top: kind || submitted ? 0 : previousOffset.current,
      behavior: 'instant',
    })
  }, [kind, submitted])
  const ask = (type: RequestKind) => {
    if (!kind) previousOffset.current = page.current?.scrollTop ?? 0
    setKind(type)
    setSubmitted(false)
  }
  const reception = settings?.contacts?.reception ? 'tel:' + settings.contacts.reception : desk
  const phoneList = (
    <div className="stay-contacts">
      {contacts.map((name) => {
        const number = settings?.contacts?.[name]
        const ContactIcon = contactIcons[name]
        if (!number && name !== 'reception') return null
        return (
          <a href={number ? 'tel:' + number : reception} key={name} aria-label={'Call ' + name}>
            <ContactIcon size={20} aria-hidden />
            {name}
          </a>
        )
      })}
    </div>
  )
  const activeRequests = requests.filter((r) => r.status === 'Received' || r.status === 'Confirmed')
  const activeOrders = orders.filter((o) => o.status !== 'Cancelled' && o.status !== 'Delivered')
  const activeCount = activeRequests.length + activeOrders.length
  const activityStatus = activeCount > 1
    ? activeCount + ' active'
    : activeRequests[0]?.status ?? (activeOrders[0] && stageLabel[activeOrders[0].status])
  const activity = (
    <div className="stay-activity">
      {requests.map((r) => (
        <article key={r.id} className="guide-card request-card">
          <small>
            {time.format(r.createdAt)} · {r.team}
          </small>
          <h3>{types[r.kind]}</h3>
          <b role="status" data-status={r.status}>
            {r.status}
          </b>
          <p>{roomLabel(r.room)}</p>
          {r.pickup && (
            <p>
              {r.pickup} → {r.destination}
            </p>
          )}
          {r.note && <p>{r.note}</p>}
          {r.reply && <p className="reply">{r.reply}</p>}
          {r.transport && <TransferInfo trip={r.transport} />}
        </article>
      ))}
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} send={send} busy={busy} />
      ))}
      {!requests.length && !orders.length && (
        <p className="empty-stay">
          {data.roomOnly
            ? 'No requests or orders in this session.'
            : 'No requests or orders yet.'}
        </p>
      )}
    </div>
  )
  const wifi = !data.roomOnly && stay.wifi
  return (
    <div className="guide-page stay-page" ref={page}>
      <header className="guide-head">
        <h1>{kind ? (kind === 'special' ? 'Get help' : types[kind]) : 'My stay'}</h1>
        {kind ? (
          <button aria-label="Back to my stay" onClick={() => setKind(undefined)}>
            <X size={21} />
          </button>
        ) : (
          <button disabled={busy} onClick={() => send({ action: 'logout' })}>
            Sign out
          </button>
        )}
      </header>
      {kind && (
        <>
          <HelpForm
            stopName={buggyStop}
            urgent={settings?.contacts?.medical ? 'tel:' + settings.contacts.medical : reception}
            key={kind}
            kind={kind}
            setKind={ask}
            busy={busy}
            send={send}
            done={() => {
              setKind(undefined)
              setSubmitted(true)
            }}
          />
          {kind !== 'medical' && phoneList}
        </>
      )}
      {submitted && (
        <>
          <h2>My requests &amp; orders</h2>
          {activity}
          <button className="guide-action" onClick={() => setSubmitted(false)}>
            Back to my stay
          </button>
        </>
      )}
      {/* Keep disclosures open when returning from a request form. */}
      <div hidden={!!kind || submitted}>
        <section className="stay-room" aria-live="polite" aria-atomic="true">
          <h2 className="stay-welcome">Welcome to the <em>MaJaNi wedding</em></h2>
          {guest.name && <p className="stay-name">{guest.name}</p>}
          {guest.room ? (
            <button className="room-link" onClick={room}>
              <RoomKey size={20} aria-hidden />
              <strong>{roomLabel(guest.room)}</strong>
              {stay.wing && <span>{stay.wing}</span>}
              <span className="stay-map"><VenuePin size={16} aria-hidden />View on map</span>
            </button>
          ) : (
            <p className="stay-pending"><Clock size={18} aria-hidden /><strong>Room pending</strong><span>Your room will appear here once assigned.</span></p>
          )}
          {guest.room && !!data.sharedWith?.length && (
            <div className="room-shares">
              <h3 id="roommates"><UsersThree size={18} aria-hidden />Shared with</h3>
              <ul aria-labelledby="roommates">
                {data.sharedWith.map((name, index) => <li key={index}>{name}</li>)}
              </ul>
            </div>
          )}
          {(stay.checkout || wifi) && (
            <dl>
              {stay.checkout && <div><dt>Checkout</dt><dd>{stay.checkout}</dd></div>}
              {wifi && <div><dt>Wi-Fi</dt><dd>{wifi}</dd></div>}
            </dl>
          )}
        </section>

        <div className="stay-shortcuts">
          <button onClick={() => ask('housekeeping')}>
            <Housekeeping size={24} aria-hidden />
            Housekeeping
          </button>
          <button onClick={() => ask('buggy')} aria-label="Request a buggy">
            <Car size={24} aria-hidden />
            Buggy
          </button>
          <a href={reception} aria-label="Call reception">
            <Phone size={24} aria-hidden />
            Reception
          </a>
        </div>

        <div className="stay-menus">
          <div className="stay-list">
            <StaySection icon={ServiceBell} title="Room requests">
              <div className="stay-services">
                {otherServices.map((type) => {
                  const Icon = serviceIcons[type]
                  return (
                    <button key={type} onClick={() => ask(type)}>
                      <Icon size={21} aria-hidden />
                      {type === 'room' && !guest.room ? 'Room help' : types[type]}
                    </button>
                  )
                })}
              </div>
            </StaySection>
            <StaySection icon={Phone} title="Call the team">
              {phoneList}
            </StaySection>
            <StaySection icon={Bag} title="Requests &amp; orders" status={activityStatus}>
              {!submitted && activity}
            </StaySection>
            <StaySection icon={Suitcase} title="My transfers">
              {data.roomOnly ? (
                <PrivateDetails data={data} send={send} busy={busy} />
              ) : (
                <>
                  <h3>Arrival</h3>
                  <TransferInfo trip={stay.arrival} />
                  <h3>Departure</h3>
                  <TransferInfo trip={stay.departure} />
                </>
              )}
              <button className="quiet" onClick={() => ask('transfer')}>
                Contact transport <CaretRight size={16} aria-hidden />
              </button>
            </StaySection>
          </div>

          <div className="stay-list">
            <button className="stay-row" aria-haspopup="dialog" onClick={alerts} disabled={connecting}>
              <BellSimple size={21} aria-hidden />
              {connecting ? 'Connecting…' : 'Wedding alerts'}
              <CaretRight aria-hidden />
            </button>
            {setup && (
              <StaySection icon={Sliders} title="App permissions">
                {setup}
              </StaySection>
            )}
          </div>
        </div>
        <button className="stay-medical" onClick={() => ask('medical')}>
          <Medical size={17} aria-hidden /> Medical help
        </button>
      </div>
    </div>
  )
}
