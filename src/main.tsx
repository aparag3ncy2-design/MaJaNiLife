import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookmarkSimple,
  Crosshair,
  MagnifyingGlass,
  PersonSimpleWalk,
  Phone,
  Car,
  RoomKey,
  TourIcon,
  X,
} from './icons'
import { WindRose, Locator } from './Wayfinding'
import './style.css'
import './wedding.css'
import { ResortMap, type MapControls } from './Map'
import { warmMap } from './flight/thread'
import { gpsText, useGPS } from './gps'
import { isLocalPreview, isLocalWalk } from './simulator/local'
import { route } from './geo'
import { findPlace, desk, places, buggyPlaces, parkingOptions, type Place } from './places'
import { roomPin } from './roomLocations'
import { ParkingOptions } from './ParkingOptions'
import { useEvents } from './events'
import { Directory, Sheet, Tour } from './Sheets'
import type { Bookmark } from './Wedding'
import { roomLabel } from './service/model'
import Service, { SoundCheck, unavailable, useService, type Session } from './service/Service'
import { Home } from './Home'
import { locationStatus, useGuestSetup } from './GuestSetup'
import { pageFromHash, type Page } from './guide'
import { Dock, ExploreTabs, MapServices } from './Navigation'
import './guide.css'

const Planner = lazy(() =>
  import('./Wedding').then((m) => ({ default: m.Planner })).catch(unavailable),
)
const Stay = lazy(() => import('./Stay').then((m) => ({ default: m.Stay })).catch(unavailable))
const WeddingAlerts = lazy(() => import('./WeddingAlerts').catch(unavailable))
const serviceTitles: Partial<Record<Page, string>> = {
  mart: 'MJ Mart',
  buggy: 'Request a buggy',
  room: 'Room correction',
  medical: 'Medical help',
  help: 'Get help',
}

