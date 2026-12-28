import { useState, useCallback, useEffect, useRef } from 'react'
import { grid, inside } from './geo'
import { fixTime, stationary, walkingFix, type Fix } from './walk'
export type Reading = {
  coords: Pick<GeolocationCoordinates, 'latitude' | 'longitude' | 'accuracy' | 'heading' | 'speed'>
  timestamp: number
}
export type PositionSource = {
  watchPosition: (
    receive: (value: Reading) => void,
    error: PositionErrorCallback,
    options: PositionOptions,
  ) => number
  clearWatch: (id: number) => void
}
type GPSState =
  | {
      status: 'idle' | 'waiting' | 'outside' | 'weak' | 'denied' | 'unavailable' | 'insecure'
      fix?: undefined
    }
  | { status: 'live'; fix: Fix }
export const gpsText = {
  idle: 'See where you are and follow your walk around the resort.',
  waiting: 'Looking for a GPS signal…',
  live: 'The white arrow follows your direction. GPS accuracy is',
  outside: 'You’re outside the resort. Live location is available on the grounds.',
  weak: 'GPS accuracy is low. Try again outdoors with precise location enabled.',
  denied: 'Location is off. Allow precise location in your browser settings and try again.',
  unavailable: 'No GPS fix. Check location services and try again outdoors.',
  insecure: 'Location needs a secure HTTPS connection. You can still explore the resort.',
}
export function useGPS(preview?: PositionSource) {
  const source = import.meta.env.DEV && preview ? preview : navigator.geolocation
  const [gps, setGPS] = useState<GPSState>({ status: 'idle' })
  const watch = useRef<number | null>(null)
  const timeout = useRef(0)
  const resting = useRef(0)
  const clear = useCallback(() => {
    if (watch.current !== null) source.clearWatch(watch.current)
    watch.current = null
    window.clearTimeout(timeout.current)
    window.clearTimeout(resting.current)
  }, [source])
  const stop = useCallback(() => {
    clear()
    setGPS({ status: 'idle' })
  }, [clear])
  const start = useCallback(() => {
    clear()
    if (!window.isSecureContext) return setGPS({ status: 'insecure' })
    if (!source) return setGPS({ status: 'unavailable' })
    setGPS({ status: 'waiting' })
    const fail = (status: 'weak' | 'unavailable' | 'outside' | 'denied') => {
      clear()
      setGPS({ status })
    }
    let weak = false
    let fresh = false
    let last: Fix | undefined
    timeout.current = window.setTimeout(() => fail(weak ? 'weak' : 'unavailable'), 20000)
    const id = source.watchPosition(
      ({ coords, timestamp }) => {
        if (watch.current !== id) return
        const at = fixTime(timestamp)
        if (last && at < last.at) return
        const point = grid(coords.latitude, coords.longitude)
        if (
          !Number.isFinite(coords.accuracy) ||
          coords.accuracy > 60 ||
          !Number.isFinite(at) ||
          Date.now() - at > 15000
        ) {
          weak = true
          return
        }
        if (!inside(point)) return fail('outside')
        fresh = true
        weak = false
        window.clearTimeout(timeout.current)
        const prev = last
        last = walkingFix(
          prev,
          { point, accuracy: Math.ceil(coords.accuracy), at },
          coords.speed,
          coords.heading,
        )
        const changed = last.point !== prev?.point || last.heading !== prev?.heading
        if (changed) {
          clearTimeout(resting.current)
          // A stationary phone may send no further callbacks. End the movement
          // cue independently of the longer timeout for the location itself.
          if (last.heading !== undefined)
            resting.current = window.setTimeout(() => {
              if (watch.current !== id || !last) return
              last = stationary(last)
              setGPS({ status: 'live', fix: last })
            }, 3200)
        }
        if (changed || last.accuracy !== prev?.accuracy) setGPS({ status: 'live', fix: last })
        // Request a fresh reading after stationary periods, never leave an old pin indefinitely.
        timeout.current = window.setTimeout(() => {
          if (watch.current === id) start()
        }, 45000)
      },
      (e) => {
        if (watch.current !== id) return
        if (e.code === 1) return fail('denied')
        // Phones can report POSITION_UNAVAILABLE during a change of provider.
        // Leave the watch alive while it recovers, and expire the last fix.
        if (fresh) {
          fresh = false
          clearTimeout(timeout.current)
          timeout.current = window.setTimeout(() => fail(weak ? 'weak' : 'unavailable'), 15000)
        }
      },
      { enableHighAccuracy: true, timeout: 18000, maximumAge: 1000 },
    )
    watch.current = id
  }, [clear, source])
  useEffect(() => {
    function refresh() {
      if (!document.hidden && watch.current !== null) start()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clear()
    }
  }, [clear, start])
  return { gps, start, stop }
}
