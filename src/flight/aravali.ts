import type { Point } from '../geo.ts'

// Depth runs south from the lawn to the spa road. The two side flights
// follow the same curved ledges. The plan gives the tread count, not heights.
export const lawnRise = 1.35
export const lawnRun = 22
export const flightDepth = 7
export const lawnFlights = [3, lawnRun - flightDepth]
export function lawnEdge(x: number) {
  const dx = x - 691
  return 926 + 0.14 * dx - 0.003 * dx * dx
}
export function lawnStair(x: number, depth: number): Point {
  return [x, lawnEdge(x) + depth]
}

// Ease the grass into the upper ledge. Keep the road and both landings
// level and the grade under each flight aligned with the walking surface.
export function lawnGrade(x: number, y: number) {
  if (x <= 650 || x >= 732 || y <= 850 || y >= 951) return 0
  const d = y - lawnEdge(x)
  const ease = (t: number) => t >= 1 ? 1 : t * t * (3 - 2 * t)
  let level = 1
  for (const start of lawnFlights) {
    level -= 0.5 * Math.min(1, Math.max(0, (d - start) / flightDepth))
  }
  return level * lawnRise * ease((y - 850) / 67) * ease((41 - Math.abs(x - 691)) / 15)
}
