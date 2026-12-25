import { useEffect, useRef, useState, type FormEvent } from 'react'
import { occurrences, startTime, type ResortEvent } from '../events'
import { BellSimple, CalendarDays, CaretRight } from '../icons'
import { findPlace, places } from '../places'
import { changed, ChangedRecord, FormTitle, textField, useDeskListPosition, type DeskProps } from './DeskControls'
import { PrivateSoundCheck } from './PrivateSoundCheck'

const announcementTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'short',
})

// Keep dayparts in the itinerary until an exact time has been confirmed.
function clock(value: string) {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?: (sharp|onwards))?$/i.exec(value)
  if (!match) return value
  const [, digits, minutes, period, suffix] = match
  const hour = Number(digits)
  if (period ? hour < 1 || hour > 12 : !minutes || hour > 23) return value
  const label = period?.toUpperCase() ?? (hour >= 12 ? 'PM' : 'AM')
  return (
    (hour % 12 || 12) +
    ':' +
    (minutes ?? '00') +
    ' ' +
    label +
    (suffix ? ' ' + suffix.toLowerCase() : '')
  )
}
function dateLabel(date: string) {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  })
}

function EditEvent({
  entry,
  send,
  busy,
  close,
}: Pick<DeskProps, 'send' | 'busy'> & { entry: ResortEvent; close: (saved?: boolean) => void }) {
  const [venue, setVenue] = useState(entry.venue)
  const [error, setError] = useState('')
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const timeLabel = clock(textField(fields, 'timeLabel'))
    const endLabel = clock(textField(fields, 'endLabel'))
    try {
      if (!timeLabel) throw Error()
      startTime(entry.date, timeLabel)
      if (endLabel) startTime(entry.date, endLabel)
    } catch {
      setError('Use a time like 7:30 PM or a daypart like Evening.')
      return
    }
    const event = {
      id: entry.id,
      timeLabel,
      endLabel,
      venue: venue.trim(),
      placeId: textField(fields, 'placeId'),
      menu: textField(fields, 'menu'),
      dressCode: textField(fields, 'dressCode'),
      wardrobeUrl: textField(fields, 'wardrobeUrl'),
    }
    if (!event.venue) {
      setError('Enter a venue or write “To be confirmed”.')
      return
    }
    if (
      Object.entries(event).every(
        ([key, value]) => (entry[key as keyof ResortEvent] ?? '') === value,
      )
    ) {
      setError('Change at least one event detail before publishing.')
      return
    }
    const message =
      textField(fields, 'message') ||
      [entry.title, dateLabel(entry.date), timeLabel, event.venue].join(' · ')
    if (await send({ action: 'saveEvent', event, message })) close(true)
  }
  return (
    <form onSubmit={save} autoComplete="off" onChange={() => setError('')}>
      <FormTitle title={entry.title} busy={busy} close={() => close()} />
      <fieldset disabled={busy}>
        <p>
          {dateLabel(entry.date)} · Udaipur{entry.description && ' · ' + entry.description}
        </p>
        <label>
          Start · IST
          <input name="timeLabel" required defaultValue={entry.timeLabel} maxLength={60} />
        </label>
        <label>
          End · IST
          <input name="endLabel" defaultValue={entry.endLabel} maxLength={60} />
        </label>
        <small>Enter a time like 7:30 PM to enable reminders.</small>
        <label>
          Map location
          <select
            name="placeId"
            aria-label="Map location"
            defaultValue={entry.placeId}
            onChange={(e) => {
              const pin = findPlace(e.target.value)
              if (pin) setVenue(pin.name)
            }}
          >
            <option value="">No map pin</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Venue
          <input
            name="venue"
            required
            value={venue}
            maxLength={120}
            onChange={(e) => setVenue(e.target.value)}
          />
        </label>
        <label>
          Menu
          <textarea name="menu" rows={3} defaultValue={entry.menu} maxLength={500} />
        </label>
        <label>
          Dress code and colours
          <textarea name="dressCode" rows={2} defaultValue={entry.dressCode} maxLength={500} />
        </label>
        <label>
          Wardrobe planner link
          <input
            type="url"
            name="wardrobeUrl"
            maxLength={500}
            defaultValue={entry.wardrobeUrl}
            placeholder="https://"
            autoCapitalize="none"
          />
        </label>
        <label>
          Announcement
          <textarea
            rows={2}
            name="message"
            maxLength={300}
            placeholder="Optional message for guests"
          />
        </label>
        <small>
          Phones show a short preview. Leave blank to announce the event, date, start time and venue.
        </small>
        {error && (
          <p className="desk-error" role="alert">
            {error}
          </p>
        )}
        <button className="desk-primary">Save and announce</button>
      </fieldset>
    </form>
  )
}

