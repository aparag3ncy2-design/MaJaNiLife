import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  BookmarkSimple,
  ForkKnife,
  landmarkIcons,
  MagnifyingGlass,
  Phone,
  Play,
  VenuePin,
  X,
} from './icons'
import { categories, desk, parkingOptions, places, type Place, type Category } from './places'
import type { ResortEvent } from './events'
import { VenueIcon } from './Wayfinding'
import './discover.css'

export function Sheet({
  title,
  children,
  close,
  toast,
  cover,
  fromPoster,
  wedding,
}: {
  title: string
  children: ReactNode
  close: () => void
  toast: ReactNode
  cover?: string
  fromPoster?: boolean
  wedding?: { reminders: ReactNode; sections: ReactNode; tone?: string }
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const y = useRef<number | null>(null)
  function slide(delta: number | null) {
    const sheet = ref.current?.querySelector<HTMLElement>('.sheet')
    if (!sheet || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    sheet.style.transition = delta === null ? 'transform .32s var(--spring)' : 'none'
    sheet.style.transform =
      delta === null ? '' : 'translateY(' + Math.max(-5, delta < 0 ? delta * 0.09 : delta) + 'px)'
  }
  useLayoutEffect(() => {
    const el = ref.current!
    if (wedding) return
    el.showModal()
    const focus =
      el.querySelector<HTMLElement>('[data-search-focus]') ??
      el.querySelector<HTMLElement>('#panel-title')
    focus?.focus({ preventScroll: true })
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      open={wedding ? true : undefined}
      className={wedding ? 'planner tab-panel' : fromPoster ? 'poster-dialog' : undefined}
      data-showcase={!!wedding?.tone || undefined}
      style={wedding?.tone ? { '--showcase': wedding.tone } as CSSProperties : undefined}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className={cover ? 'sheet photo-sheet' : 'sheet'}>
        <header
          onPointerDown={(e) => {
            if ((e.target as Element).closest('button')) return
            y.current = e.clientY
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (y.current !== null) slide(e.clientY - y.current)
          }}
          onPointerCancel={() => {
            slide(null)
            y.current = null
          }}
          onPointerUp={(e) => {
            if (y.current !== null && e.clientY - y.current > 55) close()
            else slide(null)
            y.current = null
          }}
        >
          {cover && <img className="sheet-cover" src={cover} alt="" />}
          {wedding?.reminders}
          <div className="panel-heading">
            <h2 id={wedding ? 'planner-title' : 'panel-title'} tabIndex={-1}>
              {title}
            </h2>
            {wedding?.sections}
          </div>
          <button className="soft round" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <div className="sheet-content">{children}</div>
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </dialog>
  )
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
const aliases: Record<string, string> = {
  parkingOne: 'P1 car parking 1',
  parkingTwo: 'P2 car parking 2',
  parkingThree: 'P3 car parking 3 ChargeZone EV electric vehicle charging',
  busParking: 'buses coach parking',
  golfCarts: 'buggy parking golf carts',
  fitness: 'Fitness Center',
  tanatan: 'restaurant',
  reception: 'lobby front desk hotel reception',
  blockA: 'wing a first fountain',
  blockB: 'wing b second fountain',
  oyster: 'oyester board room',
  imperial: 'banquet wedding hall',
  games: 'kids play zone games zone',
  lawn: 'aravalli lawns entrance aravali lawns entrance aravali garden',
  garden: 'santorini gardens fountain',
  amphitheatre: 'amphitheater outdoor seating',
  amangiri: 'upper amangiri garden cottage upper garden amangiri bagh',
  butterfly: 'butterfly gardens',
  necklace: 'necklace gardens circular lawn poolside cottages',
  radda: 'aradda club',
  pool: 'poolside',
  amritam: 'amritam restaurant first floor',
}

const categoryIcons = {
  All: () => (
    <svg className="guide-icon" viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </svg>
  ),
  Saved: BookmarkSimple,
  Dining: ForkKnife,
  Halls: landmarkIcons.imperial,
  Gardens: landmarkIcons.garden,
  Leisure: landmarkIcons.pool,
  Stay: landmarkIcons.rooms,
  Essentials: landmarkIcons.reception,
}

// Default to the map stop. Alternate angles distinguish venues in the same building.
const nearbyView: Record<string, string> = {
  ...Object.fromEntries(parkingOptions.map(({ id }) => [id, 'parking'])),
  tanatan: 'reception-side',
  radda: 'reception-night',
  amritam: 'entrance',
  lawn: 'lawn',
  garden: 'fountain',
  majestic: 'hall-front',
  emerald: 'wing',
  pearl: 'reception-night',
  amangiri: 'garden-walk',
  butterfly: 'courtyard',
  fitness: 'wing',
  games: 'balcony',
}

export function Directory({
  select,
  saved,
  toggle,
  events,
}: {
  select: (place: Place) => void
  saved: string[]
  toggle: (place: Place) => void
  events: ResortEvent[]
}) {
  const [q, query] = useState('')
  const [category, setCategory] = useState<Category>('All')
  const filters = useRef<HTMLDivElement>(null)
  // Start each new result set at the top without disturbing the horizontal rail.
  useLayoutEffect(() => {
    filters.current?.closest('.sheet-content')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [category, q])
  const text = normalize(q)
  // Search the current itinerary so an announced venue change moves its result too.
  const occasions = new Map<string, string>()
  if (text) {
    for (const item of events) {
      if (!item.placeId || occasions.has(item.placeId)) continue
      const names = [item.title, item.description, item.venue]
      if (names.some((name) => normalize(name).includes(text)))
        occasions.set(item.placeId, item.title)
    }
  }
  const list = places.filter((p) => {
    const matches =
      category === 'Saved' ? saved.includes(p.id) : category === 'All' || category === p.category
    if (!matches || !text) return matches
    return (
      occasions.has(p.id) ||
      [p.name, p.area, p.category, p.about, p.id, aliases[p.id] ?? ''].some((field) =>
        normalize(field).includes(text),
      )
    )
  })
  // Put the actual destination ahead of venues mentioning it in directions.
  if (text) {
    const rank = (p: Place) => {
      const name = normalize(p.name)
      if (name === text) return 0
      if (name.includes(text) || normalize(aliases[p.id] ?? '').includes(text)) return 1
      return 2
    }
    list.sort((a, b) => rank(a) - rank(b))
  }
  const emptySaved = category === 'Saved' && saved.length === 0
  return (
    <div className="directory">
      <div className="place-filters">
        <div className="field">
          <MagnifyingGlass size={20} aria-hidden />
          <input
            data-search-focus
            aria-label="Search places"
            placeholder="Search venues and events"
            enterKeyHint="search"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          {q && (
            <button aria-label="Clear search" onClick={() => query('')}>
              <X />
            </button>
          )}
        </div>
        <div className="categories" role="group" aria-label="Filter places" ref={filters}>
          {categories.map((c) => {
            const CategoryIcon = categoryIcons[c]
            return (
              <button
                key={c}
                aria-pressed={category === c}
                onClick={(event) => {
                  setCategory(c)
                  // Move only the horizontal strip, never the surrounding sheet.
                  const rail = filters.current!
                  const button = event.currentTarget.getBoundingClientRect()
                  const bounds = rail.getBoundingClientRect()
                  const left = button.left - bounds.left - 14
                  const right = button.right - bounds.right + 14
                  if (left < 0 || right > 0) rail.scrollBy({ left: left < 0 ? left : right })
                }}
              >
                <span>
                  <CategoryIcon size={20} aria-hidden />
                </span>
                {c}
              </button>
            )
          })}
        </div>
      </div>
      {list.map((p) => (
        <div className="result" key={p.id}>
          <button className="item" onClick={() => select(p)}>
            <img
              src={'/guide/' + (nearbyView[p.id] ?? p.stop) + '.webp'}
              width="50"
              height="50"
              loading="lazy"
              alt=""
            />
            <span>
              {p.name}
              <small>
                <VenueIcon place={p} size={15} />
                {occasions.get(p.id) ?? p.area}
              </small>
            </span>
          </button>
          <button
            className="like"
            aria-label={'Save ' + p.name}
            aria-pressed={saved.includes(p.id)}
            onClick={() => toggle(p)}
          >
            <BookmarkSimple weight={saved.includes(p.id) ? 'fill' : 'regular'} />
          </button>
        </div>
      ))}
      {!list.length && (
        <div className="empty">
          {emptySaved ? (
            <>
              <BookmarkSimple size={36} />
              <h3>No saved places yet</h3>
              <p>Tap a bookmark to save a place here.</p>
            </>
          ) : (
            <>
              <h3>No matching places</h3>
              {/\d{3}/.test(q) && <p>Choose Room Number on the map to find a room by number.</p>}
            </>
          )}
          <button
            className="primary"
            onClick={() => {
              query('')
              setCategory('All')
              filters.current?.scrollTo(0, 0)
            }}
          >
            {emptySaved ? 'Explore the resort' : 'Show all places'}
          </button>
        </div>
      )}
      <a className="text-action" href={desk}>
        <Phone /> Call reception
      </a>
    </div>
  )
}

const films = [
  { id: 'IY8sZW0ljGg', title: 'Architect’s tour', view: 'aerial' },
  { id: 'TjjoulK-07I', title: 'Guest walkthrough', view: 'evening' },
]

export function Tour() {
  const [film, setFilm] = useState('')
  return (
    <div className="resort-tour">
      {film && (
        <div className="player">
          <iframe
            title="Resort tour"
            src={
              'https://www.youtube-nocookie.com/embed/' + film + '?autoplay=1&mute=1&playsinline=1'
            }
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
          <a
            href={'https://www.youtube.com/watch?v=' + film}
            target="_blank"
            rel="noreferrer"
            aria-description="Opens in a new tab"
          >
            Open on YouTube
          </a>
          <button aria-label="Close video" onClick={() => setFilm('')}>
            <X size={18} />
          </button>
        </div>
      )}
      <div className="film-choices">
        {films.map(({ id, title, view }) => (
          <button
            key={id}
            aria-label={id === films[0].id ? 'Play resort film · ' + title : title}
            aria-pressed={film === id}
            onClick={() => setFilm(id)}
          >
            <span>
              <img
                src={'/guide/' + view + '.webp'}
                width="132"
                height="132"
                loading="lazy"
                alt=""
              />
              <Play size={23} weight="fill" aria-hidden />
            </span>
            {title}
          </button>
        ))}
      </div>
      <a
        className="tour-gallery"
        aria-description="Opens in a new tab"
        href="https://www.rameehotels.com/ramee-royal-resort-spa-balicha-udaipur-hotels/gallery"
        target="_blank"
        rel="noreferrer"
      >
        <svg className="guide-icon" viewBox="0 0 24 24" aria-hidden>
          <rect x="2.5" y="4" width="19" height="16" rx="3" />
          <path d="m3 17 4.5-4.5 4 4 5.5-6 4 4" />
          <circle cx="10.5" cy="9" r="1.5" />
        </svg>
        Official photo gallery
      </a>
      <address aria-label="Resort information">
        <p>
          <VenuePin size={20} aria-hidden />
          Near IIM, Udaipur–Ahmedabad Highway, Balicha, Udaipur, Rajasthan 313002
        </p>
        <a href={desk}>
          <Phone size={20} aria-hidden /> +91 294 266 9001
        </a>
      </address>
      <p className="note">Map pins are approximate. Films play on YouTube.</p>
    </div>
  )
}
