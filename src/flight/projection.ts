import type { MapPose } from './navigation'
import type { Point } from '../geo.ts'
import { groundHeight } from './registration.ts'

export type Viewport = {
  w: number
  h: number
  fov: number
  offsetX: number
  offsetY: number
  top: number
  bottom: number
}
export const rad = Math.PI / 180
export function overview(view: Viewport, northUp = false): MapPose {
  const portrait = view.h >= view.w
  if (portrait && !northUp) {
    // Frame the curved cottages and the full guest wing above the lower controls.
    // Taller phones need a greater distance to fit the same east-west span.
    return {
      x: -4,
      z: 54 + Math.max(0, Math.min(19, (750 - view.h) * 0.11)),
      yaw: -21,
      pitch: 45,
      distance: Math.max(300, (view.h / view.w) * 143),
    }
  }
  if (!northUp) {
    // Match the printed plan on wider screens, with the highway along
    // the bottom, the entrance at left and the guest wings at right.
    return {
      x: view.h < 520 ? -12 : 0,
      z: 0,
      yaw: -114,
      pitch: 54,
      distance: Math.max(235, (view.h / view.w) * 312 + 48),
    }
  }
  return {
    x: 0,
    z: portrait ? 52 : 31,
    yaw: 0,
    pitch: portrait ? 35 : 38,
    distance: portrait ? Math.max(254, (view.h / view.w) * 115) : 350,
  }
}
export function perspective(v: Viewport, p: MapPose) {
  const focal = v.h / (2 * Math.tan((v.fov * rad) / 2))
  const cx = v.w / 2 + v.offsetX,
    cy = v.h / 2 + v.offsetY
  const c = Math.cos(p.yaw * rad),
    s = Math.sin(p.yaw * rad)
  const ct = Math.cos(p.pitch * rad),
    st = Math.sin(p.pitch * rad)
  // Same basis as PerspectiveCamera.lookAt. Use depth in camera metres for
  // clipping vector overlays at the near plane, even at the lowest tilt.
  return (x: number, z: number, y = 0) => {
    const dx = x - p.x,
      dz = z - p.z
    const along = s * dx + c * dz
    const depth = p.distance - along * ct - y * st
    const k = focal / Math.max(1, depth)
    return {
      x: cx + k * (c * dx - s * dz),
      y: cy + k * (along * st - y * ct),
      depth,
      nearX: cx + focal * (c * dx - s * dz),
      nearY: cy + focal * (along * st - y * ct),
    }
  }
}
export type ScreenPoint = ReturnType<ReturnType<typeof perspective>>

// Clip at near depth before joining points. A pan past a route must never
// draw the hidden section mirrored over the visible part of the resort.
export function line(points: ScreenPoint[], closed = false) {
  if (!points.length) return ''
  const xy = (p: Pick<ScreenPoint, 'x' | 'y'>) => p.x.toFixed(2) + ',' + p.y.toFixed(2)
  let prev = points[0]
  let d = prev.depth >= 1 ? 'M' + xy(prev) : ''
  for (let i = 1; i < points.length + (closed ? 1 : 0); i++) {
    const p = points[i % points.length]
    if (p.depth >= 1 !== prev.depth >= 1) {
      const t = (1 - prev.depth) / (p.depth - prev.depth)
      const k = 1 - t
      const edge = xy({ x: k * prev.nearX + t * p.nearX, y: k * prev.nearY + t * p.nearY })
      d += (prev.depth >= 1 ? 'L' : closed && d ? 'L' : 'M') + edge
    }
    if (p.depth >= 1) d += 'L' + xy(p)
    prev = p
  }
  return closed && d ? d + 'Z' : d
}

// Solve the perspective inequalities for each point, leaving room for
// the live dot, the destination marker and the route card on small phones.
// The final point is the destination pin. A room sits above the outdoor path.
export function frameRoute(v: Viewport, points: Point[], pinHeight = 0): MapPose {
  const xs = points.map((p) => p[0]),
    zs = points.map((p) => p[1])
  const x = (Math.min(...xs) + Math.max(...xs)) / 2,
    z = (Math.min(...zs) + Math.max(...zs)) / 2
  // Between room search and directions, even a portrait phone can have
  // more width than height to show the walk from the gate.
  const landscape = v.w > v.h || (pinHeight > 0 && v.w > v.h - v.top - v.bottom)
  const yaw =
    landscape && Math.max(...zs) - Math.min(...zs) > Math.max(...xs) - Math.min(...xs) ? 90 : 0
  const pitch = landscape ? 52 : v.h < 650 ? 62 : 72
  const focal = v.h / (2 * Math.tan((v.fov * rad) / 2))
  const availableX = Math.max(40, v.w / 2 - 50),
    availableY = Math.max(
      35,
      (v.h - v.bottom - v.top) * 0.5 - (landscape ? 32 : v.h < 650 ? 42 : 53),
    )
  let distance = 68
  const sin = Math.sin(pitch * rad)
  const cos = Math.cos(pitch * rad)
  for (const [i, [a, b]] of points.entries()) {
    const elevation = i === points.length - 1 && pinHeight ? pinHeight : groundHeight(a, b)
    const across = yaw === 0 ? a - x : z - b
    const along = yaw === 0 ? b - z : a - x
    const depth = along * cos + elevation * sin
    distance = Math.max(
      distance,
      depth +
        focal *
          Math.max(
            Math.abs(across) / availableX,
            (Math.abs(along * sin - elevation * cos) + 4.5) / availableY,
          ),
    )
  }
  return { x, z, distance, yaw, pitch }
}
