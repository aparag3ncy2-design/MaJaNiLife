import type { Point } from './geo'
import { screenAngle, type Fix } from './walk'
import { projectTarget } from './simulator/reference'

type Screen = (point: Point) => Point

// Measure the bearing through the active map projection. On tilted maps a
// compass bearing alone won't line up with the path under the marker.
export function orientMarker(
  el: HTMLElement,
  fix: Fix,
  here: Point,
  [x, y]: Point,
  screen: Screen,
) {
  if (import.meta.env.DEV) projectTarget(el, x, y, screen)
  if (fix.heading === undefined) {
    el.style.removeProperty('--bearing')
    return
  }
  const ahead = screen([here[0] + Math.sin(fix.heading), here[1] - Math.cos(fix.heading)])
  const angle = screenAngle(x, y, ...ahead)
  const prev = parseFloat(el.style.getPropertyValue('--bearing'))
  const turn = Number.isFinite(prev) ? prev + ((((angle - prev) % 360) + 540) % 360) - 180 : angle
  el.style.setProperty('--bearing', turn.toFixed(2) + 'deg')
}

export function LocationMarker({ fix, onGPS }: { fix: Fix; onGPS: () => void }) {
  return (
    <button
      className="you"
      data-moving={fix.heading !== undefined}
      onClick={onGPS}
      aria-label="Your live location"
    >
      <span aria-hidden className="marker-symbol">
        <span className="marker-core" />
        <span className="pointer" />
      </span>
    </button>
  )
}
