import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Bag, CalendarDays, Download, Complete, House, MapIcon, RoomKey, Compass } from './icons'
import { buggy as Buggy } from './MapIcons'
import { isMapSaved, saveMap } from './offline'
import type { Page } from './guide'

const tabs = [
  ['home', 'Home', House],
  ['events', 'Events', CalendarDays],
  ['map', 'Explore', Compass],
  ['mart', 'MJ Mart', Bag],
  ['stay', 'My Stay', RoomKey],
] as const

type Navigation = { page: Page; go: (next: Page) => void }
// A second tap returns the current list to its start, preserving any filters,
// forms and basket. The map continues to handle its own navigation.
function returnToTop() {
  const firstDay = document.querySelector<HTMLButtonElement>('.planner .date-options button')
  if (firstDay) {
    firstDay.click()
    return
  }
  const pane = document.querySelector(
    '.guide-page, .planner .sheet-content, .shop-list, .rs-scroll, .rs-login',
  )
  pane?.scrollTo({
    top: 0,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

// The selector moves independently of the pages. The old recess closes as
// the disc takes off, then the destination opens just before it touches down.
function DockSurface({ index }: { index: number }) {
  const cutout = useId()
  const disc = useRef<HTMLSpanElement>(null)
  const previous = useRef(index)
  const Icon = tabs[index][2]

  useLayoutEffect(() => {
    const node = disc.current
    if (previous.current === index || !node) return
    previous.current = index
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // On a quick reversal continue from the current height, without snapping
    // the disc back into the bar. Horizontal travel retargets via CSS.
    const start = getComputedStyle(node).transform
    node.getAnimations().forEach(animation => animation.cancel())
    node.animate([
      { transform: start, easing: 'cubic-bezier(.16,.74,.47,1)' },
      { transform: 'translateY(-115%) scale(.97,1.03)', offset: .42, easing: 'cubic-bezier(.58,0,.91,.58)' },
      { transform: 'translateY(3%) scale(1.06,.94)', offset: .83, easing: 'ease-out' },
      { transform: 'translateY(-5%)', offset: .91 },
      { transform: 'translateY(0)' },
    ], { duration: 560 })
    node.firstElementChild?.animate([
      { opacity: 0, transform: 'translateY(75%) scale(.72)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { delay: 380, duration: 154, fill: 'backwards', easing: 'ease-out' })
  }, [index])

  return (
    <>
      <svg className="dock-bar" viewBox="0 0 500 100" preserveAspectRatio="none" aria-hidden>
        <defs>
          <mask id={cutout}>
            <rect width="500" height="100" fill="white" />
            {tabs.map(([id], i) => (
              <g key={id} transform={`translate(${50 + i * 100} 0) scale(${i === tabs.length - 1 ? -1 : 1} 1)`}>
                <path className="dock-notch" data-open={index === i}
                  d={i === 0 || i === tabs.length - 1
                    ? 'M-50 0 V42 C-50 10 -43 6 -34 28 C-26 48 -19 60 0 60 C47 60 27 0 65 0Z'
                    : 'M-65 0 C-27 0 -47 60 0 60 S27 0 65 0Z'}
                  fill="black" />
              </g>
            ))}
          </mask>
        </defs>
        <rect width="500" height="100" fill="currentColor" mask={`url(#${cutout})`} />
      </svg>
      <span className="dock-flight" aria-hidden style={{ transform: `translateX(${(index - 2) * 20}%)` }}>
        <span className="dock-disc" ref={disc}>
          <Icon key={index} size={24} />
        </span>
      </span>
    </>
  )
}

export function Dock({ page, go, unread }: Navigation & { unread?: boolean }) {
  const selected =
    page === 'invite'
      ? 'home'
      : page === 'meals'
        ? 'events'
        : ['help', 'buggy', 'medical', 'room'].includes(page)
          ? 'stay'
          : page
  const index = tabs.findIndex(([id]) => id === selected)
  return (
    <nav className="wedding-dock" aria-label="Wedding guide">
      <DockSurface index={index} />
      {tabs.map(([id, title, Icon]) => (
        <button
          key={id}
          aria-description={id === 'events' && unread ? 'New guest update' : undefined}
          onClick={() => {
            // The itinerary switches sections in place and updates the hash.
            const current = id === 'events' ? location.hash === '#events' : page === id
            if (current && id !== 'map') returnToTop()
            else go(id)
          }}
          aria-current={id === selected ? 'page' : undefined}
        >
          <Icon aria-hidden size={24} />
          <span>{title}</span>
          {id === 'events' && unread && <i className="dock-alert" aria-hidden />}
        </button>
      ))}
    </nav>
  )
}
export function ExploreTabs({ room, change }: { room: boolean; change: (room: boolean) => void }) {
  return (
    <nav className="explore-tabs" aria-label="Explore">
      <button aria-pressed={!room} onClick={() => change(false)}>
        <MapIcon aria-hidden size={18} />
        Venues
      </button>
      <button aria-pressed={room} onClick={() => change(true)}>
        <RoomKey aria-hidden size={18} />
        Room Number
      </button>
    </nav>
  )
}

export function MapTools({
  go,
  notify,
}: {
  go: Navigation['go']
  notify: (message: string) => void
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  useEffect(() => {
    void isMapSaved().then((exists) => {
      if (exists) setState('saved')
    })
  }, [])
  async function download() {
    if (state === 'saved') {
      notify('This map is available offline on this phone.')
      return
    }
    setState('saving')
    try {
      await saveMap()
      setState('saved')
      notify('Map saved for offline use.')
    } catch (error) {
      setState('idle')
      notify(error instanceof Error ? error.message : 'Check your connection and try again.')
    }
  }
  return (
    <aside className="map-tools">
      <button className="round glass" aria-label="Request a buggy" onClick={() => go('buggy')}>
        <Buggy size={24} />
      </button>
      <button
        className="round glass"
        aria-label={state === 'saved' ? 'Map saved offline' : 'Save map offline'}
        onClick={download}
        disabled={state === 'saving'}
      >
        {state === 'saving' ? (
          <i className="spinner" />
        ) : state === 'saved' ? (
          <Complete size={19} aria-hidden />
        ) : (
          <Download size={21} />
        )}
      </button>
    </aside>
  )
}
