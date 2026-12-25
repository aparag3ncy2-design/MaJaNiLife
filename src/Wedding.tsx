import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  Clock,
  Hourglass,
  Hanger,
  Moon,
  Sun,
  Sunrise,
  BellRinging,
  BellSimple,
  CalendarDays,
  CaretRight,
  ServiceBell,
  VenuePin,
} from './icons'
import type { Place } from './places'
import { Outfits, eventArt, FabricFan, type Look } from './Outfits'
import { EventDetails } from './EventDetails'
import { EventPosters, posterTone, venueLabel } from './WeddingPosters'
import type { Announcement } from './service/weddingModel'
import { time } from './service/ShopControls'
import { highlights } from './guide'
import { Sheet } from './Sheets'
import { eventTime, type ResortEvent, type useEvents } from './events'
import './planner.css'

type Schedule = ReturnType<typeof useEvents>
export type Section = ResortEvent['kind']
export interface Bookmark {
  section: Section
  reminders: boolean
  showUpdates?: boolean
  offset: number
  itemId?: string
  day?: number
  detail?: string
  fromPoster?: boolean
  outfit?: Look
}

function Cloche() {
  return (
    <svg
      viewBox="0 0 28 28"
      width="25"
      height="25"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 19a11 11 0 0 1 22 0M1.5 19h25l-2.6 3.2H4.1zM14 8V5.5M12.5 5.5h3M7.2 15.3q.9-2.1 3.3-3.4" />
    </svg>
  )
}

function Sections({ current, open }: { current?: Section; open: (s: Section) => void }) {
  return (
    <nav className="planner-tabs" aria-label="Itinerary sections">
      <button aria-pressed={current && current === 'event'} onClick={() => open('event')}>
        <CalendarDays size={21} />
        Events
      </button>
      <button aria-pressed={current && current === 'meal'} onClick={() => open('meal')}>
        <Cloche />
        Meals
      </button>
    </nav>
  )
}

const days = [
  { date: '2027-02-15', weekday: 'Mon', name: 'Haldi & Sangeet', look: 'haldi' },
  { date: '2027-02-16', weekday: 'Tue', name: 'The wedding day', look: 'mahima-baraat' },
  { date: '2027-02-17', weekday: 'Wed', name: 'Farewell', look: 'linen' },
] as const

function timeIcon(label: string) {
  if (label === 'To be confirmed') return Hourglass
  if (/morning/i.test(label)) return Sunrise
  if (/afternoon|haldi/i.test(label)) return Sun
  if (/evening|night|sangeet|post /i.test(label)) return Moon
  return Clock
}

// In a two-column layout keep each break below its own celebration.
function programmeColumns(entries: ResortEvent[]) {
  const columns: ResortEvent[][] = []
  for (const entry of entries) {
    const last = columns.at(-1)
    if (
      last &&
      ((entry.id === 'getting-ready' && last[0].id === 'haldi') ||
        (entry.id === 'retire' && last[0].id === 'sangeet'))
    )
      last.push(entry)
    else columns.push([entry])
  }
  return columns
}

// Native lazy loading can request the entire itinerary on a fast connection.
// Prefetch a couple of cards in either direction inside the actual scroll pane.
function EventCover({ src }: { src: string }) {
  const photo = useRef<HTMLImageElement>(null)
  const [nearby, setNearby] = useState(() => !('IntersectionObserver' in window))
  const [loaded, setLoaded] = useState(false)
  useLayoutEffect(() => {
    if (nearby) return
    const img = photo.current!
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNearby(true)
      },
      { root: img.closest('.sheet-content'), rootMargin: '480px 0px' },
    )
    observer.observe(img)
    return () => observer.disconnect()
  }, [nearby])
  useEffect(() => {
    if (!loaded || !('IntersectionObserver' in window)) return
    const card = photo.current!.closest('.event')!
    const observer = new IntersectionObserver(
      ([entry]) => card.classList.toggle('in-view', entry.isIntersecting),
      { root: card.closest('.sheet-content'), rootMargin: '-65px 0px -72px' },
    )
    observer.observe(card)
    return () => observer.disconnect()
  }, [loaded])
  return (
    <span className="event-scene" aria-hidden="true">
      <img
        ref={photo}
        className="event-cover"
        src={nearby ? src : undefined}
        onLoad={() => setLoaded(true)}
        alt=""
        decoding="async"
      />
      <span className="event-glints">
        <i />
        <i />
        <i />
      </span>
    </span>
  )
}

