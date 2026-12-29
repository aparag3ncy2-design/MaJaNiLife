import { landmarks, meterPerPixel, type Landmark, type Point } from '../geo.ts'
import { spaRoofHeight } from './pavilion.ts'
import { lawnGrade } from './aravali.ts'
import { arrivalHeight } from './arrival.ts'
import { passageEast, passageRise, passages, passageWest } from './passagePlan.ts'

// Keep fractional pixels from GPS and path snapping in the north-up grid.
export function world([u, v]: Point): [number, number] {
  return [(u - 640) * meterPerPixel, (v - 830) * meterPerPixel]
}

// Room blocks A and B, in survey pixels measured to the water's edge.
export const roomFountains = [
  [646, 1098, 12],
  [604, 1308, 10],
] as const

// The pool sits below the cottage walk. Share the retaining-wall outline with
// the model so location and route overlays follow the terrace in a tilted view.
// The poolside photographs put the wall about one and a half times as
// high as the refreshment counter. Elevations are estimates in metres.
export const terraceHeight = 5.05
export const gardenLevel = terraceHeight + passageRise
export const roundGarden: Point = landmarks.necklace
export const lawnRadius = 5.46
export const lawnDrop = 0.48
export const terraceFront: Point[] = [
  [333, 1113],
  [346, 1129],
  [385, 1151],
  [436, 1151],
  [448, 1157],
  [448, 1174],
  [459, 1189],
  [478, 1191],
  [492, 1180],
  [493, 1166],
  [484, 1142],
  [522, 1123],
  [556, 1107],
  [577, 1080],
  [595, 1035],
  [604, 978],
  [610.5, 955.7],
  [612, 938],
]
export const terrace: Point[] = [
  ...terraceFront,
  // Turn the rail into a transverse paving joint at the 1101 entrance.
  // A short tangent on each side keeps the slab out of the curved drive.
  [611.5, 936.5],
  [609, 936],
  [591, 932.5],
  [588, 933],
  [586, 936],
  [585, 942],
  [580, 947],
  // The paved apron meets the lane all the way round the rear gates.
  [545, 922],
  [521, 937],
  [512, 964],
  [503, 994],
  [493, 1013],
  [478, 1027],
  [456, 1037],
  [425, 1043],
  [381, 1050],
  // Round the lower paving back into the bank at the level landing.
  [361, 1098],
  [345, 1103],
  [336, 1106],
]
const [lawnX, lawnZ] = world(roundGarden)
const boundary = terrace.map(world)
function signedDistance(x: number, z: number, outline: Point[]) {
  let inside = false,
    distanceSq = Infinity
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = outline[j],
      [c, d] = outline[i]
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b)) inside = !inside
    const u = c - a,
      v = d - b
    const t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v)))
    distanceSq = Math.min(distanceSq, (x - a - t * u) ** 2 + (z - b - t * v) ** 2)
  }
  return (inside ? 1 : -1) * Math.sqrt(distanceSq)
}

