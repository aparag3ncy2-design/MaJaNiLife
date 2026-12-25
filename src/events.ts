import { useEffect, useRef, useState, useMemo } from 'react'

import { allowNotifications } from './phoneAlerts.ts'
import type { EventChange } from './service/weddingModel'
export interface ResortEvent extends EventChange {
  id: string
  date: string
  kind: 'event' | 'meal'
  title: string
  description: string
  placeId: string
  venue: string
  timeLabel: string
  start?: number
  invitationChanged?: boolean
}

interface Schedule {
  sample: false
  events: Omit<ResortEvent, 'start'>[]
  pending?: string[]
}

const minute = 60_000
const lead = 10 * minute

export function eventTime({ timeLabel, endLabel }: Pick<ResortEvent, 'timeLabel' | 'endLabel'>) {
  return endLabel ? timeLabel.replace(/ onwards$/, '') + ' – ' + endLabel : timeLabel
}

// The hosts’ itinerary is the single source for times. Only exact clock
// times can trigger reminders. Never assign an hour to a daypart or a TBC.
export function startTime(date: string, label: string) {
  const midnight = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date)
    throw Error('Bad event date')
  const clock = /^(0?[1-9]|1[0-2]):([0-5]\d) (AM|PM)(?: sharp| onwards)?$/.exec(label)
  if (!clock) {
    if (/[\d:]/.test(label)) throw Error('Bad event time')
    return undefined
  }
  const hour = (Number(clock[1]) % 12) + (clock[3] === 'PM' ? 12 : 0)
  // Udaipur is UTC+05:30, regardless of the guest's device time zone.
  return midnight + (hour * 60 + Number(clock[2]) - 330) * minute
}

// Keep all three days in the hosts' order, even after an event has begun.
export function occurrences(feed: Schedule): ResortEvent[] {
  if (feed.sample !== false || !Array.isArray(feed.events)) throw Error('Bad schedule')
  if (
    feed.pending !== undefined &&
    (!Array.isArray(feed.pending) ||
      !feed.pending.every((item) => typeof item === 'string' && item.trim()))
  )
    throw Error('Bad pending details')
  const ids = new Set<string>()
  return feed.events.map((e) => {
    if (
      ![e.id, e.date, e.title, e.venue, e.timeLabel].every(
        (s) => typeof s === 'string' && s.trim(),
      ) ||
      typeof e.description !== 'string' ||
      typeof e.placeId !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]*$/i.test(e.id) ||
      ids.has(e.id) ||
      (e.kind !== 'event' && e.kind !== 'meal')
    )
      throw Error('Bad event')
    ids.add(e.id)
    return { ...e, start: startTime(e.date, e.timeLabel) }
  })
}

const dateStamp = (time: number) =>
  new Date(time)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
const escapeText = (s: string) => s.replace(/[\\,;]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')

// RFC 5545 folds lines at 75 octets, without splitting a UTF-8 code point.
function fold(line: string) {
  const encoder = new TextEncoder()
  let text = '',
    bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 75) {
      text += '\r\n '
      bytes = 1
    }
    text += char
    bytes += size
  }
  return text
}

export function calendarText(event: ResortEvent) {
  if (event.start === undefined) throw Error('A calendar entry needs a confirmed time')
  const title = escapeText(event.title)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Guest Guide//Udaipur Itinerary//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@ramee-royal.local`,
    `DTSTAMP:${dateStamp(Date.now())}`,
    `DTSTART:${dateStamp(event.start)}`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${escapeText([event.description, event.timeLabel + ' IST'].filter(Boolean).join('\n'))}`,
    `LOCATION:${escapeText(event.venue + ', Ramee Royal Resort & Spa, Udaipur')}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${title}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}

export function downloadCalendar(event: ResortEvent) {
  if (event.start === undefined) return
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([calendarText(event)], { type: 'text/calendar;charset=utf-8' }),
  )
  link.download = `${event.id}.ics`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}

// Each selected ID stores zero until delivered, then the start time it was sent for.
type Selections = Record<string, number>
const key = 'ramee.reminders.v1'
function readSelections(): Selections {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    return Object.fromEntries(
      Object.entries(saved).filter(([, value]) => typeof value === 'number'),
    ) as Selections
  } catch {
    return {}
  }
}

function permission() {
  return typeof window !== 'undefined' &&
    window.isSecureContext &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'ServiceWorkerRegistration' in window &&
    'showNotification' in ServiceWorkerRegistration.prototype
    ? Notification.permission
    : 'unsupported'
}

// Keep the countdown in the title so the OS can use the second line for
// attribution. Venue and full event name are still available in the guide.
const shortNames: Record<string, string> = {
  haldi: 'Haldi',
  'getting-ready': 'Get ready',
  sangeet: 'Sangeet',
  retire: 'Rest',
  welcome: 'Welcome',
  varmala: 'Varmala',
  pheras: 'Pheras',
  'after-after-party': 'Pyjama party',
  'farewell-breakfast': 'Breakfast',
  checkout: 'Checkout',
}
export function reminderTitle(event: ResortEvent, remaining: number) {
  const name = shortNames[event.id] ?? event.title.trim().replace(/\s+/gu, ' ')
  const time = ' · ' + remaining + 'm'
  const chars = Array.from(name)
  const limit = 22 - time.length
  return (chars.length > limit ? chars.slice(0, limit - 1).join('').trimEnd() + '…' : name) + time
}

