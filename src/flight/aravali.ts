import type { Point } from '../geo.ts'

// Depth runs downhill from the lawn to the spa road. Keep the estimated
// rise. The plan shows the runs and landings, but gives no spot heights.
export const lawnRise = 1.35
export const lawnRun = 22
export const flightDepth = 7
export const lawnFlights = [3, lawnRun - flightDepth]
export const lawnCenter = 691
export const lawnHalfWidth = 15
export const lawnLedge = 7
export const lawnLanding = lawnFlights[0] + flightDepth

// Follow the fan in RESORT LAYOUT. The two flights spread apart as they
// descend. Both the tread edges and the route use this same projection.
export function lawnEdge(x: number) {
  const dx = x - lawnCenter
  return 926 + 0.14 * dx - 0.008 * dx * dx
}
const fan = (depth: number) => 1 + 0.22 * depth / lawnRun
export function lawnStair(x: number, depth: number): Point {
  const u = lawnCenter + (x - lawnCenter) * fan(depth)
  return [u, lawnEdge(u) + depth]
}

// The rounded returns extend sideways from the mid-landing and curl
// back into the two outside edges at the foot of the stairs.
export function lawnWing(depth: number) {
  const t = (depth - lawnLanding) / (lawnRun - lawnLanding)
  return 3 * (1 - t) + 5 * Math.sqrt(Math.max(0, 4 * t * (1 - t)))
}

export function lawnRecess(x: number, y: number) {
  const d = y - lawnEdge(x)
  if (d <= 2 || d >= lawnRun) return false
  // Allow for soil triangles crossing the curved shoulders at the break.
  const half = d >= lawnLanding - 3 ? lawnHalfWidth + 7 : lawnHalfWidth
  return Math.abs(x - lawnCenter) < (half + 2) * fan(d)
}

// Keep a level stretch of grass behind the stair head. Blend back into
// the adjoining lawn well away from the first tread.
export function lawnGrade(x: number, y: number) {
  if (x <= 628 || x >= 732 || y <= 810 || y >= 951) return 0
  const d = y - lawnEdge(x)
  if (d >= lawnRun - 1e-8) return 0
  const ease = (t: number) => t >= 1 ? 1 : t * t * (3 - 2 * t)
  let level = 1
  for (const start of lawnFlights) {
    level -= 0.5 * Math.min(1, Math.max(0, (d - start) / flightDepth))
  }
  return level * lawnRise * ease((y - 810) / 73) * ease((x - 628) / 24) * ease((732 - x) / 22)
}