// Carry the lower shoulder around the two tips of the paved walk.
const upperGarden: Point[] = [
  [268, 1100],
  [307, 1120],
  [325, 1118],
  [345, 1109],
  [357, 1101],
  [360, 1093],
  [383, 1067],
  [445, 1065],
  [515, 1036],
  [542, 963],
  [595, 932],
  [590, 916],
  [548, 878],
  [500, 860],
  [465, 879],
  [382, 975],
]
// The upper walk runs INTO the rear of the cottages. Its exposed edge meets
// each stair square-on. The other side runs out flush onto Amangiri Bagh.
const innerEdge: Point[] = [
  [359, 1061], [361, 1066], [366, 1071], [375, 1077], [400, 1094], [429, 1092],
  [441, 1086.6], passageWest.at(-1)!, [453, 1081.4],
  [478, 1071], [506, 1051], [523, 1034.4],
  [525.5, 1023], passageEast.at(-1)!, [528.5, 1011],
  [555, 1009], [562, 989], [563, 961], [571, 950], [570, 937],
]
export const gardenEdge: Point[] = [
  [568, 930], [565, 926], [561, 924], [555, 923], [548, 923],
  [540, 925], [534, 928], [529, 932], [524, 938], [520, 945],
  [517, 953], [512, 972], [507, 989], [501, 1003], [494, 1013],
  [484, 1022], [472, 1030], [456, 1036], [441, 1039], [425, 1041],
  [388, 1046], [373, 1049], [366, 1051], [362, 1054], [360, 1057],
  innerEdge[0],
]
export const upperWalk = [...innerEdge, ...gardenEdge.slice(0, -1)]
const upperBoundary = upperWalk.map(world)
// Project an outdoor location onto the local stair profile. Use the plan
// here so looking up a height never requires loading Three.js.
const passageGrades = passages.map(({ path, levels, width }) => {
  const points = path.map(world)
  let length = 0
  const parts = points.slice(1).map(([x, z], i) => {
    const [a, b] = points[i]
    const span = Math.hypot(x - a, z - b)
    const start = length
    length += span
    return { a, b, start, span, dx: (x - a) / span, dz: (z - b) / span }
  })
  return (x: number, z: number) => {
    let nearest = Infinity, fraction = 0
    for (const { a, b, dx, dz, start, span } of parts) {
      const along = Math.min(span, Math.max(0, (x - a) * dx + (z - b) * dz))
      const d = Math.hypot(x - a - along * dx, z - b - along * dz)
      if (d < nearest) {
        nearest = d
        fraction = (start + along) / length
      }
    }
    if (nearest > width(fraction) / 2 + 0.1) return
    const t = fraction * (levels.length - 1)
    const i = Math.floor(t)
    return terraceHeight + levels[i] + (t - i) * (levels[Math.ceil(t)] - levels[i])
  }
})
// Keep the bank underneath the two flights. The steep part of the rise
// stays within the buildings. At the far bend it eases out into the lane.
const plateau: Point[] = [
  [287, 1051], [319, 1057], [349, 1067], [389, 1061], [428, 1052],
  [451, 1048], [483, 1036], [502, 1018], [516, 993], [531, 955],
  [552, 938], [572, 936], [567, 894], [520, 869], [483, 882], [385, 978],
]
const smooth = (t: number) => t * t * (3 - 2 * t)
const ease = (t: number) => smooth(Math.min(1, Math.max(0, t)))
export const gardenBounds = { west: 210, east: 735, north: 810, south: 1310 }

// Keep the long centre of each incline linear, rounding off only
// the first and last fifth so cars do not crest a steep hump.
function ramp(t: number) {
  const end = Math.max(0, Math.min(t, 1 - t))
  const rise = end < 0.2 ? end * end / 0.32 : (end - 0.1) / 0.8
  return t < 0.5 ? rise : 1 - rise
}

function cottageDrive(u: number, v: number) {
  if (u < 555 || u >= 682 || v >= 955) return 0
  // The lawn drive runs south then turns east around a quarter circle.
  // Grade it along the bend, keeping the two sides level across the lane.
  // The straight at the palms continues tangentially into the same curve.
  const dx = 682 - u, dz = v - 866
  const radius = Math.hypot(dx, Math.max(0, dz))
  const along = dz < 0 ? dz : 71 * Math.atan2(dz, dx)
  const loop = ramp(Math.min((along + 52) / 86, (104 - along) / 54))
  // Finish the climb before the cobbled fork. Carry one level across
  // the junction and through the entire opening onto the cottage walk.
  const fork = 1 - ease((Math.abs(along - 47) - 13) / 14)
  const grade = loop + (fork - loop) * ease((radius - 76) / (18 - 9 * fork))
  return grade * ease((radius - 29) / 29) * ease((955 - v) / 15) * ease((u - 555) / 25)
}

