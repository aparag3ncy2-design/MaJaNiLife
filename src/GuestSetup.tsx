import { useEffect, useRef, useState } from 'react'
import { BellSimple, VenuePin } from './icons'
import { allowNotifications, enable, settings, support } from './phoneAlerts'

// Safari and a Home Screen installation have different notification capabilities.
const setupKey = 'royal.setup.v1' + (support() === 'install' ? '.safari' : '')
const pendingKey = 'royal.setup.awaitingRoom'

function savedChoice() {
  try {
    return localStorage.getItem(setupKey)
  } catch {
    return null
  }
}

function awaitingRoom() {
  try {
    return sessionStorage.getItem(pendingKey) === 'yes'
  } catch {
    return false
  }
}

export async function locationStatus() {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state
  } catch {
    // Some browsers support geolocation without the Permissions API.
    return 'prompt'
  }
}

async function allowLocation() {
  const status = await locationStatus()
  if (status !== 'prompt') return status === 'granted'
  // Discard the reading. The live watch belongs to the map only.
  return new Promise<boolean>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => resolve(true),
      () => resolve(locationStatus().then((state) => state === 'granted')),
      { maximumAge: 60000, timeout: 5000 },
    )
  })
}

type Choices = { alerts: boolean; location: boolean; feedback?: string }

function SetupCard({ signedIn, locationStopped, complete }: {
  signedIn: boolean
  locationStopped: boolean
  complete: (selected: Choices) => void
}) {
  const platform = support()
  const canNotify = platform === 'supported'
  const canLocate = window.isSecureContext && !!navigator.geolocation
  const [alerts, setAlerts] = useState(canNotify)
  const [location, setLocation] = useState(canLocate && !locationStopped)
  const [blocked, setBlocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    if (canLocate) void locationStatus().then((status) => {
      if (mounted.current && status === 'denied') {
        setLocation(false)
        setBlocked(true)
      }
    })
    return () => { mounted.current = false }
  }, [canLocate])
  if (!canNotify && !canLocate && platform !== 'install') return null

  async function allow() {
    if (busy) return
    setBusy(true)
    let granted = false
    // Ask for notifications during the tap. Wait for that prompt to close
    // before requesting location, even if the first permission was declined.
    if (alerts && canNotify) {
      try {
        granted = (await allowNotifications()) === 'granted'
      } catch {
        // Location is independent of push support.
      }
    }
    if (!mounted.current) return
    const located = location && (await allowLocation().catch(() => false))
    if (!mounted.current) return
    const feedback = alerts && !granted
      ? located ? 'Location is on. Notifications are off.' : 'You can turn on alerts later in My Stay.'
      : location && !located ? 'Location is off. You can still explore the map.' : undefined
    complete({ alerts: granted, location: located, feedback })
  }

  return (
    <section className="guest-setup" aria-label="Quick setup">
      {canNotify ? (
        <label>
          <BellSimple size={22} aria-hidden />
          <span>
            <strong>Notifications</strong>
            {signedIn ? 'Get wedding updates on this phone.' : 'Sign in to receive wedding updates.'}
          </span>
          <input type="checkbox" aria-label="Notifications" checked={alerts} disabled={busy}
            onChange={(e) => setAlerts(e.target.checked)} />
        </label>
      ) : platform === 'install' ? (
        <div className="setup-hint">
          <BellSimple size={22} aria-hidden />
          <span><strong>Wedding alerts</strong>Tap Share → Add to Home Screen, then open the guide from its icon.</span>
        </div>
      ) : platform === 'blocked' ? (
        <div className="setup-hint">
          <BellSimple size={22} aria-hidden />
          <span><strong>Notifications are off</strong>Allow them in your browser settings.</span>
        </div>
      ) : null}
      {blocked ? (
        <div className="setup-hint">
          <VenuePin size={22} aria-hidden />
          <span><strong>Location is off</strong>Allow it in your browser settings to see your position.</span>
        </div>
      ) : canLocate && (
        <label>
          <VenuePin size={22} aria-hidden />
          <span>
            <strong>Location</strong>
            See your position on the resort map. It stays on this phone.
          </span>
          <input type="checkbox" aria-label="Location" checked={location} disabled={busy}
            onChange={(e) => setLocation(e.target.checked)} />
        </label>
      )}
      <div className="setup-actions">
        <button className="soft" disabled={busy}
          onClick={() => complete({ alerts: false, location: false })}>
          {alerts || location ? 'Not now' : 'Continue'}
        </button>
        {(alerts || location) && (
          <button className="primary" disabled={busy} onClick={allow}>
            {busy ? 'Setting up…' : alerts && location ? 'Allow both' : alerts ? 'Allow notifications' : 'Allow location'}
          </button>
        )}
      </div>
    </section>
  )
}

export function useGuestSetup(
  actor: string | undefined,
  staff: boolean,
  signIn: () => void,
  notify: (message: string) => void,
) {
  const [choice, setChoice] = useState(savedChoice)
  const [pending, setPending] = useState(awaitingRoom)
  const [connecting, setConnecting] = useState<string>()

  function remember(value: 'locate' | 'done' | 'stopped') {
    setChoice(value)
    try {
      localStorage.setItem(setupKey, value)
    } catch {
      // The choice still applies for the current visit.
    }
  }

  function awaitGuest(value: boolean) {
    setPending(value)
    try {
      if (value) sessionStorage.setItem(pendingKey, 'yes')
      else sessionStorage.removeItem(pendingKey)
    } catch {
      // Signing in without reloading also works with storage disabled.
    }
  }

  useEffect(() => {
    if (!pending || (!actor && !staff)) return
    // Consume this one explicit opt-in only. Never infer consent from an
    // unrelated calendar reminder, a previous login or a staff sign-in.
    awaitGuest(false)
    if (actor && !staff) setConnecting(actor)
  }, [actor, staff, pending])

  useEffect(() => {
    if (!connecting) return
    if (actor !== connecting) {
      setConnecting(undefined)
      return
    }
    let cancelled = false
    const guest = connecting
    async function connect() {
      const current = await settings(guest)
      if (cancelled || !current || Notification.permission !== 'granted') throw Error()
      if (!current.active && !(await enable(guest, current))) throw Error()
    }
    void connect()
      .then(() => {
        if (!cancelled) notify('Wedding notifications are on.')
      })
      .catch(() => {
        if (!cancelled) notify('Finish setup in My Stay → Wedding alerts.')
      })
      .finally(() => {
        if (!cancelled) setConnecting(undefined)
      })
    return () => { cancelled = true }
  }, [actor, connecting, notify])

  function complete({ alerts, location, feedback }: Choices) {
    remember(location ? 'locate' : 'done')
    if (alerts) {
      awaitGuest(true)
      if (!actor) signIn()
    }
    if (feedback) notify(feedback)
    else if (!alerts && location) notify('Location is ready for the resort map.')
  }

  // Stopping a watch from a direct map link leaves notification setup available.
  const needsSetup = !choice || choice === 'stopped'
  return {
    card: !staff && needsSetup ? (
      <SetupCard signedIn={!!actor} locationStopped={choice === 'stopped'} complete={complete} />
    ) : null,
    // A guest who used the separate alerts panel has already made a choice.
    alertsConfigured: () => { if (needsSetup) remember('done') },
    // Map links can open before Home setup. Reuse a browser grant unless
    // the guest skipped location or stopped it on this phone.
    autoLocate: !staff && (!choice || choice === 'locate'),
    stopLocating: () => remember(needsSetup ? 'stopped' : 'done'),
    connecting: !!connecting,
  }
}
