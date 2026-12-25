import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { CaretRight, Clock, Hanger, VenuePin } from './icons'
import { eventTime, type ResortEvent } from './events'
import { eventArt, FabricFan, type Look } from './Outfits'
import './posters.css'

// Deep colours sampled visually from each invitation for white controls and type.
const colours: Record<string, string> = {
  haldi: '#aa3927',
  sangeet: '#15284b',
  'mahima-baraat': '#a31e58',
  'jay-baraat': '#276981',
  pheras: '#95455b',
  'after-party': '#242874',
  'after-after-party': '#693f84',
}
export function posterTone(id?: string) {
  return (id && colours[id]) || '#153258'
}

export function venueLabel(venue: string) {
  return venue.includes('To be confirmed')
    ? 'Venue to be confirmed'
    : venue.replace(/^(.+) — Starting Point$/, 'Starts at $1')
}

type Props = {
  items: ResortEvent[]
  initial?: string
  live?: string
  choose: (id: string) => void
  details: (id: string) => void
  outfit: (look: Look) => void
}

export function EventPosters({ items, initial, live, choose, details, outfit }: Props) {
  // Unbounded slide keys let the next poster glide into the centre even at the wrap.
  const [index, setIndex] = useState(() => Math.max(0, items.findIndex(e => e.id === initial)))
  const at = (n: number) => ((n % items.length) + items.length) % items.length
  const current = items[at(index)]
  const { word, invitation } = eventArt(current.id)
  const deck = useRef<HTMLDivElement>(null)
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null)
  const suppressClick = useRef(false)
  const [near, setNear] = useState(() => !('IntersectionObserver' in window))
  useEffect(() => {
    if (near) return
    const node = deck.current!
    const obs = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setNear(true)
    }, { root: node.closest('.sheet-content'), rootMargin: '180px 0px' })
    obs.observe(node)
    return () => obs.disconnect()
  }, [near])

  function step(n: number) {
    if (!n || items.length < 2) return
    // Take the shorter path when a guest jumps directly to the last dot.
    if (Math.abs(n) > items.length / 2) n -= Math.sign(n) * items.length
    setIndex(index + n)
    choose(items[at(index + n)].id)
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    const start = gesture.current
    if (!start || start.id !== e.pointerId) return
    const dx = e.clientX - start.x
    if (!start.dragging) {
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(e.clientY - start.y)) return
      start.dragging = true
      e.currentTarget.setPointerCapture(e.pointerId)
      e.currentTarget.dataset.dragging = ''
    }
    const limit = e.currentTarget.clientWidth * 0.62
    e.currentTarget.style.setProperty('--pull', Math.max(-limit, Math.min(limit, dx)) + 'px')
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    const start = gesture.current
    if (!start || start.id !== e.pointerId) return
    gesture.current = null
    delete e.currentTarget.dataset.dragging
    e.currentTarget.style.removeProperty('--pull')
    if (e.type !== 'pointerup' || !start.dragging) return
    suppressClick.current = true
    const dx = e.clientX - start.x
    if (Math.abs(dx) >= 32) step(dx < 0 ? 1 : -1)
  }

  const multiple = items.length > 1
  return (
    <div
      className="poster-stage"
      role="group"
      aria-roledescription="carousel"
      aria-label={current.date.slice(-2) + ' February invitations'}
      style={{ '--poster-colour': posterTone(current.id) } as CSSProperties}
      data-selected={current.id}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        step(e.key === 'ArrowRight' ? 1 : -1)
      }}
    >
      <div className="poster-masthead" aria-hidden="true" key={current.id}>
        <i />{word}<i />
      </div>
      <div
        ref={deck}
        className="poster-deck"
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return
          suppressClick.current = false
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false }
        }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={e => {
          // A touch initially belongs to the button. Its loss of capture
          // bubbles when the deck takes over a horizontal drag.
          if (e.target === e.currentTarget) release(e)
        }}
        onClickCapture={e => {
          if (suppressClick.current && e.detail) {
            e.stopPropagation()
            suppressClick.current = false
          }
        }}
      >
        {(multiple ? [-2, -1, 0, 1, 2] : [0]).map(position => {
          const number = index + position
          const item = items[at(number)]
          return (
            <div
              key={number}
              className="poster-print"
              aria-hidden="true"
              data-poster={item.id}
              data-edge={Math.abs(position) === 2 || undefined}
              data-centre={position === 0 || undefined}
              style={{ '--slot': position } as CSSProperties}
            >
              <div>
                {near && (
                  <img alt="" draggable={false} src={eventArt(item.id).cover} />
                )}
                {live === item.id && <b className="event-live">Happening now</b>}
              </div>
            </div>
          )
        })}
        <button
          className="poster-view"
          aria-haspopup="dialog"
          aria-label={'Open ' + current.title}
          aria-description={live === current.id ? 'Happening now' : undefined}
          onClick={() => details(current.id)}
        />
        {multiple && ([-1, 1] as const).map(dir => (
          <button
            className="poster-step"
            key={dir}
            data-dir={dir}
            aria-label={dir < 0 ? 'Previous invitation' : 'Next invitation'}
            onClick={() => step(dir)}
          >
            <span><CaretRight size={20} /></span>
          </button>
        ))}
      </div>
      <div className="poster-caption" aria-live="polite" aria-atomic="true">
        <button className="poster-about" aria-haspopup="dialog" onClick={() => details(current.id)}>
          <span key={current.id}>
            <strong>{current.title}</strong>
            <span><Clock size={15}/>{eventTime(current)}</span>
            <span><VenuePin size={16}/>{venueLabel(current.venue)}</span>
          </span>
        </button>
      </div>
      <div className="poster-actions">
        <button className="poster-details" aria-haspopup="dialog" onClick={() => details(current.id)}>
          Event details <CaretRight size={16} />
        </button>
        {invitation && (
          <button className="poster-dress" aria-haspopup="dialog" onClick={() => outfit(invitation)}>
            {current.invitationChanged ? <Hanger size={18} /> : <FabricFan look={invitation} />}
            Dress code
          </button>
        )}
      </div>
      {multiple && (
        <div className="poster-dots" role="group" aria-label="Select invitation">
          {items.map((item, n) => (
            <button
              key={item.id}
              aria-label={'Show ' + item.title}
              aria-pressed={at(index) === n}
              onClick={() => step(n - at(index))}
            />
          ))}
        </div>
      )}
    </div>
  )
}
