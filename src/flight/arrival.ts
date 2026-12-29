import { parkingGrid } from '../parking.ts'

// Relative relief inferred from the uphill view. The established resort
// plateau stays at zero. These are visual grades, not surveyed elevations.
export const entranceYaw = -144 * Math.PI / 180
export const entranceLevel = -9
const charging = -5.6, middle = -2.8
function ease(t: number) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)
}
export function highwayHeight(v: number) {
  return entranceLevel * (1 - ease((v - 440) / 330))
}

export function arrivalHeight(u: number, v: number) {
  if (v >= 770) return 0
  const base = highwayHeight(v)
  // Offset from the highway in the plan grid. Leave the whole
  // forecourt, booth and highway-side bus bays on the bottom landing.
  const frontage = (u - 556) + 0.45 * (v - 235)
  if (frontage <= -5) return base
  const [s, t] = parkingGrid(u, v)
  // Turn left behind the gate before starting the climb along the hedge.
  const first = entranceLevel + (charging - entranceLevel) * ease((s - 73) / 36)
  // On the parking side the grade changes under the planted dividers.
  // Spread these changes along the bend to keep the drive continuous.
  const upper = ease((s - 106) / 19)
  const lower = ease((s - 112) / 14)
  const terrace = charging
    + (middle - charging) * ease(0.5 + (t + 13) / (9 + 45 * lower))
    - middle * ease(0.5 + (t - 40) / (9 + 43 * upper))
  const road = first + (terrace - first) * ease((t + 53) / 10)
  // The outer bank rises above the cut. Ease back to the lower verge on
  // the highway side, following the jog in the wall by the bus spaces.
  const bank = ease(Math.max(s - 156, 191 - v, s - t - 186) / 40)
  const foot = -4 + 24 * ease((v - 319) / 10)
  const verge = 18 + 120 * ease((v - 398) / 105) + 68 * ease((211 - v) / 58)
  const west = ease((frontage - foot) / verge)
    * Math.max(ease((t + 81) / 17), ease((s - 95) / 47))
  return base + (road * (1 - bank) - base) * west
}
