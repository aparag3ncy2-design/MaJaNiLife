import { useEffect, useState, useLayoutEffect, useRef, type RefObject } from 'react'
import { CalendarPlus, Clock, RoomKey } from '../icons'
import { martHours } from '../guide'
import { isRoomNumber } from './room.mjs'
import { roomLabel, type Guest, type Product } from './model'
import type { Settings } from './weddingModel'
import { Sheet, Photo, ProductDescription, Quantity, time, type CartActions } from './ShopControls'

function useExpired(when?: number) {
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!when || when <= Date.now()) return
    const timer = window.setTimeout(() => refresh(Date.now()), when - Date.now() + 1)
    return () => window.clearTimeout(timer)
  }, [when])
  return !!when && when <= Date.now()
}

// Epoch boundaries are also half-hour boundaries in Udaipur. Format in IST
// even if a visitor's phone still uses their home time zone.
function Schedule({
  value,
  settings,
  save,
  close,
}: {
  value?: number
  settings?: Settings
  save: (when?: number) => void
  close: () => void
}) {
  const [selected, setSelected] = useState(value)
  const times = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const pane = times.current!
    const choice = pane.querySelector('input:checked')?.parentElement
    if (choice && choice.offsetTop + choice.offsetHeight > pane.clientHeight)
      pane.scrollTo({
        top: choice.offsetTop - (pane.clientHeight - choice.offsetHeight) / 2,
        behavior: 'instant',
      })
  }, [])
  const expired = useExpired(selected)
  const now = Date.now()
  const halfHour = 30 * 60 * 1000
  const first = (Math.floor(now / halfHour) + 1) * halfHour
  const hours = martHours(settings, now)
  const slots = Array.from({ length: 48 }, (_, i) => first + i * halfHour).filter(
    (when) => !martHours(settings, when).closed,
  )
  const unavailable = expired || martHours(settings, selected ?? now).closed
  return (
    <Sheet title="Schedule delivery" close={close}>
      <p>{hours.label}</p>
      <p>Choose a time in Udaipur (IST). The team will confirm availability.</p>
      {hours.closed && (
        <p role="status">
          {slots.length
            ? 'Next available time · ' + time.format(slots[0]) + ' IST'
            : 'No delivery times are available in the next 24 hours.'}
        </p>
      )}
      {selected && unavailable && <p role="status">Choose another delivery time.</p>}
      <div className="shop-slots" ref={times}>
        {[...(hours.closed ? [] : [undefined]), ...slots].map((slot) => (
          <label key={slot || 'now'}>
            <input
              type="radio"
              name="slot"
              checked={selected === slot}
              onChange={() => setSelected(slot)}
            />
            {slot ? time.format(slot) : 'As soon as possible'}
          </label>
        ))}
      </div>
      <button className="shop-cta" disabled={unavailable} onClick={() => save(selected)}>
        Confirm time
      </button>
    </Sheet>
  )
}

