import { distance, type Point } from '../geo.ts'
import type { ScreenPoint } from './projection.ts'

// Split a preview by ground distance, not by vertex count or screen length.
// The arrow then stays on the same stretch of road through tilt and rotation.
export function previewWalk(track: Point[]) {
  const lengths = track.slice(1).map((pt, i) => distance(track[i], pt))
  let remaining = lengths.reduce((a, b) => a + b, 0) / 2
  for (const [i, length] of lengths.entries()) {
    if (length && remaining <= length) {
      const [x, y] = track[i]
      const t = remaining / length
      const mid: Point = [x + t * (track[i + 1][0] - x), y + t * (track[i + 1][1] - y)]
      return { behind: track.slice(0, i + 1), ahead: [mid, ...track.slice(i + 1)] }
    }
    remaining -= length
  }
  return { behind: [], ahead: track }
}

// GPS directions start at the nearest walkway on every fix. Only paint a
// solid tail if the new start lies along the same plan. Keep one plan in
// memory, never a trail of the guest's GPS positions.
export function walkedPart(plan: Point[], track: Point[]) {
  const i = plan.length - track.length
  if (i < 0 || track.length < 2) return []
  const a = plan[i],
    b = plan[i + 1],
    snap = track[0]
  if (
    distance(a, snap) + distance(snap, b) > distance(a, b) + 1e-6 ||
    track.slice(1).some((pt, j) => distance(pt, plan[i + 1 + j]) > 1e-6)
  )
    return []
  return plan.slice(0, i + 1)
}

// Point at the first visible stretch beyond the glass. Tiny edges and
// duplicate nodes at the GPS snap must not turn the arrow back on itself.
export function guideDirection(ahead: ScreenPoint[], radius: number) {
  const start = ahead[0]
  if (!start || start.depth <= 1) return
  let direction: number | undefined
  for (let i = 1; i < ahead.length; i++) {
    const point = ahead[i]
    const x = point.x - start.x,
      y = point.y - start.y
    const length = Math.hypot(x, y)
    if (length > 0.5) direction = Math.atan2(y, x)
    if (length >= radius || point.depth <= 1) break
  }
  return direction
}