function Announcements({ data, send, busy }: DeskProps) {
  const [message, setMessage] = useState('')
  const [schedule, setSchedule] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [cancelling, setCancelling] = useState<string>()
  const pending = useRef<{ requestId: string; message: string; scheduledFor?: number } | null>(null)
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
  const subscribers = data.pushSubscribers
  const scheduled = data.scheduledAnnouncements ?? []
  const published = data.announcements ?? []

  function clearFeedback() {
    setStatus('')
    setError('')
  }

  function chooseSchedule(later: boolean) {
    setSchedule(later)
    clearFeedback()
  }

  async function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = new FormData(form)
    const body = message.trim()
    if (!body || busy) return
    clearFeedback()
    let scheduledFor: number | undefined
    if (schedule) {
      // The browser's date and time controls have no time zone. Always interpret them in Udaipur.
      const date = textField(fields, 'date')
      const clockTime = textField(fields, 'time')
      scheduledFor = Date.parse(date + 'T' + clockTime + '+05:30')
      if (!Number.isFinite(scheduledFor) || scheduledFor <= Date.now()) {
        setError('Choose a future date and time in India (IST).')
        return
      }
    }
    // Reuse the same key if a response was lost after the server accepted the announcement.
    if (pending.current?.message !== body || pending.current.scheduledFor !== scheduledFor) {
      pending.current = { requestId: crypto.randomUUID(), message: body, scheduledFor }
    }
    if (await send({ action: 'announce', ...pending.current })) {
      pending.current = null
      setMessage('')
      form.reset()
      setStatus(
        scheduledFor
          ? 'Scheduled for ' + announcementTime.format(scheduledFor) + ' IST.'
          : 'Announcement published.',
      )
    }
  }

  async function cancel(id: string) {
    clearFeedback()
    if (await send({ action: 'cancelAnnouncement', id })) {
      setCancelling(undefined)
      setStatus('Scheduled announcement cancelled.')
    }
  }
  return (
    <details className="desk-fold">
      <summary>
        <BellSimple size={18} aria-hidden /> Announcements
      </summary>
      <form onSubmit={publish} onChange={clearFeedback}>
        <fieldset disabled={busy}>
          <div className="desk-send-mode" role="group" aria-label="Delivery time">
            <button type="button" aria-pressed={!schedule} onClick={() => chooseSchedule(false)}>
              <BellSimple size={17} aria-hidden /> Send now
            </button>
            <button type="button" aria-pressed={schedule} onClick={() => chooseSchedule(true)}>
              <CalendarDays size={17} aria-hidden /> Schedule
            </button>
          </div>
          {schedule && (
            <div className="desk-send-time">
              <label>
                Date · IST
                <input type="date" name="date" min={today} defaultValue={today} required />
              </label>
              <label>
                Time · IST
                <input type="time" name="time" required />
              </label>
            </div>
          )}
          <label>
            Message to all guests
            <textarea
              rows={3}
              maxLength={300}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          <small>
            {subscribers === 0 && 'No devices have push alerts on yet. '}
            {subscribers === 1 && '1 device has push enabled. '}
            {subscribers !== undefined && subscribers > 1 && subscribers + ' devices have push enabled. '}
            Put the key detail first. Phone alerts show up to 22 characters. Guests can read the full message in Events.
          </small>
          {error && (
            <p className="desk-error" role="alert">
              {error}
            </p>
          )}
          <button className="desk-primary" disabled={!message.trim()}>
            {schedule ? 'Schedule announcement' : 'Send announcement'}
          </button>
        </fieldset>
      </form>
      {status && (
        <p className="desk-request" role="status">
          {status}
        </p>
      )}
      {scheduled.length > 0 && <h4 className="desk-day">Scheduled</h4>}
      {scheduled.map((a) => (
        <article className="desk-request" key={a.id}>
          <strong>{announcementTime.format(a.scheduledFor)} IST</strong>
          {a.message}
          {cancelling === a.id ? (
            <div className="desk-actions">
              <button className="desk-light" disabled={busy} onClick={() => setCancelling(undefined)}>
                Keep
              </button>
              <button className="desk-danger" disabled={busy} onClick={() => cancel(a.id)}>
                Confirm cancellation
              </button>
            </div>
          ) : (
            <button className="desk-light" disabled={busy} onClick={() => setCancelling(a.id)}>
              Cancel announcement
            </button>
          )}
        </article>
      ))}
      {published.length > 0 && <h4 className="desk-day">Published</h4>}
      {published.map((a) => (
        <article className="desk-request" key={a.id}>
          <small>{announcementTime.format(a.createdAt)} IST</small>
          {a.message}
          {a.pushSent != null && (
            <small>
              {a.pushSent || a.pushPending || a.pushFailed
                ? 'Push services accepted ' + a.pushSent
                : 'No devices opted in at send time.'}
              {!!a.pushPending && ' · ' + a.pushPending + ' pending'}
              {!!a.pushFailed && ' · ' + a.pushFailed + ' failed'}
            </small>
          )}
        </article>
      ))}
    </details>
  )
}

