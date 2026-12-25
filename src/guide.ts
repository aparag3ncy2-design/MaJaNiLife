import { startTime, type ResortEvent } from './events.ts'
import type { Settings } from './service/weddingModel'

export const pages = [
  'home',
  'invite',
  'events',
  'meals',
  'map',
  'mart',
  'stay',
  'help',
  'buggy',
  'medical',
  'room',
  'admin',
] as const
export type Page = (typeof pages)[number]
export function orderFromHash(hash: string) {
  return /^#admin\?order=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|test)$/i.exec(hash)?.[1]
}
export function pageFromHash(hash: string): Page {
  if (orderFromHash(hash)) return 'admin'
  const key = hash.slice(1)
  if (key === 'directory') return 'stay'
  if (key === 'service') return 'mart'
  if (key === 'explore') return 'map'
  if (key === 'updates') return 'events'
  return pages.find((p) => p === key) ?? 'home'
}

export function inUdaipur(now: number) {
  return new Date(now + 330 * 60000).toISOString()
}

// Only use a firm clock time for a countdown. Without an end time, keep
// “now” brief so an unconfirmed evening doesn't show a morning event.
export function highlights(events: ResortEvent[], now: number) {
  const today = inUdaipur(now).slice(0, 10)
  const programme = events.filter(
    (e) => !['getting-ready', 'retire', 'after-after-party'].includes(e.id),
  )
  const started = programme
    .filter((e) => e.date === today && e.start !== undefined && e.start <= now)
    .sort((a, b) => b.start! - a.start!)[0]
  const end = started?.endLabel ? startTime(today, started.endLabel) : undefined
  const live = started && now < (end ?? started.start! + 60 * 60000) ? started : undefined
  const last = started ? programme.indexOf(started) : -1
  // A delay can move an earlier entry past a later one. Sort confirmed
  // starts by time while keeping unscheduled items in itinerary order.
  const upcoming = programme.filter((event, index) => {
    if (event.start) return event.start > now
    if (index <= last || event.date < today) return false
    return !(event.id === 'mexican-lunch' && started?.id === 'haldi')
  })
  const timed = upcoming
    .filter((e) => e.start && e.date === today)
    .sort((a, b) => a.start! - b.start!)
  const next = timed[0] ?? upcoming[0]
  return { today, live, next, before: today < '2027-02-15', after: today > '2027-02-17' }
}

export function martHours(settings: Settings = {}, now = Date.now()) {
  const { martOpen: open, martClose: close, martPaused } = settings
  const time = inUdaipur(now).slice(11, 16)
  const allDay = !open || !close || open === close
  const available =
    allDay || (open < close ? time >= open && time < close : time >= open || time < close)
  return {
    closed: !!martPaused || !available,
    label:
      (martPaused ? 'Paused' : available ? 'Open' : 'Closed') +
      ' · ' +
      (allDay ? '24 hours' : open + '–' + close + ' IST'),
  }
}