function Entry({
  item,
  live,
  saved,
  remind,
  details,
  openLook,
}: {
  item: ResortEvent
  live: boolean
  saved: boolean
  remind?: () => void
  details: () => void
  openLook: (look: Look) => void
}) {
  const { cover, word, invitation } = eventArt(item.id)
  const outfit = item.dressCode?.split(' · ')[0]
  const Time = timeIcon(item.timeLabel)
  const id = useId()
  const venue = venueLabel(item.venue)
  return (
    <article
      className="event"
      data-event={item.id}
      data-invitation={invitation}
      data-compact={!cover || undefined}
    >
      <div className="event-body">
        {cover && <EventCover src={cover} />}
        <h3>
          <button
            className="event-more"
            aria-label={'Event details for ' + item.title}
            aria-describedby={id + '-date ' + id + '-time ' + id + '-place'}
            aria-haspopup="dialog"
            onClick={details}
          >
            <span className="event-bar">
              <span className="event-time" id={id + '-time'}>
                {saved && !(cover && remind) ? (
                  <BellRinging size={15} weight="fill" aria-hidden />
                ) : (
                  <Time size={17} aria-hidden />
                )}
                <span>{eventTime(item)}</span>
              </span>
              {live && <b className="event-live">Happening now</b>}
            </span>
            <span className="event-info">
              <span className="event-kicker">
                <time className="event-date" id={id + '-date'} dateTime={item.date}>
                  {item.date.slice(-2)} Feb
                </time>
                {word && <span className="event-word">{word}</span>}
              </span>
              <strong>{item.title}</strong>
              <span className="event-venue" id={id + '-place'}>
                <VenuePin size={16} aria-hidden />
                {venue}
              </span>
            </span>
          </button>
        </h3>
        {cover && remind && (
          <button
            className="event-remind"
            aria-label={'Remind me about ' + item.title}
            aria-pressed={saved}
            onClick={remind}
          >
            {saved ? <BellRinging size={21} weight="fill" /> : <BellSimple size={21} />}
          </button>
        )}
        {invitation && (
          <button
            className="event-invite"
            aria-label={'Dress code for ' + item.title}
            aria-describedby={outfit ? id + '-outfit' : undefined}
            aria-haspopup="dialog"
            onClick={() => openLook(invitation)}
          >
            {item.invitationChanged ? <Hanger size={23} aria-hidden /> : <FabricFan look={invitation} />}
            <span className="event-style">
              <span className="event-hanger">Dress code</span>
              {outfit && <span id={id + '-outfit'} className="event-look">{outfit}</span>}
            </span>
            <span className="event-open" aria-hidden>
              <CaretRight size={17} />
            </span>
          </button>
        )}
      </div>
    </article>
  )
}

