import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { gpsText, type PositionSource, type Reading, type useGPS } from '../gps'
import { distance, grid, meterPerPixel } from '../geo'
import { showTarget } from './reference'
import { along, nearestStop, pace, parsePin, paths, resortPin, sample, type Signal } from './path'
import './walk.css'

// This module is only imported in the local development view. Each tab owns
// its own source. Never patch navigator or change the phone's GPS settings.
let receive: ((value: Reading) => void) | undefined
let watch = 0
export const source: PositionSource = {
  watchPosition(listener) {
    receive = listener
    return ++watch
  },
  clearWatch(id) {
    if (id === watch) receive = undefined
  },
}

const signals = {
  clear: 'Clear · ±4 m',
  drift: 'Drift · ±14 m',
  weak: 'Weak · ±95 m',
  outside: 'Mumbai',
}
const initial = {
  route: 0,
  metres: 0,
  signal: 'clear' as Signal,
  playing: true,
  tick: 0,
  revision: 0,
  pin: parsePin(resortPin.join(', '))!,
}
type Session = Pick<ReturnType<typeof useGPS>, 'gps' | 'start'>

export function Controls({ gps, start }: Session) {
  const [player, setPlayer] = useState(initial)
  const [rate, setRate] = useState(1)
  const [compact, setCompact] = useState(false)
  const [field, setField] = useState(resortPin.join(', '))
  const [invalid, setInvalid] = useState(false)
  const { route, metres, signal, playing, tick, revision, pin } = player
  const path = route === -1 ? undefined : paths[route]
  const truth = useMemo(() => (path ? along(path, metres) : pin), [path, metres, pin])
  const closest = !path && nearestStop(truth)
  const active = gps.status === 'live' || gps.status === 'waiting'
  const canWalk = !!path && signal !== 'outside' && signal !== 'weak'
  const moving = canWalk && active && playing
  const reading = useMemo(
    () => sample(truth, signal, tick, !!path && playing),
    [truth, path, signal, tick, playing],
  )
  const error = gps.fix ? distance(truth, gps.fix.point) * meterPerPixel : null
  const rawError = distance(truth, grid(reading.latitude, reading.longitude)) * meterPerPixel
  const drift = signal === 'drift' && !!gps.fix
  const end = path && metres >= path.length
  useLayoutEffect(() => {
    showTarget(drift ? truth : undefined)
  }, [drift, truth])
  useLayoutEffect(() => () => showTarget(), [])

  // Start a fresh acquisition for each independent scenario. The watch ID
  // is installed before any readings are sent, as with browser geolocation.
  useEffect(() => {
    start()
  }, [start, revision])
  useEffect(() => {
    // Give the map a frame to clear the previous session. A new route should
    // follow its first fix even if the user had panned away on the last one.
    const send = receive
    const id = requestAnimationFrame(() => send?.({ coords: reading, timestamp: Date.now() }))
    return () => cancelAnimationFrame(id)
  }, [reading, revision])
  useEffect(() => {
    if (!active) return
    const timer = setInterval(
      () => {
        if (document.hidden) return
        setPlayer((p) => {
          const next = moving ? Math.min(path.length, p.metres + pace) : p.metres
          return {
            ...p,
            metres: next,
            tick: p.tick + 1,
            playing: p.playing && (!path || next < path.length),
          }
        })
      },
      1000 / (moving ? rate : 1),
    )
    return () => clearInterval(timer)
  }, [active, moving, path, rate, revision])

  function reset(patch: Partial<typeof initial>) {
    setPlayer((p) => ({ ...p, tick: 0, revision: p.revision + 1, ...patch }))
  }
  function playPause() {
    if (end || !active) reset({ playing: true, metres: end ? 0 : metres })
    else setPlayer((p) => ({ ...p, playing: !p.playing }))
  }
  const state = !active
    ? gps.status === 'idle'
      ? 'Stopped'
      : 'No fix'
    : gps.status === 'waiting'
      ? 'Searching'
      : !path
        ? 'Pin check'
        : moving
          ? 'Walking'
          : end
            ? 'Arrived'
            : 'Paused'
  const playLabel = moving ? 'Pause walk' : end ? 'Replay walk' : 'Resume walk'
  return (
    <aside
      className={'walk-test' + (compact ? ' compact-test' : '')}
      data-drift={drift}
      aria-label="Udaipur GPS simulator"
    >
      <header>
        <span className="test-tag">
          <i /> Simulated GPS
        </span>
        <span className="test-place">Udaipur</span>
        <button
          className="test-collapse"
          aria-label={compact ? 'Show test controls' : 'Hide test controls'}
          aria-expanded={!compact}
          onClick={() => setCompact(!compact)}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden>
            <path
              d="M4 7.5 10 13 16 7.5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </header>
      <section hidden={compact}>
        <h2>Walk the resort</h2>
        <p>Try the guest map with simulated coordinates. This test never reads your location.</p>
        <div className="test-fields">
          <label>
            Walk route
            <select
              aria-label="Walk route"
              value={route}
              onChange={(e) => {
                const key = +e.target.value
                setInvalid(false)
                reset({ route: key, playing: key !== -1, metres: 0, signal: 'clear' })
              }}
            >
              {paths.map((p, i) => (
                <option key={p.name} value={i}>
                  {p.name}
                </option>
              ))}
              <option value="-1">Check a coordinate</option>
            </select>
          </label>
          <label>
            GPS signal
            <select
              aria-label="GPS signal"
              value={signal}
              onChange={(e) => reset({ signal: e.target.value as Signal })}
            >
              {Object.entries(signals).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        </div>
        {path ? (
          <>
            <div className="test-progress">
              <span>{state}</span>
              <span>
                {Math.round(metres)} / {Math.round(path.length)} m
              </span>
            </div>
            <input
              className="test-range"
              type="range"
              aria-label="Walk progress"
              min={0}
              max={100}
              step={0.1}
              value={(100 * metres) / path.length}
              disabled={!canWalk}
              onChange={(e) =>
                reset({ metres: (+e.target.value * path.length) / 100, playing: false })
              }
            />
            <div className="test-transport">
              <button
                className="test-reset"
                aria-label="Restart walk"
                disabled={!canWalk}
                onClick={() => reset({ metres: 0, playing: true })}
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M4 10a8.2 8.2 0 1 1 1.6 7M4 4v6h6" />
                </svg>
              </button>
              <button
                className="test-play"
                aria-label={playLabel}
                disabled={!canWalk}
                onClick={playPause}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                  <path d={moving ? 'M3 2h3v12H3zM10 2h3v12h-3z' : 'M3 2 14 8 3 14Z'} />
                </svg>
                {playLabel}
              </button>
              <select
                value={rate}
                aria-label="Playback speed"
                onChange={(e) => setRate(+e.target.value)}
              >
                {[1, 2, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <form
            className="test-pin"
            onSubmit={(e) => {
              e.preventDefault()
              const value = parsePin(field)
              setInvalid(!value)
              if (value) reset({ pin: value, signal: 'clear' })
            }}
          >
            <label>
              Latitude, longitude
              <input
                type="text"
                value={field}
                placeholder="24.4941136, 73.654232"
                onChange={(e) => setField(e.target.value)}
              />
            </label>
            <button className="test-play">Check pin</button>
            {invalid && (
              <small role="alert">Enter latitude and longitude separated by a comma.</small>
            )}
          </form>
        )}
        {!canWalk && !gps.fix && (
          <div className="message test-message">
            <p role="status">
              {gps.status === 'waiting' && signal === 'weak'
                ? 'The reading exceeds 60 m. Waiting up to 20 seconds for a better fix.'
                : gpsText[gps.status]}
            </p>
          </div>
        )}
        <div className="test-values">
          <div>
            <span>GPS input</span>
            <strong id="fix-coordinates">
              {reading.latitude.toFixed(6)}, {reading.longitude.toFixed(6)}
            </strong>
          </div>
          {drift && (
            <div>
              <span>GPS input offset</span>
              <strong>{rawError.toFixed(1)} m</strong>
            </div>
          )}
          {path && (
            <div title="Distance between the filtered GPS point and the planned position, before the marker glides there.">
              <span>Filtered position offset</span>
              <strong>{error == null ? '—' : error.toFixed(1) + ' m'}</strong>
            </div>
          )}
          {drift && (
            <span className="test-legend">Gold ring = simulated position before drift</span>
          )}
          {closest && (
            <div>
              <span>Nearest stop</span>
              <strong>
                {gps.fix ? closest.name + ' · ' + closest.metres.toFixed(1) + ' m' : '—'}
              </strong>
            </div>
          )}
        </div>
        <footer>Simulated positions only. Verify entrances and GPS accuracy at the resort.</footer>
      </section>
    </aside>
  )
}
