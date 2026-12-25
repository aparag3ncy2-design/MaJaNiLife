import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { CaretRight, Hanger, line } from './icons'
import { eventTime, type ResortEvent } from './events'
import './outfits.css'

const invitations = [
  'haldi',
  'sangeet',
  'mahima-baraat',
  'jay-baraat',
  'pheras',
  'after-party',
  'after-after-party',
] as const
type Invitation = (typeof invitations)[number]
export type Look = Invitation | 'linen'

// Keep the supplementary suggestions for meals and breaks. The invitation
// itself and the corresponding schedule entry provide each event's dress code.
export const palettes: Record<Look, Record<string, string>> = {
  haldi: { Marigold: '#ffb522', Coral: '#ed6444', Fuchsia: '#ca2761' },
  sangeet: { Sapphire: '#183664', Silver: '#bdc8dc', Midnight: '#161c35' },
  'mahima-baraat': { Saffron: '#ff962e', Fuchsia: '#e42c71', Marigold: '#ffcf47' },
  'jay-baraat': { Sky: '#a4cceb', Peach: '#ffab83', Gold: '#f0bf56' },
  pheras: { Rose: '#cb707d', Champagne: '#e4c38d', Emerald: '#126358' },
  'after-party': { Denim: '#486fc3', White: '#fff', Silver: '#becde6' },
  'after-after-party': { Lavender: '#c3a6ec', Blush: '#ffd2dc', Blue: '#4582be' },
  linen: { Sky: '#96b4d6', Ivory: '#f6eddb', Sage: '#9aa992' },
}

export function FabricFan({ look }: { look: Look }) {
  return (
    <span className="event-swatches" aria-hidden="true">
      {Object.values(palettes[look]).map((color) => (
        <i key={color} className="fabric" style={{ backgroundColor: color }} />
      ))}
    </span>
  )
}

type EventCard = { word?: string; look?: Look; cover?: string }
const eventCards: Record<string, EventCard> = {
  haldi: { word: 'Haldi' },
  'mexican-lunch': { look: 'haldi' },
  'getting-ready': { look: 'sangeet' },
  sangeet: { word: 'Sangeet' },
  dinner: { look: 'sangeet' },
  breakfast: { look: 'linen' },
  'mahima-baraat': { word: 'Baraat' },
  'jay-baraat': { word: 'Baraat' },
  lunch: { look: 'pheras' },
  welcome: { look: 'pheras' },
  varmala: { look: 'pheras' },
  pheras: { word: 'Pheras' },
  'wedding-dinner': { look: 'pheras' },
  'after-party': { word: 'After-party' },
  'after-after-party': { word: 'Nightwear' },
  checkout: { word: 'Checkout', look: 'linen', cover: '/itinerary/checkout.webp' },
  'farewell-breakfast': { look: 'linen' },
}

export function eventArt(id: string): EventCard & { invitation?: Invitation } {
  if (!Object.hasOwn(eventCards, id)) return {}
  const invitation = invitations.find((key) => key === id)
  return invitation
    ? {
        ...eventCards[id],
        invitation,
        look: invitation,
        cover: '/wardrobe/' + id + '-preview.webp',
      }
    : eventCards[id]
}

const ZoomIn = line('M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0ZM6.5 10.5h8m-4-4v8')
const ZoomOut = line('M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0ZM6.5 10.5h8')
interface WardrobePage {
  id: Look
  title: string
  when: string
  tip?: string
  thumb?: string
  updated?: boolean
  wardrobeUrl?: string
}

const linen: WardrobePage = {
  id: 'linen',
  title: 'Resort mornings',
  when: '16 & 17 Feb · Breakfast & departures',
  tip: 'A cotton dress or a linen shirt with relaxed trousers travels well.',
}