// Old staff bookmarks can contain a retired pairing token. Never submit it.
function cleanAdminLink() {
  if (location.hash.startsWith('#admin/'))
    history.replaceState(history.state, '', location.pathname + location.search + '#admin')
}
cleanAdminLink()
// Preview the Android fallback on a Mac without changing the guest font stack.
if (import.meta.env.DEV && isLocalPreview('font', 'android')) {
  document.documentElement.style.setProperty('--body', 'var(--android-body)')
}
const panels = {
  alerts: 'Wedding alerts',
  venues: 'Explore',
  tour: 'Resort tour',
  gps: 'My location',
}
type Panel = keyof typeof panels
const origins = places.filter(
  (p) => (p.rank < 3 && p.id !== 'parking') || parkingOptions.includes(p),
)
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* keep in memory for this visit */
  }
}
function readSaved(): string[] {
  try {
    const parsed = JSON.parse(read('royal.saved') || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
// Defined in the document head so the very first image already matches the map.
declare function afterDark(now: number): boolean

type RoomLookup = { pin: ReturnType<typeof roomPin> }

function RoomSearch({
  lookup,
  search,
  restore,
}: {
  lookup?: RoomLookup
  search: (result: RoomLookup) => void
  restore?: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  useLayoutEffect(() => {
    // Returning via the tab, the close button or My room clears a stale query.
    if (!lookup || lookup.pin) {
      field.current!.value = ''
      setError('')
    }
  }, [lookup])
  return (
    <form
      className="room-search"
      role="search"
      aria-label="Find a room"
      onSubmit={(event) => {
        event.preventDefault()
        const input = field.current!
        const label = input.value.trim()
        const pin = roomPin(label)
        search({ pin })
        if (!pin) {
          setError(label ? 'Room not on the plan. Check the number.' : 'Enter a room number.')
          input.focus()
          input.select()
          return
        }
        input.blur()
      }}
    >
      <div className="field">
        <MagnifyingGlass size={19} aria-hidden />
        <input
          ref={field}
          aria-label="Room number"
          placeholder={restore ? 'Room no.' : 'Enter room number'}
          inputMode="numeric"
          enterKeyHint="search"
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={error ? 'room-search-error' : undefined}
          onInput={() => setError('')}
        />
        <button type="submit" className="primary" aria-label="Find room">
          Find
        </button>
      </div>
      {error && (
        <p id="room-search-error" role="alert">
          {error}
        </p>
      )}
      {restore && (
        <button type="button" className="room-return" onClick={restore}>
          <RoomKey size={17} aria-hidden /> My room
        </button>
      )}
    </form>
  )
}

function RoomPrompt({
  session,
  signIn,
  correct,
}: {
  session: Session
  signIn: () => void
  correct: () => void
}) {
  const { data, error, offline, dismiss, sync } = session
  const number = data?.role === 'guest' ? data.guest.room : undefined
  let message = 'Checking your stay…'
  let action: ReactNode
  if (data?.role === 'admin') return null
  if (data?.role === 'guest') {
    message = number
      ? 'This number isn’t on the resort plan. Check your assignment.'
      : 'Your room will appear here once it’s assigned.'
    action = (
      <button className="primary" onClick={correct}>
        Check room
      </button>
    )
  } else if (offline || (!data && error)) {
    message = error || 'Connect to the internet to check your room.'
    action = (
      <button
        className="primary"
        onClick={() => {
          dismiss()
          void sync()
        }}
      >
        Retry
      </button>
    )
  } else if (data) {
    message = error || 'Enter your room number or a friend’s above. Sign in to see yours automatically.'
    action = (
      <button
        className="primary"
        onClick={() => {
          dismiss()
          signIn()
        }}
      >
        Sign in
      </button>
    )
  }
  return (
    <section className="detail room-prompt" aria-label="Room locator">
      <RoomKey size={24} aria-hidden />
      <div>
        <h2>{number ? roomLabel(number) : 'Find my room'}</h2>
        <p role="status">{message}</p>
      </div>
      {action}
    </section>
  )
}

function App({ preview }: { preview?: typeof import('./simulator/Walk') }) {
  const map = useRef<MapControls>(null)
  const [mapFailed, setMapFailed] = useState(false)
  const [night, setNight] = useState(() => afterDark(Date.now()))
  const [panel, setPanel] = useState<Panel | null>(null)
  const [requestedPage, setPage] = useState<Page>(() =>
    preview ? 'map' : pageFromHash(location.hash),
  )
  const session = useService()
  const guest = session.data?.role === 'guest' ? session.data : undefined
  const staff = session.data?.role === 'admin'
  const delivery = session.data?.role === 'admin' && session.data.team === 'delivery'
  // Only the authenticated session determines access. Keep a guest's intended
  // task (such as checkout) and replace mismatched links in browser history.
  const [mapMode, setMapMode] = useState<'venues' | 'room' | 'login' | RoomLookup>('venues')
  const signingIn = requestedPage === 'map' && mapMode === 'login' && !guest
  const isServicePage =
    signingIn || !['home', 'invite', 'map', 'events', 'meals'].includes(requestedPage)
  const page =
    delivery && requestedPage !== 'map' ? 'admin' :
    staff && isServicePage ? 'admin' : guest && requestedPage === 'admin' ? 'stay' : requestedPage
  useLayoutEffect(() => {
    if (page === requestedPage) return
    history.replaceState(null, '', '#' + page)
    setPage(page)
  }, [page, requestedPage])
  const isMap = page === 'map'
  const needsOrderSound = delivery && session.orderAlerts.sound !== 'on'
  const roomView = isMap && mapMode !== 'venues'
  useLayoutEffect(() => {
    if (guest && mapMode === 'login') setMapMode('room')
  }, [guest, mapMode])
  const planner = page === 'events' || page === 'meals'
  const service = page === 'admin' || page === 'mart' || (isServicePage && !guest)
  const [mapStarted, setMapStarted] = useState(isMap)
  useEffect(() => {
    if (isMap) setMapStarted(true)
  }, [isMap])
  // Prioritize the actual Home content. Let idle network time cover the
  // next tap without starting the 3D scene behind the guest guide.
  useEffect(() => {
    if (mapStarted || page !== 'home') return
    let idle: number | undefined
    const timer = setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(warmMap)
      else warmMap()
    }, 3000)
    return () => {
      clearTimeout(timer)
      if (idle !== undefined) window.cancelIdleCallback(idle)
    }
  }, [mapStarted, page])
  const [buggyStop, setBuggyStop] = useState<string>()
  const [selection, setSelection] = useState<Place>()
  // A lookup uses only the public floor plan. Never write it to the guest's
  // assignment, browser history, saved places or the service API.
  const lookup = typeof mapMode === 'object' ? mapMode : undefined
  const assignedRoom = roomView && guest?.guest.room ? roomPin(guest.guest.room) : undefined
  const focusedRoom = lookup ? lookup.pin : assignedRoom
  const active = roomView
    ? focusedRoom && { ...findPlace(focusedRoom.id)!, ...focusedRoom.cottage }
    : selection
  const activeKey = active?.id
  const [origin, setOrigin] = useState('')
  useLayoutEffect(() => {
    // Room assignment and room lookup only select a pin. Directions are opt-in.
    if (roomView && !lookup) setOrigin('')
  }, [roomView, guest?.deviceId, guest?.guest.room, lookup, mapFailed])
  const [fitVersion, setFitVersion] = useState(0)
  const [saved, setSaved] = useState(readSaved)
  const [toast, setToast] = useState<ReactNode>('')
  const [book, setBook] = useState<Bookmark>({
    section: location.hash === '#meals' ? 'meal' : 'event',
    showUpdates: location.hash === '#updates',
    reminders: false,
    offset: 0,
  })
  const [backPage, setBackPage] = useState<Page>()
  function go(next: Page, push = true, showUpdates = false) {
    const hash = showUpdates ? '#updates' : '#' + next
    if (push && location.hash !== hash) history.pushState(null, '', hash)
    setBuggyStop(
      next === 'buggy' && active
        ? (buggyPlaces.find((p) => p.id === active.id)?.name ??
            buggyPlaces.find((p) => p.stop === active.stop)?.name)
        : undefined,
    )
    setPage(next)
    setPanel(null)
    setToast('')
    session.dismiss()
    setOrigin('')
    setMapMode('venues')
    setSelection(undefined)
    setBackPage(undefined)
    if (next === 'events' || next === 'meals')
      setBook(
        (!push && history.state?.itinerary) || {
          section: next === 'meals' ? 'meal' : 'event',
          showUpdates,
          reminders: false,
          offset: 0,
        },
      )
  }
  const timer = useRef(0)
  const notify = useCallback((value: string, heading?: string) => {
    clearTimeout(timer.current)
    setToast(
      heading ? (
        <span className="event-alert">
          <strong>{heading}</strong>
          <span>{value}</span>
        </span>
      ) : (
        value
      ),
    )
    timer.current = window.setTimeout(() => setToast(''), 4000)
  }, [])
  const events = useEvents(notify, session.data?.updates, !!session.data || !!session.error)
  const latestId = guest?.announcements?.[0]?.id
  const seenKey = 'royal.updates.' + (guest?.deviceId ?? '')
  const [lastRead, markRead] = useState<{ key: string; id: string }>()
  const unread =
    !!latestId &&
    !(lastRead?.key === seenKey && latestId === lastRead.id) &&
    latestId !== read(seenKey)
  const lastAnnouncement = useRef<string | undefined>(undefined)
  useEffect(() => {
    const latest = guest?.announcements?.[0]
    if (
      page !== 'home' &&
      page !== 'invite' &&
      latest &&
      lastAnnouncement.current !== undefined &&
      latest.id !== lastAnnouncement.current
    )
      notify(latest.message, 'MJ WEDDING')
    lastAnnouncement.current = guest ? (latest?.id ?? '') : undefined
  }, [guest, notify, page])
  const { gps, start, stop } = useGPS(import.meta.env.DEV ? preview?.source : undefined)
  const setup = useGuestSetup(guest?.guest.id, staff, () => go('stay'), notify)
  const autoTracking = useRef(false)
  const cancelledLocation = useRef(false)
  const mapUnavailable = useCallback(() => {
    setMapFailed(true)
    stop()
    setOrigin('')
    setPanel((current) => (current === 'gps' ? null : current))
  }, [stop])
  const retryMap = () => setMapFailed(false)
  useEffect(() => {
    if (!isMap || preview) return
    return () => {
      stop()
      autoTracking.current = false
      cancelledLocation.current = false
    }
  }, [isMap, preview, stop])
  // A direct map link can resolve a staff session after the permission check.
  // Only stop the automatic watch, leaving manual staff location available.
  useEffect(() => {
    if (!setup.autoLocate && autoTracking.current) {
      autoTracking.current = false
      stop()
    }
  }, [setup.autoLocate, stop])
  useEffect(() => {
    if (!isMap || mapFailed || !setup.autoLocate || preview || gps.status !== 'idle' || cancelledLocation.current) return
    let cancelled = false
    // Never open a new permission prompt on a later visit if access expired.
    void locationStatus().then((status) => {
      if (cancelled || cancelledLocation.current || status !== 'granted') return
      autoTracking.current = true
      start()
    })
    return () => {
      cancelled = true
    }
  }, [isMap, mapFailed, setup.autoLocate, preview, start, gps.status])
  const needsOrigin = origin === 'live' && !gps.fix
  const originKey = needsOrigin || !active ? '' : origin
  const from = originKey === 'live' && gps.fix ? gps.fix.point : originKey
  const directions = active && from ? route(from, active.stop) : null
  function viewRoute() {
    setToast('')
    setOrigin('live')
    // Request permission on the tap if this phone hasn't made a choice.
    // Don't silently substitute the gate or reception for the user's position.
    if (gps.status === 'idle' && setup.autoLocate && !preview) {
      autoTracking.current = true
      start()
    }
  }
  const reset = useCallback(() => {
    setMapMode('venues')
    setSelection(undefined)
    setOrigin('')
    setPanel(null)
    if (backPage) {
      setPage(backPage)
      setBackPage(undefined)
      history.replaceState(null, '', '#' + backPage)
    }
    if (!active) map.current?.home()
  }, [active, backPage])
  const openEvents = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent).detail
    go(detail === 'meal' ? 'meals' : 'events', true, detail === true)
    void session.sync()
  })
  useEffect(() => {
    const fromHash = () => {
      cleanAdminLink()
      go(pageFromHash(location.hash), false, location.hash === '#updates')
    }
    window.addEventListener('hashchange', fromHash)
    window.addEventListener('open-events', openEvents)
    const refreshLight = () => setNight(afterDark(Date.now()))
    document.addEventListener('visibilitychange', refreshLight)
    const id = setInterval(refreshLight, 15000)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refreshLight)
      clearTimeout(timer.current)
      window.removeEventListener('open-events', openEvents)
      window.removeEventListener('hashchange', fromHash)
    }
  }, [])
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        !isMap ||
        panel ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement
      )
        return
      if (e.key === 'Escape') {
        if (origin) setOrigin('')
        else reset()
      }
      if (e.key === '+' || e.key === '=') map.current?.zoom(1.3)
      if (e.key.toLowerCase() === 't') map.current?.tilt?.()
      if (e.key === '-') map.current?.zoom(1 / 1.3)
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        map.current?.rotate?.(e.key === 'ArrowLeft' ? -35 : 35)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMap, origin, panel, reset])
  useEffect(() => {
    if (gps.status === 'live') {
      if (panel === 'gps') {
        if (origin) setOrigin('live')
        setPanel(null)
      }
      setToast('')
    }
    if (!['idle', 'waiting', 'live'].includes(gps.status)) {
      setToast('')
      if (autoTracking.current && panel !== 'gps') notify(gpsText[gps.status])
      else if (isMap && (!import.meta.env.DEV || !preview)) setPanel('gps')
    }
  }, [gps.status])
  function select(p: Place) {
    setToast('')
    setPanel(null)
    setOrigin('')
    setMapMode('venues')
    setSelection(p)
    setFitVersion((v) => v + 1)
  }
  function visit(place: Place) {
    setBackPage(page)
    setPage('map')
    history.pushState(null, '', '#map')
    select(place)
  }
  function switchMap(room: boolean) {
    if (signingIn && session.busy) return
    setSelection(undefined)
    setOrigin('')
    setPanel(null)
    setToast('')
    setBackPage(undefined)
    setMapMode(room ? 'room' : 'venues')
    setFitVersion((v) => v + 1)
    if (signingIn) session.dismiss()
    if (room && !session.busy) void session.sync()
  }
  function searchRoom(result: RoomLookup) {
    setMapMode(result)
    setOrigin('')
    setFitVersion((v) => v + 1)
  }
  function openRoom() {
    go('map')
    switchMap(true)
    setBackPage(page)
  }
  function toggle(place: Place) {
    const items = saved.includes(place.id)
      ? saved.filter((id) => id !== place.id)
      : [...saved, place.id]
    setSaved(items)
    save('royal.saved', JSON.stringify(items))
    notify(items.includes(place.id) ? 'Saved to this phone' : 'Removed from saved places')
  }
  const scheduled =
    backPage === 'events' || backPage === 'meals'
      ? events.events.find((e) => e.id === book.itemId && e.placeId === activeKey)
      : undefined
  const roomArea =
    focusedRoom && active
      ? [active.name, focusedRoom.floor ?? focusedRoom.section].filter(Boolean).join(' · ')
      : ''
  const routeHint =
    active?.id === 'amritam'
      ? 'From reception, go to Amritam on the first floor.'
      : focusedRoom
        ? focusedRoom.cottage
          ? focusedRoom.cottage.area + ' · ' + focusedRoom.section
          : roomArea + ' · ' + focusedRoom.section
        : (scheduled?.venue ??
          (active?.stop === 'reception' && active.id !== 'reception' ? active.about : ''))
  const opened = activeKey && saved.includes(activeKey)
  const locate = () => {
    if (gps.fix) map.current?.locate()
    else setPanel('gps')
  }
  const closePanel = () => {
    if (panel === 'gps' && !gps.fix) {
      cancelledLocation.current = true
      autoTracking.current = false
      stop()
    }
    setPanel(null)
    setToast('')
  }
  const close = () => go('home')
  return (
    <div className={'scene ' + (night ? 'night' : 'day')}>
      <main
        className={
          'app' +
          (active ? ' selected' : '') +
          (directions ? ' routing' : '') +
          (signingIn && isMap ? ' room-login' : '')
        }
      >
        {(mapStarted || isMap) && (
          <div
            className={mapFailed ? 'map-layer map-unavailable' : 'map-layer'}
            inert={!isMap || needsOrderSound}
            aria-hidden={!isMap || needsOrderSound}
          >
            {!mapFailed && (
              <>
                <ResortMap
                  ref={map}
                  paused={!isMap || needsOrderSound || !!panel}
                  onUnavailable={mapUnavailable}
                  night={night}
                  active={active}
                  roomView={roomView}
                  roomPin={focusedRoom}
                  select={(p) => {
                    if (focusedRoom && directions) setOrigin('')
                    else if (p.id === activeKey) setFitVersion((v) => v + 1)
                    else select(p)
                  }}
                  onGPS={() => setPanel('gps')}
                  track={directions?.path}
                  origin={originKey}
                  fitVersion={fitVersion}
                  fix={gps.fix}
                />
                <div className="shade" />
                <button
                  className="north glass"
                  aria-label="Reset map, north up"
                  onClick={() => (roomView ? map.current?.home() : reset())}
                >
                  <WindRose />
                </button>
                {focusedRoom && (
                  <button
                    className="room-center round glass"
                    aria-label={directions ? 'Fit route on map' : 'Recenter on room'}
                    onClick={() => setFitVersion((v) => v + 1)}
                  >
                    <Crosshair />
                  </button>
                )}
              </>
            )}
            <ExploreTabs room={roomView} change={switchMap} />
            {roomView && !signingIn && (
              <RoomSearch
                lookup={lookup}
                search={searchRoom}
                restore={lookup && assignedRoom ? () => switchMap(true) : undefined}
              />
            )}
            {!active && !roomView && (
              <>
                {mapFailed && (
                  <div className="map-retry">
                    <h2 role="status">The 3D map couldn’t load</h2>
                    <p>You can still search for places and read venue details.</p>
                    <button className="primary" onClick={retryMap}>
                      Retry 3D map
                    </button>
                  </div>
                )}
                <aside className="map-tools" aria-label="Map tools">
                  {!mapFailed && <MapServices go={go} notify={notify} />}
                  <button
                    className="round glass map-search"
                    aria-label="Search the resort"
                    aria-haspopup="dialog"
                    onClick={() => setPanel('venues')}
                  >
                    <MagnifyingGlass size={22} aria-hidden />
                  </button>
                </aside>
                {gps.fix && (
                  <button className="glass accuracy" onClick={() => setPanel('gps')}>
                    <i />
                    GPS ±{gps.fix.accuracy} m
                  </button>
                )}
                <div className="controls">
                  <button
                    aria-label="Resort tour"
                    aria-haspopup="dialog"
                    className="round glass"
                    onClick={() => setPanel('tour')}
                  >
                    <TourIcon size={23} aria-hidden />
                  </button>
                  {!mapFailed && (
                    <button
                      className={'locate round' + (gps.fix ? ' tracking' : '')}
                      aria-label={gps.fix ? 'Recenter on my location' : 'Locate me'}
                      onClick={locate}
                    >
                      {gps.status === 'waiting' ? <i className="spinner" /> : <Locator />}
                    </button>
                  )}
                </div>
              </>
            )}
            {roomView && !active && !assignedRoom && !signingIn && (
              <RoomPrompt
                session={session}
                signIn={() => setMapMode('login')}
                correct={() => go('room')}
              />
            )}
            {active && (
              <section
                className={focusedRoom ? 'detail room-detail' : 'detail'}
                aria-label={focusedRoom ? (lookup ? 'Room details' : 'Your room') : 'Place details'}
              >
                <div className="detail-top">
                  {focusedRoom && (
                    <span className="room-symbol">
                      <RoomKey size={24} aria-hidden />
                    </span>
                  )}
                  <div>
                    {!focusedRoom && (
                      <small className="eyebrow">
                        {directions
                          ? 'Route preview'
                          : scheduled
                            ? scheduled.date.slice(-2) + ' February · ' + scheduled.timeLabel
                            : active.category}
                      </small>
                    )}
                    <h2 aria-live={focusedRoom ? 'polite' : undefined}>
                      {focusedRoom?.title ?? active.name}
                    </h2>
                    {!directions && !scheduled && <small>{roomArea || active.area}</small>}
                  </div>
                  {!directions && !focusedRoom && (
                    <button
                      className="round like"
                      aria-label={'Save ' + active.name}
                      aria-pressed={!!opened}
                      onClick={() => toggle(active)}
                    >
                      <BookmarkSimple weight={opened ? 'fill' : 'regular'} />
                    </button>
                  )}
                  {directions && !focusedRoom && (
                    <button
                      className="round"
                      aria-label="Fit route on map"
                      onClick={() => setFitVersion((v) => v + 1)}
                    >
                      <Crosshair />
                    </button>
                  )}
                  <button
                    className="round soft"
                    aria-label={directions || needsOrigin ? 'End route' : 'Close place'}
                    onClick={() => {
                      if (directions || needsOrigin) setOrigin('')
                      else if (lookup) switchMap(true)
                      else reset()
                    }}
                  >
                    <X />
                  </button>
                </div>
                {directions || needsOrigin ? (
                  <>
                    {needsOrigin && (
                      <p role="status">
                        {gps.status === 'waiting'
                          ? 'Finding your location… You can also choose a start.'
                          : 'Choose a starting point or use your location.'}
                      </p>
                    )}
                    <label className="from">
                      From
                      <select
                        value={originKey}
                        onChange={(e) => {
                          const v = e.target.value
                          if (v === 'live' && !gps.fix) {
                            setPanel('gps')
                          } else setOrigin(v)
                        }}
                      >
                        {needsOrigin && (
                          <option disabled value="">
                            Choose a start
                          </option>
                        )}
                        <option value="live">My location</option>
                        {origins
                          .filter((p) => p.stop !== active.stop && p.id !== 'tanatan')
                          .map((p) => (
                            <option key={p.id} value={p.stop}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    {directions && (
                      <div className="walk">
                        <PersonSimpleWalk />
                        {directions.gap > 25
                          ? 'Route from nearest path'
                          : directions.meters < 6
                            ? 'Near the destination'
                            : 'About ' +
                              Math.max(1, Math.round(directions.meters / 70)) +
                              ' min · ' +
                              Math.round(directions.meters / 5) * 5 +
                              ' m'}
                        {focusedRoom ? (
                          <button className="room-zoom" onClick={() => setOrigin('')}>
                            Show room <Crosshair size={16} />
                          </button>
                        ) : (
                          <a href={desk}>
                            Reception <Phone />
                          </a>
                        )}
                      </div>
                    )}
                    {directions && routeHint && <p className="route-hint">{routeHint}</p>}
                    <small>
                      {focusedRoom
                        ? focusedRoom.cottage
                          ? 'Follow the terrace signs from the end of the path.'
                          : focusedRoom.id === 'blockA'
                            ? 'Enter by the fountain nearest the spa, then follow the room signs.'
                            : 'Enter by the second fountain, then follow the room signs.'
                        : 'Estimated outdoor path. Confirm access with the resort.'}
                    </small>
                  </>
                ) : (
                  <>
                    {focusedRoom ? (
                      <p className="room-approach">
                        {focusedRoom.cottage
                          ? focusedRoom.cottage.area + '.'
                          : focusedRoom.section +
                            '. ' +
                            (focusedRoom.id === 'blockA'
                              ? 'Enter by the fountain nearest the spa.'
                              : 'Enter by the second fountain.')}
                      </p>
                    ) : scheduled ? (
                      <p className="venue-note">
                        <strong>{scheduled.title}</strong>
                        {scheduled.venue}
                      </p>
                    ) : (
                      <p>{active.about}</p>
                    )}
                    {!focusedRoom && <ParkingOptions place={active} select={select} />}
                    {(active.id !== 'parking' || mapFailed) && (
                      <div className="row">
                        {mapFailed ? (
                          <button className="primary" onClick={retryMap}>
                            Retry 3D map
                          </button>
                        ) : (
                          <button
                            className="primary"
                            onClick={viewRoute}
                          >
                            <PersonSimpleWalk /> View route
                          </button>
                        )}
                        {!delivery && <button
                          className="soft"
                          onClick={() => go(active.id === 'medical' ? 'medical' : 'buggy')}
                        >
                          {active.id === 'medical' ? (
                            <>
                              <Phone size={18} />
                              Get help
                            </>
                          ) : (
                            <>
                              <Car size={19} />
                              Buggy
                            </>
                          )}
                        </button>}
                      </div>
                    )}
                    <small className="disclaimer">
                      {mapFailed
                        ? 'The 3D map couldn’t load.'
                        : scheduled
                          ? 'Map shows the venue area. Confirm the exact entrance with your hosts.'
                          : focusedRoom
                            ? 'Route ends outside. Follow the room signs from there.'
                            : 'Approximate map location'}
                    </small>
                  </>
                )}
              </section>
            )}
          </div>
        )}
        <Suspense
          fallback={
            <div className="guide-wait" role="status">
              Opening…
            </div>
          }
        >
          {planner && (
            <Planner
              from={book}
              changes={guest?.announcements}
              onRead={(id) => {
                markRead({ key: seenKey, id })
                save(seenKey, id)
              }}
              data={events}
              close={close}
              toast={toast}
              order={() => go('mart')}
              visit={(place, at) => {
                setBook(at)
                visit(place)
              }}
            />
          )}
          {service ? (
            <Service
              key={staff ? 'desk' : page}
              session={session}
              onExplore={() => go('map')}
              mart={page === 'mart'}
              label={serviceTitles[page] ?? 'Sign in'}
              close={
                signingIn && isMap
                  ? () => {
                      session.dismiss()
                      setMapMode('room')
                    }
                  : close
              }
              wrongRoom={() => go('room')}
            />
          ) : (
            <>
              {(page === 'home' || page === 'invite') && (
                <Home
                  setup={setup.card}
                  connecting={setup.connecting}
                  guest={guest}
                  locateRoom={openRoom}
                  unread={unread}
                  alerts={() => setPanel('alerts')}
                  staff={staff}
                  go={(next) => go(next, true, next === 'events')}
                  night={night}
                  now={events.now}
                />
              )}
              {guest &&
                (page === 'stay' ||
                  page === 'help' ||
                  page === 'buggy' ||
                  page === 'medical' ||
                  page === 'room') && (
                  <Stay
                    setup={setup.card}
                    connecting={setup.connecting}
                    key={page + guest.deviceId}
                    data={guest}
                    alerts={() => setPanel('alerts')}
                    send={session.sync}
                    busy={session.busy}
                    buggyStop={buggyStop}
                    initial={page === 'stay' ? undefined : page}
                  />
                )}
              {guest && (session.error || session.offline) && (
                <button
                  role="alert"
                  onClick={session.error ? session.dismiss : () => session.sync()}
                  className="guest-error"
                >
                  {session.error || 'Updates paused. Tap to retry.'}
                  <X size={15} />
                </button>
              )}
            </>
          )}
        </Suspense>
        {delivery && isMap ? (
          needsOrderSound ? <SoundCheck session={session} /> : (
            <button className="delivery-return" onClick={() => go('admin')} aria-live="polite">
              {session.orderAlerts.notice ? 'New order · View orders' : 'Back to orders'}
            </button>
          )
        ) : !(staff && page === 'admin') && (
          <Dock page={page === 'admin' ? 'stay' : page} go={go} unread={unread} />
        )}
        {panel && !needsOrderSound && (
          <Sheet key={panel} title={panels[panel]} close={closePanel} toast={toast}>
            {panel === 'alerts' && (
              <Suspense fallback={<p role="status">Checking notifications…</p>}>
                {guest ? (
                  <WeddingAlerts
                    key={guest.deviceId}
                    actor={guest.guest.id}
                    onConfigured={setup.alertsConfigured}
                  />
                ) : (
                  <p role="status">Sign in again to manage wedding alerts.</p>
                )}
              </Suspense>
            )}
            {panel === 'venues' && (
              <Directory events={delivery ? [] : events.events} select={select} saved={saved} toggle={toggle} />
            )}
            {panel === 'tour' && <Tour />}
            {panel === 'gps' && (
              <>
                <div className="message">
                  <Crosshair size={34} />
                  <p role="status">
                    {gpsText[gps.status]}
                    {gps.fix && ' ±' + gps.fix.accuracy + ' m.'}
                  </p>
                </div>
                <div className="row">
                  {gps.fix ? (
                    <button
                      className="primary"
                      onClick={() => {
                        if (setup.autoLocate) setup.stopLocating()
                        stop()
                        setPanel(null)
                        reset()
                      }}
                    >
                      Stop location
                    </button>
                  ) : (
                    <button className="primary" disabled={gps.status === 'waiting'} onClick={start}>
                      <Locator />
                      {gps.status === 'idle'
                        ? 'Use my location'
                        : gps.status === 'waiting'
                          ? 'Locating…'
                          : 'Try again'}
                    </button>
                  )}
                  <button className="soft" onClick={closePanel}>
                    {gps.fix ? 'Done' : 'Cancel'}
                  </button>
                </div>
                <p className="note">Your position stays on this phone. GPS can drift indoors.</p>
              </>
            )}
          </Sheet>
        )}
        {toast && !panel && !planner && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </main>
      {import.meta.env.DEV && preview && <preview.Controls gps={gps} start={start} />}
    </div>
  )
}
const root = createRoot(document.getElementById('root')!)
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount())
if (import.meta.env.DEV && isLocalWalk()) {
  import('./simulator/Walk').then((preview) => root.render(<App preview={preview} />))
} else root.render(<App />)
