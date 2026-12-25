import type { ReactNode } from 'react'
import {
  BellSimple,
  CalendarPlus,
  CaretRight,
  Clock,
  ForkKnife,
  Hanger,
  VenuePin,
} from './icons'
import { FabricFan, palettes, eventArt, type Look } from './Outfits'
import { Sheet } from './Sheets'
import { findPlace, type Place } from './places'
import { downloadCalendar, eventTime, type useEvents, type ResortEvent } from './events'

type Schedule = ReturnType<typeof useEvents>
type Visit = (p: Place) => void
function WhatToWear({ item, open }: { item: ResortEvent; open: (look: Look) => void }) {
  const { look } = eventArt(item.id)
  const guidance = item.dressCode || (look && Object.keys(palettes[look]).join(' · '))
  const preview = (
    <>
      {look && !item.invitationChanged
        ? <FabricFan look={look} />
        : <Hanger size={22} aria-hidden />}
      <span>
        <b>What to wear</b>
        <span>{guidance}</span>
      </span>
      <CaretRight size={16} aria-hidden />
    </>
  )
  if (item.wardrobeUrl?.startsWith('https://'))
    return (
      <a
        className="event-outfit"
        aria-label="What to wear"
        rel="noopener noreferrer"
        target="_blank"
        href={item.wardrobeUrl}
        aria-description={[guidance, 'Opens in a new tab'].filter(Boolean).join('. ')}
      >
        {preview}
      </a>
    )
  if (!look) return item.dressCode ? <><h3>Dress code</h3><p>{item.dressCode}</p></> : null
  return (
    <button className="event-outfit" aria-label="What to wear" aria-description={guidance} onClick={() => open(look)}>
      {preview}
    </button>
  )
}

export function EventDetails({
  item,
  fromPoster,
  data,
  visit,
  back,
  toast,
  openLook,
}: {
  item: ResortEvent
  fromPoster?: boolean
  data: Schedule
  visit: Visit
  back: () => void
  toast: ReactNode
  openLook: (look: Look) => void
}) {
  const art = eventArt(item.id)
  const venue = findPlace(item.placeId)
  const saved = data.reminders.includes(item.id)
  const upcoming = item.start !== undefined && item.start > data.now
  const meal = data.events.find(
    (e) =>
      e.id ===
      (
        { haldi: 'mexican-lunch', sangeet: 'dinner', pheras: 'wedding-dinner' } as Record<
          string,
          string
        >
      )[item.id],
  )
  return (
    <Sheet fromPoster={fromPoster} cover={fromPoster ? undefined : art.cover} title={item.title} close={back} toast={toast}>
      <article className="event-details">
        <div className="agenda-intro">
          <b>{item.date.slice(-2)} February</b>
          <p>
            <Clock size={16} />
            {eventTime(item)}
          </p>
        </div>
        {item.description && <p>{item.description}</p>}
        {venue ? (
          <button className="guide-action" onClick={() => visit(venue)}>
            <VenuePin size={20} />
            {item.venue}
            <CaretRight size={16} />
          </button>
        ) : (
          <p>{item.venue}</p>
        )}
        {(item.kind === 'meal' || meal || item.menu) && (
          <>
            <h3>
              <ForkKnife size={18} /> {meal?.title || 'Menu'}
            </h3>
            <p>{item.menu || meal?.menu || 'Menu to be confirmed.'}</p>
          </>
        )}
        <WhatToWear item={item} open={openLook} />
        {upcoming && (
          <small className="reminder-guide">
            {data.notificationStatus === 'denied' && 'Device notifications are off. '}
            Keep this guide open for a 10-minute reminder, or add the event to your calendar.
          </small>
        )}
        <div className="guide-actions">
          {upcoming && (
            <>
              <button aria-pressed={saved} onClick={() => data.toggleReminder(item)}>
                <BellSimple size={19} />
                {saved ? 'Reminder on' : 'Remind me'}
              </button>
              <button
                className="calendar-action"
                aria-label="Calendar"
                onClick={() => downloadCalendar(item)}
              >
                <CalendarPlus size={20} aria-hidden />
              </button>
            </>
          )}
        </div>
        {!item.start && <small>Reminders open once the time is confirmed.</small>}
      </article>
    </Sheet>
  )
}