function StyleGuide({
  look,
  enlarge,
  onError,
}: {
  look: WardrobePage
  enlarge: () => void
  onError: () => void
}) {
  const [theme, ...details] = look.tip?.split(' · ') ?? []
  const palette = Object.entries(palettes[look.id])
  return (
    <article
      className="look-board"
      style={{ '--look-tone': look.updated ? '#91aed4' : palette[0][1] } as CSSProperties}
    >
      <h3>{look.title}</h3>
      <p className={look.updated ? 'look-update' : 'look-when'}>
        {look.updated && <strong>Updated · </strong>}{look.when}
      </p>
      <button className="look-illustration" aria-label={'Enlarge ' + look.title} onClick={enlarge}>
        <img
          src={'/wardrobe/' + look.id + '.webp'}
          draggable={false}
          alt=""
          onError={onError}
        />
      </button>
      <div className="look-advice">
        {theme && <strong>{theme}</strong>}
        {details.length > 0 && <p>{details.join(' · ')}</p>}
        {look.wardrobeUrl?.startsWith('https://') && (
          <a href={look.wardrobeUrl} rel="noopener noreferrer" target="_blank">
            Open wardrobe guide <CaretRight size={14} aria-hidden />
          </a>
        )}
      </div>
      {!look.updated && (
        <ul className="look-palette" aria-label="Suggested colours">
          {palette.map(([name, color]) => (
            <li key={name}>
              <i className="fabric" style={{ backgroundColor: color }} />
              {name}
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

export function Outfits({
  initial,
  events,
  back,
}: {
  initial: Look
  events: ResortEvent[]
  back: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const [selected, setSelected] = useState<Look>(initial)
  const [invitation, setInvitation] = useState(false)
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null)
  const [failed, setFailed] = useState<string>()
  const pages = invitations.flatMap<WardrobePage>((id) => {
    const event = events.find((e) => e.id === id)
    return event
      ? [
          {
            id,
            title: event.title,
            when: event.date.slice(-2) + ' Feb · ' + eventTime(event),
            tip: event.dressCode,
            thumb: '/wardrobe/' + id + '-thumb.webp',
            updated: event.invitationChanged,
            wardrobeUrl: event.wardrobeUrl,
          },
        ]
      : []
  })
  // Resort mornings is a separate suggestion for breakfast and checkout.
  const looks = initial === 'linen' || !pages.length ? [...pages, linen] : pages
  const index = Math.max(
    0,
    looks.findIndex(({ id }) => id === selected),
  )
  const look = looks[index]
  const poster = look.id !== 'linen' && look.id !== failed
  const label = [look.title, look.when, look.tip].join('. ')
  const Zoom = zoom ? ZoomOut : ZoomIn
  const showInvitation = invitation || !!zoom
  const toggleZoom = () => setZoom(zoom ? null : { x: 0.5, y: 0.5 })

  function imageFailed() {
    setFailed(look.id)
    setZoom(null)
  }

  function choose(i: number) {
    setZoom(null)
    setFailed(undefined)
    setSelected(looks[(i + looks.length) % looks.length].id)
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.focus({ preventScroll: true })
    return () => el.close()
  }, [])
  useLayoutEffect(() => {
    dialog.current?.querySelector('.look-tab[aria-pressed=true]')?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'instant',
    })
  }, [index])
  useLayoutEffect(() => {
    const pane = stage.current!
    // Put the tapped part of the illustration or printed dress code in view.
    pane.scrollLeft = zoom ? pane.scrollWidth * zoom.x - pane.clientWidth / 2 : 0
    pane.scrollTop = zoom ? pane.scrollHeight * zoom.y - pane.clientHeight / 2 : 0
  }, [index, zoom, invitation, failed])

  return (
    <dialog
      className="lookbook"
      aria-label="Outfit ideas"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (zoom) setZoom(null)
        else back()
      }}
      onKeyDown={(e) => {
        if (!zoom && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault()
          choose(index + (e.key === 'ArrowLeft' ? -1 : 1))
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) back()
      }}
    >
      <div className="look-layout">
        <div className="look-top">
          <button className="round" aria-label="Back to itinerary" onClick={back}>
            <CaretRight />
          </button>
          {poster ? (
            <div className="look-modes" role="group" aria-label="Preview">
              <button aria-pressed={!showInvitation} onClick={() => {
                setInvitation(false)
                setZoom(null)
              }}>
                Style guide
              </button>
              <button aria-pressed={showInvitation} onClick={() => {
                setInvitation(true)
                setZoom(null)
              }}>
                Invitation
              </button>
            </div>
          ) : <h2>Outfit ideas</h2>}
          {poster && (
            <button
              className="round"
              aria-label={zoom ? 'Fit invitation' : 'Zoom in'}
              onClick={toggleZoom}
            >
              <Zoom size={21} />
            </button>
          )}
        </div>
        <div className="look-view" aria-live="polite" aria-atomic>
          <div
            className="look-stage"
            ref={stage}
            onTouchStart={(e) => {
              const t = e.touches[0]
              touch.current =
                !zoom && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
            }}
            onTouchCancel={() => {
              touch.current = null
            }}
            onTouchEnd={(e) => {
              const start = touch.current
              touch.current = null
              if (!start) return
              const end = e.changedTouches[0]
              const dx = end.clientX - start.x
              if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(end.clientY - start.y) * 1.6) {
                choose(index + (dx < 0 ? 1 : -1))
              }
            }}
          >
            {poster && !showInvitation ? (
              <StyleGuide key={look.id} look={look} enlarge={toggleZoom} onError={imageFailed} />
            ) : poster ? (
              <button
                className="look-page"
                aria-pressed={!!zoom}
                aria-label={'Enlarge ' + look.title}
                aria-describedby="look-description"
                style={{ backgroundImage: 'url(' + look.thumb + ')' }}
                onClick={(e) => {
                  if (zoom) return setZoom(null)
                  const box = e.currentTarget.getBoundingClientRect()
                  setZoom(
                    e.detail
                      ? {
                          x: (e.clientX - box.left) / box.width,
                          y: (e.clientY - box.top) / box.height,
                        }
                      : { x: 0.5, y: 0.5 },
                  )
                }}
              >
                <img
                  key={look.id}
                  id="look-description"
                  src={'/wardrobe/' + look.id + '.webp'}
                  width="1080"
                  height="1920"
                  draggable={false}
                  alt={label}
                  onError={imageFailed}
                />
              </button>
            ) : (
              <div className="look-note">
                {look.thumb && <img src={look.thumb} alt="" />}
                <small>{look.when}</small>
                <h3>{look.title}</h3>
                <p>{look.tip}</p>
                {look.id !== 'linen' && (
                  <button onClick={() => setFailed(undefined)}>Retry image</button>
                )}
              </div>
            )}
          </div>
          {poster && showInvitation && look.updated && (
            <p className="look-update">
              <strong>Updated details</strong> · {look.when} · {look.tip}
            </p>
          )}
        </div>
        <div className="look-tabs" role="group" aria-label="Choose an occasion">
          {looks.map(({ id, title, thumb, when }, i) => (
            <button
              className="look-tab"
              key={id}
              aria-pressed={i === index}
              aria-label={title}
              onClick={() => choose(i)}
            >
              {thumb ? <img src={thumb} alt="" draggable={false} /> : <Hanger size={24} aria-hidden />}
              <span>
                {title}
                <small>{when}</small>
              </span>
            </button>
          ))}
        </div>
      </div>
    </dialog>
  )
}