export function gardenHeight(u: number, v: number) {
  if (v < 770) return arrivalHeight(u, v)
  const { west, east, north, south } = gardenBounds
  if (u <= west || u >= east || v <= north || v >= south) return 0
  // Keep the garden bank behind the cottage buildings.
  const slope = 1 + signedDistance(u, v, upperGarden) / 56
  const t = Math.max(0, Math.min(1, slope, (606 - u) / 11, (v - 835) / 25))
  const shoulder = Math.min(1, Math.max(0, (387 - u) / 80))
  const bank = 1 + signedDistance(u, v, plateau) / (14 + 39 * shoulder)
  const upper = Math.max(0, Math.min(1, bank, (585 - u) / 14, t))
  // The rounded west end, road fork and sitting area form one landing.
  // Let the road descend along the wood, leaving the inset lawn and pool clear.
  const landing = ease((u - 250) / 44) * ease((v - 1050) / 45)
    * ease((1310 - v) / 108) * ease((458 - u) / 10)
  const level = terraceHeight * Math.max(smooth(t), cottageDrive(u, v), landing) + passageRise * smooth(upper)
  // The west bend climbs around the rounded suite. Grade by angle so
  // both sides of the road rise together, then blend back into the bank.
  if (u > 267 && u < 354 && v > 1025 && v < 1120) {
    const turn = Math.atan2(1101 - v, 365 - u)
    const road = terraceHeight + passageRise * ramp(turn / 0.995)
    const blend = ease((u - 267) / 26) * ease((354 - u) / 18)
      * ease((v - 1025) / 25) * ease((1120 - v) / 8)
    // End the rise before the first paving joint, including the inside
    // corner where the rounded suite projects back toward the upper bank.
    const apron = ease((u - 323) / 12) * ease((v - 1088) / 12)
    const bend = level + blend * (road - level)
    return bend + (terraceHeight - bend) * apron
  }
  return Math.max(lawnGrade(u, v), level)
}

export function groundHeight(x: number, z: number): number {
  const garden = gardenHeight(640 + x / meterPerPixel, 830 + z / meterPerPixel)
  if (x < -95 || x > -2 || z < 19 || z > 103) return garden
  if (signedDistance(x, z, upperBoundary) >= 0) return gardenLevel
  for (const project of passageGrades) {
    const level = project(x, z)
    if (level !== undefined) return level
  }
  const intoLawn = lawnRadius - Math.hypot(x - lawnX, z - lawnZ)
  if (intoLawn > 0) return terraceHeight - lawnDrop * Math.min(1, intoLawn / 0.9)
  // Blend over the wall edge so a noisy fix cannot jump a whole storey.
  const signed = signedDistance(x, z, boundary)
  const grade = Math.max(0, Math.min(1, 0.5 + signed / 1.5))
  return Math.max(garden, terraceHeight * grade)
}

// Subdivide only the approach where a single link crosses a curved incline.
// Keep the original turn points for distances and navigation instructions.
export function routeSurface(track: Point[]) {
  const samples: [number, number, number][] = []
  for (const [i, point] of track.entries()) {
    const [x, z] = world(point)
    const previous = samples.at(-1)
    if (previous && (point[1] < 440 || track[i - 1][1] < 440)) {
      const [a, b] = previous
      const n = Math.ceil(Math.hypot(x - a, z - b) / 1.25)
      for (let j = 1; j < n; j++) {
        const u = a + (x - a) * j / n, v = b + (z - b) * j / n
        samples.push([u, v, groundHeight(u, v)])
      }
    }
    samples.push([x, z, groundHeight(x, z)])
  }
  return samples
}

// Tip heights in metres above the model origin. Allow a little clearance over
// roofs, terraces, parked cars and tall planting around the garden walks.
const raised: Partial<Record<Landmark, number>> = {
  gate: 4,
  parkingThree: 3.6,
  parking: 1.8,
  lobby: 14.8,
  dining: 7.4,
  cafe: 9.8,
  roof: 13.7,
  hall: 13,
  lawnNorth: 1.8,
  lawnSouth: 1.85,
  cottages: terraceHeight + 11.7,
  gardenWest: gardenLevel + 0.5,
  villasEast: terraceHeight + 10.8,
  villasWest: terraceHeight + 11.7,
  spa: spaRoofHeight + 0.6,
  wing: 17,
  northWing: 17.6,
  endWing: 21.25,
  recreation: 17,
  emeraldHall: 17,
  amphitheatre: 1.6,
  necklace: terraceHeight - lawnDrop + 0.5,
  entryWing: 1.8,
  bend: 4.8,
}

export function markerHeight(id: Landmark): number {
  const [u, v] = landmarks[id]
  return arrivalHeight(u, v) + (raised[id] ?? 0.5)
}

// Position a room marker above the roof of its bay, away from the taller domes.
export function roomHeight(id: Landmark): number {
  if (id === 'northWing') return 13
  if (id === 'endWing') return 17
  // The far bend is full height. Allow for the middle rooftop equipment.
  return terraceHeight + (id === 'villasEast' ? 10.95 : 11.4)
}
