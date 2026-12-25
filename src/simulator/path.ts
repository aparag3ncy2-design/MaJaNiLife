import { distance, grid, lawnEntrances, meterPerPixel, nodes, route, type Point } from '../geo.ts'

export const resortPin: Point = [24.4941136, 73.654232]
export type Signal = 'clear' | 'drift' | 'weak' | 'outside'
export const pace = 1.4

function walk(name: string, from: string, to: string) {
  const { path } = route(from, to)
  let length = 0
  const stops = path.map((point, i) => {
    if (i) length += distance(path[i - 1], point) * meterPerPixel
    return { point, at: length }
  })
  return { name, stops, length }
}

export const paths = [
  walk('Reception → Pool', 'reception', 'pool'),
  walk('Gate → Reception', 'gate', 'reception'),
  walk('Reception → Hall', 'reception', 'hall'),
  walk('Lawn → Cottages', 'aravali', 'cottage'),
  walk('Pool → Garden', 'pool', 'santorini'),
  walk('Gate → Pool', 'gate', 'pool'),
]

// Convert the nominal model path to WGS84. Feed the resulting phone readings
// back through the guest map's normal registration and boundary checks.
export function coordinates([x, y]: Point): Point {
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (225331 + y / 256)) / 524288)))
  return [(lat * 180) / Math.PI, ((369408 + x / 256) * 360) / 524288 - 180]
}

export function along(path: (typeof paths)[number], metres: number): Point {
  const { stops } = path
  const i = stops.findIndex((s) => s.at > metres)
  if (i === -1) return stops.at(-1)!.point
  if (!i) return stops[0].point
  const a = stops[i - 1],
    b = stops[i]
  const k = (metres - a.at) / (b.at - a.at)
  return [a.point[0] + (b.point[0] - a.point[0]) * k, a.point[1] + (b.point[1] - a.point[1]) * k]
}

export function sample(truth: Point, signal: Signal, tick: number, moving: boolean) {
  const drift = signal === 'drift'
  // Deterministic offsets make the same noisy section reproducible on replay.
  const raw: Point = drift
    ? [
        truth[0] + (6 * Math.sin(tick * 0.6)) / meterPerPixel,
        truth[1] + (4 * Math.cos(tick * 0.41)) / meterPerPixel,
      ]
    : truth
  const [latitude, longitude] = signal === 'outside' ? [19.076, 72.8777] : coordinates(raw)
  return {
    latitude,
    longitude,
    accuracy: signal === 'weak' ? 95 : drift ? 14 : 4,
    heading: null,
    speed: moving ? (drift ? null : pace) : 0,
  }
}

export function parsePin(text: string) {
  if (!/^[+-]?\d+(?:\.\d+)?(?:\s*,\s*|\s+)[+-]?\d+(?:\.\d+)?$/.test(text.trim())) return
  const values = text
    .trim()
    .split(/[,\s]+/)
    .map(Number)
  if (
    values.length !== 2 ||
    !values.every(Number.isFinite) ||
    Math.abs(values[0]) > 85 ||
    Math.abs(values[1]) > 180
  )
    return
  return grid(values[0], values[1])
}

export function nearestStop(point: Point) {
  const subset = {
    'Main Gate': nodes.gate,
    Reception: nodes.reception,
    'Imperial Hall': nodes.hall,
    'Aravali Lawn': lawnEntrances.map((key) => nodes[key]).reduce((a, b) =>
      distance(point, a) < distance(point, b) ? a : b,
    ),
    Cottages: nodes.cottage,
    'Infinity Pool': nodes.pool,
    'Necklace Garden': nodes.necklace,
    'Santorini Garden': nodes.santorini,
    'Rooms & Suites': nodes.rooms,
    'Tamara Spa': nodes.spa,
    Parking: nodes.parking,
  }
  return Object.entries(subset)
    .map(([name, pin]) => ({ name, metres: distance(point, pin) * meterPerPixel }))
    .sort((a, b) => a.metres - b.metres)[0]
}