async function notify(event: ResortEvent, remaining: number) {
  if (event.start === undefined || permission() !== 'granted') return
  try {
    const registration = await navigator.serviceWorker.ready
    if (Date.now() < event.start) {
      const options = {
        data: { meal: event.kind === 'meal' },
        tag: event.id,
        icon: '/icon-192.png',
        silent: false,
        renotify: true,
      }
      await registration.showNotification(reminderTitle(event, remaining), options)
    }
  } catch {
    /* In-app alert already delivered. */
  }
}

export function useEvents(
  onAlert: (message: string, heading?: string) => void,
  updates?: EventChange[],
  synced = true,
) {
  const [base, setEvents] = useState<ResortEvent[]>()
  const events = useMemo(
    () =>
      base?.map((event) => {
        const change = updates?.find((item) => item.id === event.id)
        if (!change) return event
        const revised = { ...event, ...change }
        return {
          ...revised,
          start: startTime(event.date, revised.timeLabel),
          // The original stationery has its own printed time and dress code.
          invitationChanged: revised.timeLabel !== event.timeLabel || revised.dressCode !== event.dressCode,
        }
      }),
    [base, updates],
  )
  const [pending, setPending] = useState<string[]>([])
  const [error, setError] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [selected, setSelected] = useState(readSelections)
  const [notificationStatus, setStatus] = useState(permission)
  const alert = useRef(onAlert)
  useEffect(() => {
    alert.current = onAlert
  }, [onAlert])

  useEffect(() => {
    let request: AbortController | undefined
    async function refresh() {
      request?.abort()
      if (!navigator.onLine) {
        request = undefined
        setError(true)
        setNow(Date.now())
        return
      }
      const controller = new AbortController()
      request = controller
      const timeout = window.setTimeout(() => controller.abort(), 12_000)
      try {
        const response = await fetch('/events.json', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw Error()
        const feed: Schedule = await response.json()
        const schedule = occurrences(feed)
        if (controller === request) {
          setEvents(schedule)
          setPending(feed.pending ?? [])
          setError(false)
        }
      } catch {
        if (controller === request) setError(true)
      } finally {
        clearTimeout(timeout)
        if (controller === request) setNow(Date.now())
      }
    }
    function resume() {
      if (!document.hidden) {
        setStatus(permission())
        setNow(Date.now())
        void refresh()
      }
    }
    function sync(e: StorageEvent) {
      if (e.key === key || e.key === null) setSelected(readSelections())
    }
    function open(e: MessageEvent) {
      if (e.data?.type === 'open-events')
        window.dispatchEvent(new CustomEvent('open-events', {
          detail: e.data.updates === true ? true : e.data.meal === true ? 'meal' : false,
        }))
    }
    let worker: ServiceWorkerContainer | undefined
    try {
      if (permission() !== 'unsupported') {
        worker = navigator.serviceWorker
        worker.addEventListener('message', open)
        worker.register('/sw.js').catch(() => setStatus('unsupported'))
      }
    } catch {
      setStatus('unsupported')
    }
    void refresh()
    const interval = window.setInterval(refresh, minute)
    window.addEventListener('storage', sync)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      request?.abort()
      request = undefined
      clearInterval(interval)
      window.removeEventListener('storage', sync)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
      worker?.removeEventListener('message', open)
    }
  }, [])

  function save(next: Selections) {
    setSelected(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* session only */
    }
  }

  useEffect(() => {
    // Wait for live overrides before pruning a reminder. The printed
    // itinerary may still say TBC, or have an earlier start on reload.
    if (!events || !synced) return
    const time = Date.now()
    let wakeAt = time + minute
    const next = { ...selected }
    for (const id of Object.keys(next)) {
      if (!events.some((e) => e.id === id && e.start !== undefined && e.start > time))
        delete next[id]
    }
    for (const event of events) {
      if (event.start === undefined || event.start <= time) continue
      wakeAt = Math.min(wakeAt, event.start)
      if (!Object.hasOwn(next, event.id) || next[event.id] === event.start) continue
      if (event.start - lead > time) {
        wakeAt = Math.min(wakeAt, event.start - lead)
        continue
      }
      next[event.id] = event.start
      const remaining = Math.ceil((event.start - time) / minute)
      alert.current(`Starts in ${remaining} min · ${event.venue}`, event.title)
      void notify(event, remaining)
    }
    if (JSON.stringify(next) !== JSON.stringify(selected)) save(next)
    const timer = window.setTimeout(() => setNow(Date.now()), wakeAt - time)
    return () => clearTimeout(timer)
  }, [events, selected, now, synced])

  function toggleReminder(event: ResortEvent) {
    const next = { ...selected }
    if (Object.hasOwn(next, event.id)) {
      delete next[event.id]
      save(next)
      alert.current('Reminder removed')
      return
    }
    if (event.start === undefined) {
      alert.current('Reminders will be available when the time is confirmed.')
      return
    }
    if (event.start <= Date.now()) {
      alert.current('This event has already started.')
      return
    }
    next[event.id] = 0
    save(next)
    alert.current('Reminder set. Keep the guide open for alerts.')
    if (permission() === 'default') {
      allowNotifications()
        .then(setStatus)
        .catch(() => setStatus('unsupported'))
    }
  }

  return {
    now,
    events: events ?? [],
    pending: updates?.length
      ? (events ?? [])
          .filter((e) => e.timeLabel === 'To be confirmed' || e.venue.includes('confirmed'))
          .map((e) =>
            [e.title, !e.start && 'Time', e.venue.includes('confirmed') && 'Venue']
              .filter(Boolean)
              .join(' · '),
          )
      : pending,
    loading: !events && !error,
    error,
    reminders: Object.keys(selected),
    toggleReminder,
    notificationStatus,
  }
}