type Options = { note: string; scheduledFor?: number }
export const defaults: Options = { note: '' }
type Props = {
  position: RefObject<{ cart: number }>
  closed: boolean
  settings?: Settings
  guest?: Guest
  roomOnly?: boolean
  signIn: () => void
  wrongRoom: () => void
  cart: CartActions
  products: Product[]
  options: Options
  change: (value: Partial<Options>) => void
  back: () => void
  place: () => void
  busy: boolean
}
export function Cart({
  position,
  closed,
  settings,
  guest,
  roomOnly,
  signIn,
  wrongRoom,
  cart,
  products,
  options,
  change,
  back,
  place,
  busy,
}: Props) {
  const [schedule, setSchedule] = useState(false)
  // A live refresh can change the assignment while the cart is open.
  const [reviewedRoom, setReviewedRoom] = useState(guest?.room)
  const assigned = !!guest && isRoomNumber(guest.room)
  const roomChanged = assigned && reviewedRoom !== guest.room
  const missingName = !!guest && !roomOnly && !guest.name.trim()
  const { count, lines, update } = cart
  const { scheduledFor, note } = options
  const find = (id: string) => products.find((p) => p.id === id)
  const stale = lines.some((l) => find(l.id)?.name !== l.name)
  const expired = useExpired(scheduledFor)
  const viewport = useRef<HTMLDivElement>(null)
  const empty = !count
  useLayoutEffect(() => {
    const stored = position.current
    const pane = viewport.current
    if (!pane) {
      stored.cart = 0
      return
    }
    if (stored.cart) pane.scrollTop = stored.cart
    return () => {
      stored.cart = Math.max(0, pane.scrollTop)
    }
  }, [position, empty])
  if (empty)
    return (
      <div className="rs-empty shop-empty">
        <h3>Your cart is empty</h3>
        <button className="shop-cta" onClick={back}>
          Add More Items
        </button>
      </div>
    )
  return (
    <>
      <div className="rs-scroll shop-cart" ref={viewport}>
        <fieldset disabled={busy}>
          <section className="shop-card">
            <div className="shop-delivering">
              <span className="shop-time">
                <Clock size={22} aria-hidden />
              </span>
              <div>
                <h3>{scheduledFor ? 'Scheduled request' : 'Room delivery'}</h3>
                <p>
                  {count} {count === 1 ? 'item' : 'items'}
                  {scheduledFor ? ' · ' + time.format(scheduledFor) + ' IST' : ''}
                </p>
              </div>
              <button
                className="shop-calendar"
                disabled={settings?.martPaused}
                onClick={() => setSchedule(true)}
              >
                <CalendarPlus size={18} aria-hidden />
                {scheduledFor ? 'Change time' : 'Schedule'}
              </button>
            </div>
            {lines.map((line) => {
              const item = find(line.id)
              return (
                <div className="rs-line" key={line.id}>
                  <span className="shop-thumb">
                    <Photo product={item} />
                  </span>
                  <div>
                    <strong>{line.name}</strong>
                    <ProductDescription item={item} />
                  </div>
                  {!item || item.name !== line.name ? (
                    <div className="shop-change">
                      {item && (
                        <button onClick={() => update({ ...line, name: item.name })}>
                          Accept change to {item.name}
                        </button>
                      )}
                      <button onClick={() => update({ ...line, quantity: 0 })}>
                        {item ? 'Remove' : 'Unavailable · Remove'}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <Quantity item={item} cart={cart} />
                    </div>
                  )}
                </div>
              )
            })}
            <button className="shop-more" onClick={back} aria-label="Add More Items">
              Forgot something? <b>Add More Items</b>
            </button>
          </section>
          <section className="shop-card shop-note">
            <label>
              Order note <span>Optional</span>
              <textarea
                value={note}
                rows={2}
                placeholder="Item preferences, e.g. no ice"
                maxLength={180}
                onChange={(e) => change({ note: e.target.value })}
              />
            </label>
          </section>
        </fieldset>
      </div>
      <footer className="rs-checkout">
        {guest && (
          <div className="shop-recipient">
            <RoomKey size={23} aria-hidden />
            <div>
              <strong>{assigned ? roomLabel(guest.room) : 'Room pending'}</strong>
              <span>
                {guest.name.trim() || (roomOnly ? 'Room delivery' : 'Guest name pending')}
              </span>
            </div>
            <button
              className="wrong-room"
              aria-label="Wrong room? Contact hospitality"
              onClick={wrongRoom}
              disabled={busy}
            >
              {assigned && !missingName ? 'Wrong room?' : 'Get help'}
            </button>
          </div>
        )}
        {stale && <p role="status">An item changed. Review your cart.</p>}
        {cart.limit && <p role="status">{cart.limit}. Remove extras to check out.</p>}
        {expired && !settings?.martPaused && (
          <button className="shop-warning" onClick={() => setSchedule(true)}>
            That time has passed. Choose another time.
          </button>
        )}
        {roomChanged && <p role="status">Your room has changed. Check the new number above.</p>}
        <button
          className="shop-cta"
          disabled={
            (!!guest && (!assigned || missingName)) ||
            settings?.martPaused ||
            busy ||
            !!cart.limit ||
            stale ||
            expired
          }
          onClick={
            closed
              ? () => setSchedule(true)
              : !guest
                ? signIn
                : roomChanged
                  ? () => setReviewedRoom(guest.room)
                  : place
          }
        >
          {missingName
            ? 'Awaiting guest name'
            : guest && !assigned
              ? 'Awaiting room assignment'
              : settings?.martPaused
                ? 'Delivery paused'
                : closed
                  ? 'Choose an available time'
                  : !guest
                    ? 'Sign in to order'
                    : busy
                      ? 'Sending…'
                      : roomChanged
                        ? 'Confirm room'
                        : 'Place order'}
        </button>
      </footer>
      {schedule && (
        <Schedule
          value={scheduledFor}
          settings={settings}
          close={() => setSchedule(false)}
          save={(value) => {
            change({ scheduledFor: value })
            setSchedule(false)
          }}
        />
      )}
    </>
  )
}
