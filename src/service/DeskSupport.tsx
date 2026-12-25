import { useState, type FormEvent, type ReactNode } from 'react'
import { Clock, Phone } from '../icons'
import { findPlace } from '../places'
import { roomLocation } from '../roomLocations'
import type { Guest } from './model'
import type { Settings, Stay } from './weddingModel'
import { textField, type DeskProps } from './DeskControls'

// Registration must never change a guest's RSVP, privacy choices or transfer assignments.
export function guestStay(fields: FormData): Stay {
  return {
    mobile: textField(fields, 'mobile'),
    family: textField(fields, 'family'),
    side: textField(fields, 'side') as Stay['side'],
    intro: textField(fields, 'intro'),
    wing: textField(fields, 'wing'),
    roomPlaceId: textField(fields, 'roomPlaceId'),
    checkout: textField(fields, 'checkout'),
    wifi: textField(fields, 'wifi'),
  }
}

export function GuestDetails({ guest, room, onEdit }: {
  guest?: Guest
  room: string
  onEdit: () => void
}) {
  const stay = guest?.stay
  const location = roomLocation(room)
  return (
    <div className="desk-fields" onChange={onEdit}>
      <input type="hidden" name="roomPlaceId" value={location.point ? location.id : ''} />
      {room && (
        <small role="status" className={location.point ? undefined : 'desk-error'}>
          {location.point
            ? [findPlace(location.id)?.name, location.floor, location.section].filter(Boolean).join(' · ')
            : 'No pin for this number. Check the room against the resort plan.'}
        </small>
      )}
      <details className="desk-fold">
        <summary>Stay details</summary>
        <div className="desk-fields">
          <label>
            Wing
            <input name="wing" maxLength={80} defaultValue={stay?.wing} />
          </label>
          <label>
            Checkout · IST
            <input
              name="checkout"
              maxLength={80}
              defaultValue={stay?.checkout}
              placeholder="17 Feb, 11 AM"
            />
          </label>
          <label>
            Wi-Fi details
            <textarea name="wifi" rows={2} maxLength={150} defaultValue={stay?.wifi} />
          </label>
        </div>
      </details>
      <details className="desk-fold">
        <summary>Directory profile</summary>
        <div className="desk-fields">
          <label>
            Family
            <input name="family" maxLength={80} defaultValue={stay?.family} />
          </label>
          <label>
            Side
            <select aria-label="Side" name="side" defaultValue={stay?.side ?? ''}>
              <option value="">Unspecified</option>
              <option value="bride">Bride</option>
              <option value="groom">Groom</option>
              <option value="both">Both</option>
            </select>
          </label>
          <label>
            Introduction
            <textarea
              name="intro"
              rows={2}
              maxLength={160}
              defaultValue={stay?.intro}
              placeholder="College roommate"
            />
          </label>
          <small>Roommates see each other’s names only.</small>
        </div>
      </details>
    </div>
  )
}

// Only send the current team's settings. A refresh with changed values remounts that editor.
function SettingsPanel({
  busy,
  send,
  title,
  summary,
  read,
  children,
  version,
}: Pick<DeskProps, 'busy' | 'send'> & {
  version: string
  title: string
  summary: ReactNode
  read: (fields: FormData) => Settings
  children: ReactNode
}) {
  const [saved, setSaved] = useState(false)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const settings = read(new FormData(form))
    if (await send({ action: 'settings', settings })) {
      setSaved(true)
      form.closest('details')?.removeAttribute('open')
    }
  }
  return (
    <details
      className="desk-fold"
      onToggle={(e) => {
        if (e.currentTarget.open) setSaved(false)
      }}
    >
      <summary>
        {summary}
        {saved && <span role="status">Saved</span>}
      </summary>
      <form onSubmit={save} autoComplete="off">
        <fieldset key={version} disabled={busy}>
          {children}
          <button className="desk-primary">Save {title}</button>
        </fieldset>
      </form>
    </details>
  )
}

const duties = ['hospitality', 'reception', 'transport', 'medical'] as const
export function Contacts({ data, busy, send }: DeskProps) {
  const contacts = data.settings?.contacts
  return (
    <SettingsPanel
      version={JSON.stringify(contacts)}
      busy={busy}
      send={send}
      title="contacts"
      summary={
        <>
          <Phone size={18} aria-hidden /> Duty contacts
        </>
      }
      read={(fields) => ({
        contacts: Object.fromEntries(duties.map((k) => [k, textField(fields, k)])),
      })}
    >
      <p>Use duty numbers guests can call for help.</p>
      {duties.map((k) => (
        <label key={k}>
          {k.charAt(0).toUpperCase() + k.slice(1)}
          <input
            name={k}
            aria-label={k.charAt(0).toUpperCase() + k.slice(1)}
            type="tel"
            maxLength={24}
            placeholder="+91…"
            defaultValue={contacts?.[k]}
          />
          {!contacts?.[k] && <small>Currently routes to resort reception.</small>}
        </label>
      ))}
    </SettingsPanel>
  )
}

export function Hours({ data, busy, send }: DeskProps) {
  const { martOpen, martClose, martPaused } = data.settings ?? {}
  const hours =
    martOpen && martClose && martOpen !== martClose
      ? martOpen + '–' + martClose + ' IST'
      : '24 hours'
  return (
    <SettingsPanel
      version={JSON.stringify([martOpen, martClose, martPaused])}
      busy={busy}
      send={send}
      title="hours"
      summary={
        <>
          <Clock size={18} aria-hidden /> Delivery · {martPaused ? 'Paused' : hours}
        </>
      }
      read={(fields) => ({
        martOpen: textField(fields, 'martOpen'),
        martClose: textField(fields, 'martClose'),
        martPaused: fields.has('martPaused'),
      })}
    >
      <HoursFields martOpen={martOpen} martClose={martClose} martPaused={martPaused} />
    </SettingsPanel>
  )
}

function HoursFields({ martOpen, martClose, martPaused }: Settings) {
  const [limited, setLimited] = useState(!!martOpen && martOpen !== martClose)
  return (
    <>
      <label>
        Daily service
        <select
          aria-label="Daily service"
          value={limited ? 'set' : 'all'}
          onChange={(e) => setLimited(e.target.value === 'set')}
        >
          <option value="all">24 hours</option>
          <option value="set">Set hours</option>
        </select>
      </label>
      {limited && (
        <>
          <label>
            Opens · IST
            <input required type="time" name="martOpen" defaultValue={martOpen} />
          </label>
          <label>
            Closes · IST
            <input required type="time" name="martClose" defaultValue={martClose} />
          </label>
          <small>Matching times mean 24-hour service.</small>
        </>
      )}
      <label className="desk-check">
        <input type="checkbox" name="martPaused" defaultChecked={martPaused} /> Pause new orders
      </label>
    </>
  )
}
