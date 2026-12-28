import type { Point } from './geo'
import { screenAngle, type Fix } from './walk'
import { projectTarget } from './simulator/reference'

type Screen = (point: Point) => Point

// Measure the bearing through the active map projection. On tilted maps a
// compass bearing alone won't line up with the path under the marker.
export function orientMarker(
  el: HTMLElement,
  heading: number | undefined,
  here: Point,
  [x, y]: Point,
  screen: Screen,
  routeAngle?: number,
) {
  if (import.meta.env.DEV) projectTarget(el, x, y, screen)
  let angle = routeAngle
  if (heading !== undefined) {
    const ahead = screen([here[0] + Math.sin(heading), here[1] - Math.cos(heading)])
    angle = screenAngle(x, y, ...ahead)
  }
  el.toggleAttribute('data-bearing', angle !== undefined)
  if (angle === undefined) {
    el.style.removeProperty('--bearing')
    return
  }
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
        <svg className="route-arrow" viewBox="-22 -22 44 44">
          <path
            fill="white"
            fillRule="evenodd"
            d="
            M-10.7 -7.5 Q-13.6 -15.7 -4.6 -12.6 L18.4 -3.3
            Q24 .1 18.4 3.4 L-2.3 11.9 Q-10.3 14.2 -7.5 5.6
            L-5.2 0 Z M.6 -1.4 Q-2.1 -1.4 -.8 1.3 L9.6 1.3
            Q12.8 0 9.6 -1.2 Z"
          />
        </svg>
      </span>
    </button>
  )
}

// Never treat relative device rotation as a compass or open a second
// permission prompt. Some phones supply north only during a GPS walk.
export function watchCompass(update: (heading?: number) => void) {
  function turn(event: DeviceOrientationEvent) {
    const ios = event as DeviceOrientationEvent & {
      webkitCompassHeading?: number
      webkitCompassAccuracy?: number
    }
    const heading = ios.webkitCompassHeading
    const bearing = heading !== undefined && (ios.webkitCompassAccuracy ?? 0) >= 0
      ? heading
      : event.absolute && event.alpha !== null ? 360 - event.alpha : undefined
    if (bearing === undefined || !(bearing >= 0 && bearing <= 360)) return
    update(((bearing + (screen.orientation?.angle ?? window.orientation ?? 0)) * Math.PI) / 180)
  }
  window.addEventListener('deviceorientation', turn)
  window.addEventListener('deviceorientationabsolute', turn)
  return () => {
    window.removeEventListener('deviceorientation', turn)
    window.removeEventListener('deviceorientationabsolute', turn)
    update()
  }
}
