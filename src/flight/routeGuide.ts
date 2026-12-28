import type { ScreenPoint } from './projection.ts'
import { screenAngle } from '../walk.ts'

// Only use the mapped walk for a direction when the phone can't report a
// heading. Look past the marker and the tiny segments at a snapped junction.
export function routeBearing(start: ScreenPoint, path: ScreenPoint[]) {
  if (start.depth <= 1) return
  let angle: number | undefined
  for (const point of path) {
    const length = Math.hypot(point.x - start.x, point.y - start.y)
    if (length > 0.5) angle = screenAngle(start.x, start.y, point.x, point.y)
    if (length >= 23 || point.depth <= 1) break
  }
  return angle
}
