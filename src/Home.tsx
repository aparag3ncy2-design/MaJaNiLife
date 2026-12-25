import type { ReactNode } from 'react'
import { inUdaipur, type Page } from './guide'
import { BellSimple, MapIcon, Profile, RoomKey, ServiceBell, landmarkIcons } from './icons'
import { buggy as Buggy } from './MapIcons'
import { roomLabel, type GuestSnapshot } from './service/model'

type HomeProps = {
  setup: ReactNode
  connecting: boolean
  guest?: GuestSnapshot
  staff: boolean
  go: (view: Page) => void
  locateRoom: () => void
  night: boolean
  now: number
  unread?: boolean
  alerts: () => void
}

export function Home({
  guest, staff, go, locateRoom, night, now, unread, alerts, setup, connecting,
}: HomeProps) {
  const date = inUdaipur(now).slice(0, 10)
  const map = night ? '/guide/map-night' : '/guide/map-day'
  const name = guest?.guest.name
  const account = staff ? 'Dashboard' : guest ? roomLabel(guest.guest.room) : 'Sign in'
  return (
    <div className="guide-page guide-home">
      <div className="home-masthead">
        <header className="guide-head">
          <div className="home-venue">
            Ramee Royal Resort &amp; Spa
            <span>Udaipur, Rajasthan</span>
          </div>
          <button
            onClick={() => go(staff ? 'admin' : 'stay')}
            aria-label={staff ? 'Admin dashboard' : name || account}
          >
            <Profile size={18} aria-hidden />
            <span>{name ? name.split(' ')[0] : account}</span>
          </button>
        </header>
        <div className="invitation">
          <h1>
            {date < '2027-02-15' ? 'You’re invited' : date > '2027-02-17' ? 'Thank you' : 'Welcome'}
          </h1>
          <p>15–17 February 2027</p>
          {guest && (
            <div className="home-notices">
              {unread && (
                <button className="home-update" aria-label="New guest update" onClick={() => go('events')}>
                  New update
                </button>
              )}
              <button className="home-update" aria-haspopup="dialog" onClick={alerts} disabled={connecting}>
                <BellSimple size={17} aria-hidden /> {connecting ? 'Connecting…' : 'Wedding alerts'}
              </button>
            </div>
          )}
        </div>
      </div>
      {setup}
      <button className="home-map" aria-label="Open resort map" onClick={() => go('map')}>
        <img
          src={map + '.webp'}
          srcSet={map + '-640.webp 640w, ' + map + '.webp 900w'}
          sizes="(max-width: 560px) 92vw, 640px"
          width="900"
          height="452"
          alt=""
          fetchPriority="high"
        />
        <span className="preview-marker reception-marker" aria-hidden>
          <landmarkIcons.reception size={16} />
        </span>
        <span className="preview-marker pool-marker" aria-hidden>
          <landmarkIcons.pool size={16} />
        </span>
        <span className="preview-action">
          <MapIcon size={19} />
          Resort map
        </span>
      </button>
      <div className="quick-links">
        <button onClick={locateRoom}>
          <RoomKey aria-hidden size={30} />
          Find my room
        </button>
        <button onClick={() => go('buggy')}>
          <Buggy aria-hidden size={30} />
          Request a buggy
        </button>
        <button onClick={() => go('help')}>
          <ServiceBell aria-hidden size={30} />
          Get help
        </button>
      </div>
    </div>
  )
}
