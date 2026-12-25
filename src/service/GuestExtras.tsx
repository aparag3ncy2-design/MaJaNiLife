import { useEffect, useState } from 'react'
import { VenuePin } from '../icons'
import {
  requestTime,
  roomLabel,
  stages,
  stageLabel,
  type GuestSnapshot,
  type Send,
  type Order,
} from './model'
import { time } from './ShopControls'

type Props = { data: GuestSnapshot; send: Send; busy: boolean }

// No second guest credential. Only the requesting device can see private
// information once hospitality has checked the guest in person.
export function PrivateDetails({ data, send, busy }: Props) {
  const requested = data.accessRequestedAt
  const [expired, setExpired] = useState<number>()
  useEffect(() => {
    if (!requested) return
    const timer = setTimeout(() => setExpired(requested), requested + 600_000 - Date.now())
    return () => clearTimeout(timer)
  }, [requested])
  return (
    <section className="guide-card private-details">
      <h2>Private details</h2>
      {requested && requested !== expired ? (
        <p role="status">
          Requested at <strong>{requestTime.format(requested)} IST</strong>. Show this screen to
          hospitality within 10 minutes so they can match the time and approve this device.
        </p>
      ) : (
        <>
          <p>
            For transfers and past activity, ask reception for the hospitality team.
            Tap below when you’re with them. They have 10 minutes to approve this device.
          </p>
          <button
            className="guide-action"
            disabled={busy}
            onClick={() => send({ action: 'requestAccess' })}
          >
            Request access
          </button>
        </>
      )}
    </section>
  )
}

export function OrderCard({ order, send, busy }: { order: Order; send: Send; busy: boolean }) {
  const [confirm, setConfirm] = useState(false)
  const step = stages.findIndex((label) => label === order.status)
  const closed = order.status === 'Cancelled' || order.status === 'Delivered'
  return (
    <article className="rs-order" data-state={order.status}>
      <header>
        <strong>#{order.id.slice(0, 6).toUpperCase()}</strong>
        <time>
          {closed && order.updatedAt
            ? 'Closed · ' + time.format(order.updatedAt)
            : time.format(order.createdAt)} IST
        </time>
      </header>
      <h3 role="status">{stageLabel[order.status]}</h3>
      {order.status === 'Cancelled' && (
        <p>
          {order.cancelReason && <strong>{order.cancelReason} </strong>}You can place a new order
          from the menu.
        </p>
      )}
      {step >= 0 && (
        <div className="rs-progress" aria-hidden>
          {stages.map((s, i) => (
            <i key={s} className={i <= step ? 'done' : ''} />
          ))}
        </div>
      )}
      <p className="rs-location">
        <VenuePin size={17} aria-hidden />
        <span>
          <strong>{order.destination}</strong>
          {order.name && ' · ' + order.name}
        </span>
      </p>
      {!closed && order.scheduledFor && <p>Requested for {time.format(order.scheduledFor)} IST</p>}
      {order.note && <p>{order.note}</p>}
      <ul>
        {order.items.map((item) => (
          <li key={item.id}>
            {item.quantity} × {item.name}
          </li>
        ))}
      </ul>
      {order.status === 'Placed' &&
        (confirm ? (
          <div className="rs-confirm">
            <button onClick={() => setConfirm(false)}>Keep order</button>
            <button
              disabled={busy}
              onClick={() => send({ action: 'status', id: order.id, status: 'Cancelled' })}
            >
              Confirm cancellation
            </button>
          </div>
        ) : (
          <button className="rs-cancel" onClick={() => setConfirm(true)}>
            Cancel order
          </button>
        ))}
    </article>
  )
}
