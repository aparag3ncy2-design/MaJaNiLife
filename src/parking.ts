import type { Point } from './geo.ts'

// The plan numbers the aisles, not the islands. Each planted divider has
// a different number of car bays on either side. The last one bends around
// the circular lobby. Work in the same north-up grid as the walking paths.
function axis(x: number, y: number, yaw: number) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return (along: number, depth: number): Point => [
    x + along * c + depth * s,
    y - along * s + depth * c,
  ]
}
export const lotYaw = 0.56
export const lot = axis(546, 339, lotYaw)
// Inverse of the parking grid. The drive climbs around the ends of the
// same dividers that separate the three rows in the ground plan.
export function parkingGrid(u: number, v: number): Point {
  const c = Math.cos(lotYaw), s = Math.sin(lotYaw)
  return [(u - 546) * c - (v - 339) * s, (u - 546) * s + (v - 339) * c]
}
export const islands = [
  {
    at: (s: number, t: number) => lot(s, t - 13),
    start: 2, end: 122, gateSide: 10, lobbySide: 16, inset: 35,
  },
  {
    at: (s: number, t: number) => lot(s, t + 40),
    start: -39, end: 105, gateSide: 17, lobbySide: 15, inset: 5,
  },
  {
    at: (s: number, t: number) => lot(s, t + 96 + 21 * (1 - s / 106) ** 2),
    start: 0, end: 106, gateSide: 10, lobbySide: 15, inset: 5,
  },
]
// Short bays first, followed by the longer bus bays along the same wall.
const frontage = axis(508, 281, Math.PI / 2 - Math.atan(0.45))
export const strips = {
  guard: { at: axis(586, 209, -0.47), start: 0, end: 18, count: 2, depth: 16, color: '#908e85' },
  gateCars: { at: frontage, start: 0, end: -57, count: 6, depth: 19, color: '#938f85' },
  busParking: { at: frontage, start: -57, end: -107, count: 4, depth: 39, color: '#62747c' },
  golfCarts: {
    at: axis(605, 470, Math.PI / 2 - Math.atan(46 / 180)),
    start: 0, end: -84, count: 14, depth: 14, color: '#78867c',
  },
}
function center({ at, start, end, depth }: (typeof strips)[keyof typeof strips]) {
  return at((start + end) / 2, depth / 2)
}
export const parkingPoints = {
  parkingOne: lot(59, 68),
  parkingTwo: lot(59, 14),
  parkingThree: lot(60, -39),
  gateCars: center(strips.gateCars),
  busParking: center(strips.busParking),
  golfCarts: center(strips.golfCarts),
}