function DateBar({
  openLook,
  selected,
  current,
  setDay,
  changes,
  showUpdates,
  offset,
}: {
  openLook: (look: Look) => void
  selected: RefObject<number>
  current: number
  setDay: (day: number) => void
  changes: Announcement[]
  showUpdates?: boolean
  offset: number
}) {
  const dates = useRef<HTMLDivElement>(null)
  const jumping = useRef<number | null>(null)
  const targets = useRef<number[]>([])
  function select(index: number) {
    if (selected.current === index) return
    selected.current = index
    setDay(index)
  }
  useLayoutEffect(() => {
    const bar = dates.current!
    const programme = bar.parentElement!
    const scroller = programme.parentElement!
    const sections = Array.from(programme.querySelectorAll<HTMLElement>('.celebration-day'))
    let boundaries: number[] = []
    function track(top: number) {
      // A date tap goes straight to the selected day, without highlighting
      // intermediate dates as they pass under the sticky bar.
      if (jumping.current !== null && Math.abs(top - targets.current[jumping.current]) > 1) return
      jumping.current = null
      if (!boundaries.length) return
      let day = 0
      while (day + 1 < boundaries.length && top >= boundaries[day + 1]) day++
      select(day)
    }
    const sync = () => track(scroller.scrollTop)
    function measure() {
      const paneHeight = scroller.clientHeight
      if (!paneHeight) return
      // Read geometry together. A tap or scroll then needs no card layout reads.
      const barHeight = bar.offsetHeight
      const height = paneHeight - parseFloat(getComputedStyle(scroller).paddingBottom)
      const offsets = sections.map((section) => section.offsetTop - barHeight)
      const threshold = (height - barHeight) * 0.2
      boundaries = offsets.map((top) => top - threshold)
      const previous = targets.current
      targets.current = offsets.map((top, index) => (index === 0 ? 0 : top))
      const target = jumping.current
      const moved = target !== null && previous[target] !== targets.current[target]
      if (previous.length && !moved) sync()
      // Leave enough space for the farewell's single card to clear the sticky
      // controls, even on tall phones. Do not show yesterday's dinner first.
      programme.style.minHeight = offsets[offsets.length - 1] + height + 'px'
      scroller.style.scrollPaddingTop = barHeight + 'px'
      if (moved) jump(target)
    }
    function release(event: Event) {
      // A scrollend from a previous jump can arrive during the next one.
      // Give control back on user input, including a swipe on the sticky dates.
      if (jumping.current === null) return
      if (event.type === 'pointerdown' && bar.contains(event.target as Node)) return
      jumping.current = null
      const top = scroller.scrollTop
      scroller.scrollTo({ top, behavior: 'instant' })
      track(top)
    }

    // Only remeasure when the list, font metrics or viewport actually change.
    const initial = selected.current
    setDay(initial)
    measure()
    if (offset) {
      scroller.scrollTo({ top: offset, behavior: 'instant' })
      sync()
    } else {
      jump(initial, true)
    }
    const resize = new ResizeObserver(measure)
    for (const el of [scroller, programme, bar, ...sections]) resize.observe(el)
    scroller.addEventListener('scroll', sync, { passive: true })
    const releaseEvents = ['wheel', 'pointerdown', 'touchmove', 'keydown']
    for (const type of releaseEvents) scroller.addEventListener(type, release, { passive: true })
    return () => {
      resize.disconnect()
      scroller.style.removeProperty('scroll-padding-top')
      scroller.removeEventListener('scroll', sync)
      for (const type of releaseEvents) scroller.removeEventListener(type, release)
    }
  }, [])

  function jump(index: number, instant = false) {
    const top = targets.current[index]
    if (top === undefined) return
    const scroller = dates.current!.parentElement!.parentElement!
    const smooth =
      !instant &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      Math.abs(scroller.scrollTop - top) > 1
    jumping.current = smooth ? index : null
    select(index)
    scroller.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' })
  }
  return (
    <div className="dates" data-day={current} ref={dates}>
      <div className="programme-title">
        <h3>
          February <span>2027</span>
        </h3>
        <button
          className="looks-link"
          aria-label="Outfit ideas"
          onClick={() => openLook(days[current].look)}
        >
          <Hanger size={21} aria-hidden /> <span>Outfit ideas</span>
        </button>
      </div>
      <div className="date-options" role="group" aria-label="Jump to date">
        {days.map(({ date, weekday }, index) => (
          <button
            key={date}
            aria-label={date.slice(-2) + ' February'}
            aria-pressed={index === current}
            onClick={() => jump(index)}
          >
            <span>{weekday}</span>
            <time dateTime={date}>{date.slice(-2)}</time>
          </button>
        ))}
      </div>
      {changes.length > 0 && (
        <details className="updates" open={showUpdates}>
          <summary aria-live="polite">
            <BellSimple size={20} />
            <b>{changes[0].message}</b>
            <CaretRight size={16} />
          </summary>
          <small>{time.format(changes[0].createdAt)} IST</small>
          {changes.slice(1).map((a) => (
            <p key={a.id}>
              <time>{time.format(a.createdAt)}</time>
              {a.message}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}

export function Planner({
  from,
  changes = [],
  data,
  close,
  visit,
  order,
  toast,
  onRead,
}: {
  from: Bookmark
  changes?: Announcement[]
  data: Schedule
  close: () => void
  visit: (p: Place, at: Bookmark) => void
  order: (at: Bookmark) => void
  toast: ReactNode
  onRead?: (id: string) => void
}) {
  const { live, today } = highlights(data.events, data.now)
  const todayIndex = Math.max(
    0,
    days.findIndex((d) => d.date === today),
  )
  const selected = useRef(from.day ?? todayIndex)
  const [day, setDay] = useState(selected.current)
  const [posters, setPosters] = useState<Record<string, string>>(() => {
    const restored = data.events.find(item => item.id === from.itemId && eventArt(item.id).invitation)
    const featured = restored ?? live
    return featured && eventArt(featured.id).invitation ? { [featured.date]: featured.id } : {}
  })
  const [page, setPage] = useState(from)
  const current = data.events.find((e) => e.id === page.detail)
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    selected.current = from.day ?? todayIndex
    setPage(from)
  }, [from, todayIndex])
  useLayoutEffect(() => {
    function restore(event: PopStateEvent) {
      const at: Bookmark | undefined = event.state?.itinerary
      if (!at) return
      selected.current = at.day ?? todayIndex
      setPage(at)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [todayIndex])
  const { section, reminders, outfit } = page
  const latest = changes[0]?.id
  const read = useEffectEvent((id: string) => onRead?.(id))
  useEffect(() => {
    if (!latest || current || reminders || outfit) return
    const summary = content.current?.querySelector('.updates summary')
    if (!summary || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !document.hidden) {
        read(latest)
        observer.disconnect()
      }
    })
    const observe = () => {
      if (document.hidden) observer.disconnect()
      else observer.observe(summary)
    }
    observe()
    document.addEventListener('visibilitychange', observe)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', observe)
    }
  }, [latest, section, current, reminders, outfit, data.loading])
  function position(): Bookmark {
    const offset = content.current!.parentElement!.scrollTop
    return { ...page, day: selected.current, offset }
  }
  function change(section: Section, reminders: boolean) {
    const next = { section, reminders, day: selected.current, offset: 0 }
    history.replaceState(
      { ...history.state, itinerary: next },
      '',
      section === 'meal' ? '#meals' : '#events',
    )
    setPage(next)
  }
  // Same-document entries let the browser Back gesture close one overlay
  // at a time. The underlying scroll pane stays mounted and in position.
  function open(overlay: { detail: string; fromPoster?: boolean } | { outfit: Look }) {
    const at = position()
    const next = { ...at, ...overlay }
    history.replaceState({ ...history.state, itinerary: at }, '')
    history.pushState({ itinerary: next }, '')
    setPage(next)
  }
  const openLook = (outfit: Look) => open({ outfit })
  const back = () => history.back()
  const list = data.events.filter((item) =>
    reminders ? data.reminders.includes(item.id) : item.kind === section,
  )
  const presenting = section === 'event' && !reminders
  const featured = presenting ? posters[days[day].date] ?? days[day].look : undefined
  const bell = (
    <button
      className="round reminder-filter"
      aria-label="My reminders"
      aria-pressed={reminders}
      onClick={() => change(section, !reminders)}
    >
      {reminders ? <BellRinging weight="fill" /> : <BellSimple />}
      {data.reminders.length > 0 && <span>{data.reminders.length}</span>}
    </button>
  )
  const tabs = (
    <Sections current={reminders ? undefined : section} open={(next) => change(next, false)} />
  )
  return (
    <>
      <Sheet
        title="Wedding itinerary"
        close={close}
        toast={current ? '' : toast}
        wedding={{ reminders: bell, sections: tabs, tone: presenting ? posterTone(featured) : undefined }}
      >
        <div className="programme" ref={content} key={reminders ? 'saved' : section + todayIndex}>
          {reminders ? (
            <div className="reminder-heading">
              <h3>My reminders</h3>
              <p>
                {!list.length
                  ? 'Open a timed event and tap “Remind me”.'
                  : 'Keep the guide open for alerts 10 minutes before each event.'}
              </p>
              {data.notificationStatus === 'denied' && (
                <p>Device notifications are off. Alerts will appear here.</p>
              )}
            </div>
          ) : (
            list.length > 0 && (
              <DateBar
                openLook={(look) => openLook((featured && eventArt(featured).look) || look)}
                selected={selected}
                current={day}
                setDay={setDay}
                offset={page.offset}
                changes={changes}
                showUpdates={page.showUpdates}
              />
            )
          )}
          {data.error && (
            <p role="status">Couldn’t refresh the itinerary. Check your connection.</p>
          )}
          {data.loading && <p role="status">Opening the itinerary…</p>}
          {section === 'meal' && !reminders && (
            <button
              className="meal-service"
              onClick={() => {
                const at = position()
                history.replaceState({ ...history.state, itinerary: at }, '')
                order(at)
              }}
            >
              <ServiceBell size={22} aria-hidden />
              Open MJ Mart
              <CaretRight size={16} aria-hidden />
            </button>
          )}
          {days.map(({ date, name }) => {
            const entries = list.filter((item) => item.date === date)
            if (!entries.length) return null
            const cards = presenting ? entries.filter(item => eventArt(item.id).invitation) : []
            return (
              <section
                key={date}
                className="celebration-day"
                data-featured={cards.length > 0 || undefined}
                aria-label={date.slice(-2) + ' February'}
              >
                {cards.length > 0 && (
                  <EventPosters
                    items={cards}
                    initial={posters[date]}
                    live={live?.id}
                    choose={(id) => setPosters(previous => ({ ...previous, [date]: id }))}
                    details={(detail) => open({ detail, fromPoster: true })}
                    outfit={openLook}
                  />
                )}
                <div className="daily-agenda">
                  <div className="day-heading">
                    <time dateTime={date}>{date.slice(-2)} Feb</time>
                    <h3>{reminders ? 'My reminders' : section === 'meal' ? 'Meals' : name}</h3>
                  </div>
                  {programmeColumns(entries).map((column) => (
                    <div className="programme-group" key={column[0].id}>
                      {column.map((item) => (
                        <Entry
                          key={item.id}
                          item={item}
                          live={live?.id === item.id}
                          saved={data.reminders.includes(item.id)}
                          remind={
                            item.start && item.start > data.now
                              ? () => data.toggleReminder(item)
                              : undefined
                          }
                          details={() => open({ detail: item.id })}
                          openLook={openLook}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
          {!reminders && !data.loading && (
            <>
              {data.pending.length > 0 && (
                <details className="pending">
                  <summary>
                    Pending confirmations <CaretRight size={16} />
                  </summary>
                  <ul>
                    {data.pending.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="programme-foot">Udaipur · IST</p>
            </>
          )}
        </div>
      </Sheet>
      {current && (
        <EventDetails
          item={current}
          fromPoster={page.fromPoster}
          data={data}
          toast={toast}
          back={back}
          openLook={openLook}
          visit={(p) =>
            visit(p, {
              section,
              reminders,
              day: selected.current,
              itemId: current.id,
              offset: content.current!.parentElement!.scrollTop,
            })
          }
        />
      )}
      {outfit && <Outfits initial={outfit} events={data.events} back={back} />}
    </>
  )
}
