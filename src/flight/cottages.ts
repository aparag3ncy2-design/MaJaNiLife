import { distance, meterPerPixel, type Point } from '../geo.ts'
import { outline } from './contours.ts'

// A partition runs from a fractional station on the curved facade to a corner
// on the terrace plan. Consecutive courts share the same physical partition.
// The optional number identifies a pool-free room on the following span.
type Boundary = [station: number, x: number, z: number, dryRoom?: number]
type Block = {
  plan: Point[]
  balconies: Point[]
  windows: number[]
  front: Boundary[]
  rear: Boundary[]
  vents: Point[]
  well?: boolean
}
export const cottageOrigin: Point = [480, 1050]
// Roof contours are registered to the terrace and fountains. Keep the casements
// on the flatter parts of each bend so both jambs meet the plaster.
export const cottageBlocks: Block[] = [
  {
    plan: [
      // The suite turns in a broad bow from the upper drive to the
      // first courtyard, then pinches back in beside the light well.
      [364, 1099],
      [369, 1115],
      [380, 1119],
      [398, 1119],
      [407, 1130],
      [421, 1124],
      [442, 1125],
      [456, 1117],
      [453, 1104],
      [442, 1090],
      [416, 1091],
      [403, 1080],
      [381, 1073],
      [371, 1085],
    ],
    balconies: [
      [2.2, 3.45],
      [5.05, 6.35],
    ],
    windows: [0, 1.7, 2.6, 4.4, 5.8, 7.5, 9.5, 11.5, 12.8],
    vents: [
      [424, 1110],
      [431, 1107],
      [386, 1092],
    ],
    well: true,
    front: [
      [0.6, 348, 1115],
      [2.8, 382, 1130],
      [4.66, 417, 1136],
      [6.4, 453, 1132],
    ],
    rear: [
      [9.68, 432, 1071],
      [10.7, 405, 1060],
      [11.75, 382, 1056],
    ],
  },
  {
    plan: [
      [463, 1080],
      [466, 1103],
      [474, 1111],
      [488, 1101],
      [504, 1097],
      [517, 1085],
      [536, 1075],
      [548, 1067],
      [563, 1050],
      [558, 1038],
      [545, 1031],
      [530, 1035],
      [516, 1050],
      [501, 1059],
      [482, 1066],
      [466, 1073],
    ],
    balconies: [
      [2.48, 4.21],
      [4.91, 6.69],
    ],
    windows: [1.3, 3.3, 5.8, 7.9, 10.4, 11.6, 13.3, 14.5],
    vents: [
      [483, 1088],
      [491, 1086],
      [529, 1057],
      [536, 1055],
      [543, 1053],
    ],
    front: [
      [1.62, 469, 1122],
      [2.92, 493, 1114],
      [4.51, 518, 1101],
      [6.03, 542, 1087],
      [7.54, 561, 1066],
    ],
    rear: [
      [11.1, 515, 1024],
      [12.75, 492, 1041],
      [14.4, 469, 1054],
    ],
  },
  {
    plan: [
      [550, 1008],
      [554, 1021],
      [568, 1030],
      [576, 1020],
      [576, 1005],
      [591, 987],
      [584, 978],
      [567, 978],
      [553, 990],
    ],
    balconies: [
      [2.5, 3.9],
      [4.2, 5.5],
    ],
    windows: [1.6, 3.3, 4.7, 6.4, 8.3],
    vents: [
      [567, 994],
      [575, 992],
      [570, 1003],
    ],
    front: [
      [2.65, 583, 1028, 1103],
      [4.08, 586, 1007, 1102],
      [5.35, 598, 980],
    ],
    rear: [
      [7.2, 540, 974],
      [8.5, 531, 990],
      [10, 525, 1011],
    ],
  },
  {
    // Tamara end. The long garden edge runs straight back to the narrow
    // tip. The spa side bows out, then curves inward alongside 1122.
    plan: [
      [561, 970],
      [569, 968],
      [580, 972],
      [587, 975],
      [591, 967],
      [593, 955],
      [594, 944],
      [592, 939],
      [586, 938],
      [578, 945],
      [568, 960],
    ],
    balconies: [[3.9, 5.6]],
    windows: [2.3, 4.6, 6.6, 9.5],
    vents: [[588, 947]],
    front: [
      [4.34, 596, 967, 1101],
      [6.32, 597, 945],
    ],
    rear: [
      [9.13, 566, 942, 1121],
      [10.45, 555, 959],
    ],
  },
]

export function between(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
export function direction(a: Point, b: Point) {
  return Math.atan2(a[1] - b[1], b[0] - a[0])
}
export function advance(p: Point, yaw: number, right: number, out: number): Point {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  return [p[0] + right * c + out * s, p[1] - right * s + out * c]
}
export const curves = (b: Block) => outline(b.plan, cottageOrigin, 10)

export function row(curve: ReturnType<typeof outline>, divisions: Boundary[]) {
  const stops = divisions.map(([station, x, z, dryRoom]) => ({
    dryRoom,
    index: Math.round(station * curve.steps),
    toe: [(x - cottageOrigin[0]) * meterPerPixel, (z - cottageOrigin[1]) * meterPerPixel] as Point,
  }))
  return stops.slice(1).map((end, i) => {
    const start = stops[i]
    const rear: Point[] = []
    const lengths = [0]
    // Trace the recessed ground floor itself, including the wrap at station 0.
    for (let j = start.index; j <= end.index; j++) {
      const { x, z, yaw } = curve.station(j / curve.steps)
      const p = advance([x, z], yaw, 0, -0.39)
      if (rear.length) lengths.push(lengths.at(-1)! + distance(rear.at(-1)!, p))
      rear.push(p)
    }
    const span = lengths.at(-1)!
    function facade(fraction: number): Point {
      const arc = fraction * span
      let k = 1
      while (k < lengths.length - 1 && lengths[k] < arc) k++
      return between(rear[k - 1], rear[k], (arc - lengths[k - 1]) / (lengths[k] - lengths[k - 1]))
    }
    const yaw = direction(start.toe, end.toe),
      width = distance(start.toe, end.toe)
    const gate = between(start.toe, end.toe, 0.5)
    const front = (u: number) => between(start.toe, end.toe, u)
    // Normalized positions in the actual courtyard keep paths and pools inside
    // both partition lines, even on the tight radius of the two northern rooms.
    const at = (u: number, v: number) => between(facade(u), front(u), v)
    return { rear, span, facade, width, gate, yaw, front, at, dryRoom: start.dryRoom }
  })
}

export type Court = ReturnType<typeof row>[number]
export type CourtSide = 'front' | 'rear'

// Rounded pool with a broader end at the room and a taper at the gate.
export function poolRim(court: Court, side: CourtSide) {
  // Leave a clear line from the door to the gate even at the narrow north end.
  const halfWidth = side === 'front' ? 0.14 : 0.164
  return Array.from({ length: 32 }, (_, i) => {
    const t = (i * Math.PI) / 16
    const round = (n: number) => Math.sign(n) * Math.abs(n) ** 0.58
    const depth = round(Math.sin(t))
    return court.at(0.249 + (halfWidth - 0.024 * depth) * round(Math.cos(t)), 0.515 + depth * 0.345)
  })
}
