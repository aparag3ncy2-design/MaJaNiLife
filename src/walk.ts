import { distance, meterPerPixel, type Point } from './geo.ts'

type Reading = { point: Point; accuracy: number; at: number }
export type Fix = Reading & {
  heading?: number // radians clockwise from true north, only while moving
  duration: number
}

export function stationary({ point, accuracy, at }: Reading): Fix {
  return { point, accuracy, at, duration: 0 }
}

// The WebKit simulator can report epoch microseconds. Use milliseconds for
// both freshness checks and the interpolation interval on every platform.
export function fixTime(timestamp: number) {
  return timestamp >= 1e14 ? timestamp / 1000 : timestamp
}

// Stay within observed positions. Some browsers omit both speed and course.
// Compare to the last displayed point so several short steps can add up.
export function walkingFix(
  prev: Fix | undefined,
  reading: Reading,
  speed: number | null,
  course: number | null,
): Fix {
  const { point, at, accuracy } = reading
  const moving = speed != null && Number.isFinite(speed) && speed >= 0.4
  const bearing = moving && course != null && course >= 0 && course < 360
    ? (course * Math.PI) / 180
    : undefined
  if (!prev) {
    const first = stationary(reading)
    if (accuracy <= 20 && bearing !== undefined) first.heading = bearing
    return first
  }
  if (at < prev.at) return prev
  const dt = at - prev.at
  const gap = distance(prev.point, point) * meterPerPixel
  const stopped = speed != null && speed >= 0 && speed < 0.2
  const threshold = moving
    ? Math.max(0.45, Math.min(2, accuracy * 0.12))
    : Math.max(0.9, Math.min(7, accuracy * (stopped ? 0.75 : 0.32)))
  if (gap < threshold || (accuracy > prev.accuracy * 2 && gap < accuracy * 0.8)) {
    const held = { ...prev, at, accuracy }
    return stopped ? stationary(held) : held
  }
  // Reacquisition, jumps and imprecise fixes are positions, not a walk.
  if (
    dt > 10000 ||
    gap > Math.min(40, 5 + dt * 0.006) ||
    accuracy > 20 ||
    prev.accuracy > 20 ||
    stopped
  )
    return stationary(reading)
  const heading = bearing ?? Math.atan2(point[0] - prev.point[0], prev.point[1] - point[1])
  return {
    ...reading,
    heading,
    duration: Math.min(800, Math.max(180, dt * 0.85)),
  }
}

// A finite glide reaches the exact fix, even if the phone skips frames.
export function glide(from: Point, to: Point, t: number): Point {
  if (t >= 1) return to
  const k = 1 - (1 - Math.max(0, t)) ** 2
  return [from[0] + k * (to[0] - from[0]), from[1] + k * (to[1] - from[1])]
}

export function screenAngle(x: number, y: number, aheadX: number, aheadY: number) {
  return (Math.atan2(aheadX - x, y - aheadY) * 180) / Math.PI
}
