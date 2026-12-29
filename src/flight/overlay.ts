import { labelCenter, mapToolsBounds, type VisibleLabel } from '../labels'
import type { MapProps } from '../Map'
import { position, type Point } from '../geo'
import { parkingPoints } from '../parking'
import { orientMarker } from '../LocationMarker'
import { places } from '../places'
import { groundHeight, markerHeight, roomHeight, routeSurface, world } from './registration'
import type { MapPose } from './navigation'
import { line, perspective, type ScreenPoint, type Viewport } from './projection'
import { routeBearing } from './routeGuide'

const pins = places.map((place) => {
  const [x, z] = world(position(place.location))
  return { place, x, z, y: markerHeight(place.location) }
})
const neighbor = pins.map(({ place }) => {
  const id = place.id === 'reception' ? 'imperial' : place.id === 'pool' ? 'rooms' : ''
  return id ? pins.findIndex((pin) => pin.place.id === id) : -1
})
const show = (el: HTMLElement, visible: boolean) => {
  const value = visible ? 'visible' : 'hidden'
  if (el.style.visibility !== value) el.style.visibility = value
}
function placeButton(el: HTMLElement, x: number, y: number) {
  el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0)'
  show(el, true)
}
export function overlay(frame: HTMLElement) {
  const buttons = Array.from(frame.querySelectorAll<HTMLButtonElement>('.pin'))
  const route = frame.querySelector<SVGPathElement>('#ground-route')!
  const approach = frame.querySelector<SVGPathElement>('.route-approach')!
  let lastTrack: Point[] | undefined
  let surface: ReturnType<typeof routeSurface> = []
  let bearing: number | undefined
  let orient: (() => void) | undefined
  // A compass update only turns the arrow. Leave the GPU and camera alone.
  function setCompass(heading?: number) {
    bearing = heading
    orient?.()
  }
  const ends = frame.querySelectorAll<SVGCircleElement>('.path circle')
  const compass = frame.parentElement!.querySelector<HTMLElement>('.north')
  // Read widths only after a layout or typeface change, never in the camera loop.
  let radii: number[] = []
  let tools: ReturnType<typeof mapToolsBounds>
  function measureLabels() {
    radii = buttons.map((button) => (button.lastElementChild as HTMLElement).offsetWidth / 2)
    tools = mapToolsBounds(frame)
  }
  const shown: VisibleLabel[] = []
  function routeEnd(el: SVGCircleElement, p: ScreenPoint | undefined) {
    el.style.display = p && p.depth > 1 ? '' : 'none'
    if (p) {
      el.setAttribute('cx', String(p.x))
      el.setAttribute('cy', String(p.y))
    }
  }
  function paint(p: MapPose, v: Viewport, state: MapProps, here?: Point) {
    const screen = perspective(v, p)
    const { w, h } = v
    const { track, fix, roomPin } = state
    const parkingOverview = state.active?.id === 'parking' && !track
    const active = parkingOverview ? undefined : state.active
    if (compass) compass.style.transform = 'rotate(' + p.yaw + 'deg)'
    const ground = here && world(here)
    const level = ground ? groundHeight(...ground) : 0
    const point = ground && fix && screen(...ground, level)
    let entrance: ScreenPoint | undefined
    let direction: number | undefined
    if (track?.length) {
      if (lastTrack !== track) {
        surface = routeSurface(track)
        lastTrack = track
      }
      const path = surface.map(([x, z, h]) => screen(x, z, h))
      const live = state.origin === 'live' && point
      const start = live || path[0]
      entrance = path.at(-1)!
      // Keep the measured GPS position separate from the nearest mapped
      // path. A short dashed link closes a gap without moving the arrow.
      route.setAttribute('d', line(path))
      if (live) {
        approach.setAttribute('d', line([live, path[0]]))
        direction = routeBearing(live, path)
      } else approach.removeAttribute('d')
      routeEnd(ends[0], start)
      routeEnd(ends[1], entrance)
    } else if (route.hasAttribute('d')) {
      route.removeAttribute('d')
      approach.removeAttribute('d')
    }
    const user = fix && frame.querySelector<HTMLButtonElement>('.you')
    orient = undefined
    if (user && point && point.depth > 1 && here && fix) {
      placeButton(user, point.x, point.y)
      orient = () => orientMarker(user, fix.heading ?? bearing, here, [point.x, point.y], (pt) => {
        const pos = screen(...world(pt), level)
        return [pos.x, pos.y]
      }, direction)
      orient()
    } else if (user) show(user, false)
    shown.length = 0
    for (let i = 0; i < pins.length; i++) {
      const { place, x, z, y } = pins[i]
      const r = radii[i]
      const el = buttons[i]
      if (
        parkingOverview
          ? !(place.id in parkingPoints)
          : active
            ? (track && !roomPin) || place.id !== active.id
            : state.roomView ||
              (place.id === 'parking' && p.distance <= 111) ||
              (place.id === 'rooms' && p.distance <= 225) ||
              (place.rank === 1 && p.distance > 225) ||
              (place.rank === 3 && p.distance > 111) ||
              (place.rank === 2 && p.distance > 202)
      ) {
        show(el, false)
        continue
      }
      const pt =
        roomPin && active
          ? screen(...world(roomPin.point), roomHeight(active.location))
          : active && active.location !== place.location
            ? screen(...world(position(active.location)), markerHeight(active.location))
            : screen(x, z, y)
      const { x: px, y: py } = pt
      const edge = active ? 3 : 19
      const underControls = py < v.top + 40 || py > h - v.bottom - (fix && px > w - 150 ? 50 : 4)
      if (
        pt.depth <= 1 ||
        px < edge ||
        px > w - edge ||
        py < 0 ||
        py > h ||
        (!active && underControls)
      ) {
        show(el, false)
        continue
      }
      const j = neighbor[i]
      const adjacent = pins[j]
      let center = active
        ? Math.min(w - r - 8, Math.max(r + 8, px))
        : labelCenter(
            px,
            py,
            r,
            w,
            shown,
            point && point.depth >= 1 ? point : undefined,
            tools,
            adjacent ? { ...screen(adjacent.x, adjacent.z, adjacent.y), r: radii[j] } : undefined,
          )
      if (center === null) {
        show(el, false)
        continue
      }
      // Keep the label above the pin on a horizontal walk when it fits.
      // Otherwise put it beside the pin, away from the entrance.
      if (roomPin) {
        const limit = w + v.offsetX * 2
        const left = px >= 2 * r + 28
        const right = limit - px >= 2 * r + 28
        let side = 0
        if (entrance && (left || right) && (py < v.top + 54 || entrance.y < py - 24)) {
          side = right && (!left || entrance.x < px) ? 1 : -1
          center = px + side * (r + 21)
        } else center = Math.min(center, limit - r - 8)
        el.style.setProperty('--room-lift', side ? '2px' : '42px')
      }
      shown.push({ x: px, y: py, center, r })
      // Leave the exact ground position unobstructed if the guest arrives at this venue.
      const lift =
        !roomPin && point && point.depth > 1 && Math.hypot(px - point.x, py - point.y) < 48 ? 59 : 0
      placeButton(el, px, py - lift)
      const label = el.lastElementChild as HTMLElement
      label.style.transform = 'translateX(' + (center - px).toFixed(1) + 'px)'
    }
  }
  return { paint, measureLabels, setCompass }
}