export default function Planner(props: DeskProps) {
  const readOnly = props.data.team === 'eventOwner'
  const listHeading = useDeskListPosition()
  const [base, setBase] = useState<ResortEvent[] | null>()
  const [attempt, setAttempt] = useState(0)
  const [edit, setEdit] = useState<ResortEvent>()
  const [published, setPublished] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setBase(undefined)
    void fetch('/events.json', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.json())
      .then((feed) => {
        if (!controller.signal.aborted) setBase(occurrences(feed))
      })
      .catch(() => {
        if (!controller.signal.aborted) setBase(null)
      })
    return () => controller.abort()
  }, [attempt])
  const events =
    base?.map((entry) => ({
      ...entry,
      ...props.data.updates?.find((change) => change.id === entry.id),
    })) ?? []
  if (edit && !readOnly) {
    const close = (saved = false) => {
      setPublished(saved)
      setEdit(undefined)
    }
    if (changed(edit, events)) return <ChangedRecord close={() => close()} />
    return <EditEvent entry={edit} send={props.send} busy={props.busy} close={close} />
  }
  return (
    <>
      <div className="desk-bar" ref={listHeading}>
        <h3>Wedding schedule</h3>
      </div>
      {!readOnly && <Announcements {...props} />}
      {props.data.canTestPush && <PrivateSoundCheck />}
      {published && (
        <p className="desk-request" role="status">
          Event updated and announced.
        </p>
      )}
      {base === undefined && <p role="status">Loading schedule…</p>}
      {base === null && (
        <button className="desk-light" onClick={() => setAttempt(attempt + 1)}>
          Retry schedule
        </button>
      )}
      {events.map((entry, i) => (
        <div key={entry.id}>
          {entry.date !== events[i - 1]?.date && (
            <h4 className="desk-day">{dateLabel(entry.date)}</h4>
          )}
          {readOnly ? (
            <div className="desk-guest">
              <span>
                {entry.title}
                {entry.description && <small>{entry.description}</small>}
                <small>{entry.timeLabel} · {entry.venue}</small>
                {entry.dressCode && <small>{entry.dressCode}</small>}
                {entry.menu && <small>{entry.menu}</small>}
              </span>
            </div>
          ) : (
            <button className="desk-guest" disabled={props.busy} onClick={() => setEdit(entry)}>
              <span>
                {entry.title}
                {entry.description && <small>{entry.description}</small>}
                <small>
                  {entry.timeLabel} · {entry.venue}
                </small>
              </span>
              <CaretRight size={17} aria-hidden />
            </button>
          )}
        </div>
      ))}
    </>
  )
}
