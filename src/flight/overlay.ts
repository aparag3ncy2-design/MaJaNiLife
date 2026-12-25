import { labelCenter, mapToolsBounds, type VisibleLabel } from '../labels'
import type { MapProps } from '../Map'
import { distance, meterPerPixel, position, type Point } from '../geo'
import { parkingPoints } from '../parking'
import { orientMarker } from '../LocationMarker'
import { places } from '../places'
import { groundHeight, markerHeight, roomHeight, world } from './registration'
import type { MapPose } from './navigation'
import { line, perspective, type ScreenPoint, type Viewport } from './projection'
import { guideDirection, previewWalk, walkedPart } from './routeGuide'

const pins = places.map((place) => {
  const [x, z] = world(position(place.location))
  return { place, x, z, y: markerHeight(place.location) }
})
const neighbor = pins.map(({ place }) => {
  const id = place.id === 'reception' ? 'imperial' : place.id === 'pool' ? 'rooms' : ''
  return id ? pins.findIndex((pin) => pin.place.id === id) : -1
})
const ring = Array.from({ length: 48 }, (_, i) => [
  Math.cos((i * Math.PI) / 24),
  Math.sin((i * Math.PI) / 24),
])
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
  const area = frame.querySelector<SVGPathElement>('.uncertainty')!
  const route = frame.querySelector<SVGPathElement>('#ground-route')!
  const solid = frame.querySelector<SVGPathElement>('.route-solid')!
  const dashed = frame.querySelector<SVGPathElement>('.route-ahead')!
  const cutout = frame.querySelector<SVGEllipseElement>('#route-window ellipse')!
  const guide = frame.querySelector<HTMLElement>('.route-guide')!
  let plan: Point[] = []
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
    const user = fix && frame.querySelector<HTMLButtonElement>('.you')
    if (user && point && point.depth > 1 && here && ground && fix) {
      placeButton(user, point.x, point.y)
      orientMarker(user, fix, here, [point.x, point.y], (pt) => {
        const pos = screen(...world(pt), level)
        return [pos.x, pos.y]
      })
      area.setAttribute(
        'd',
        line(
          ring.map(([x, z]) =>
            screen(ground[0] + fix.accuracy * x, ground[1] + fix.accuracy * z, level),
          ),
          true,
        ),
      )
    } else {
      if (user) show(user, false)
      area.removeAttribute('d')
    }
    let entrance: ScreenPoint | undefined
    let guided = false
    let showGuide = false
    // Zooming out can put a guest well off the walkway under the marker.
    // In that case keep the blue GPS dot and preview the actual path.
    const live =
      track?.length &&
      state.origin === 'live' &&
      fix &&
      distance(track[0], fix.point) * meterPerPixel < 6
    if (!live && plan.length) plan = []
    if (track?.length) {
      const { behind, ahead } = live
        ? { behind: walkedPart(plan, track), ahead: track }
        : previewWalk(track)
      if (live && !behind.length) plan = track
      const project = (pt: Point) => {
        const groundPoint = world(pt)
        return screen(...groundPoint, groundHeight(...groundPoint) + 0.25)
      }
      const tail = behind.map(project)
      const next = ahead.map(project)
      const start = next[0]
      route.setAttribute('d', line([...tail, ...next]))
      solid.setAttribute('d', line([...tail, start]))
      dashed.setAttribute('d', line(next))
      routeEnd(ends[0], tail[0] ?? start)
      entrance = next.at(-1)!
      routeEnd(ends[1], entrance)

      // Leave the destination clear on a short walk. At a distant GPS fix
      // preserve the blue dot separately, without drawing across buildings.
      const clearance = Math.hypot(entrance.x - start.x, entrance.y - start.y)
      const disc = Math.min(
        116,
        Math.max(54, Math.min(w, h) * 0.16),
        Math.max(36, clearance * 1.35),
      )
      const direction = guideDirection(next, disc / 2)
      if (direction !== undefined && (clearance > 20 || entrance.depth <= 1)) {
        const near =
          live &&
          point &&
          point.depth > 1 &&
          Math.hypot(point.x - start.x, point.y - start.y) < disc * 0.38
        const center = near ? point : start
        guided = !!near
        showGuide = true
        guide.style.setProperty('--disc', disc.toFixed(2) + 'px')
        guide.style.setProperty('--direction', direction + 'rad')
        placeButton(guide, center.x, center.y)
        // Keep the line out of the arrow even on browsers that don't blur
        // the map behind translucent layers.
        cutout.setAttribute(
          'transform',
          `translate(${center.x} ${center.y}) rotate(22) scale(${disc})`,
        )
      }
    }
    if (!showGuide && guide.style.visibility === 'visible') {
      show(guide, false)
      cutout.setAttribute('transform', 'scale(0)')
    }
    user?.toggleAttribute('data-guided', guided)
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
  return { paint, measureLabels }
}
