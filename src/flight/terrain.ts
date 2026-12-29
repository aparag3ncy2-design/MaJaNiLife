import { PlaneGeometry } from 'three'
import { meterPerPixel } from '../geo.ts'
import { gardenBounds, gardenHeight, terraceHeight } from './registration.ts'
import { lawnRecess } from './aravali.ts'
import { H, W } from './soil.ts'

// The ground atlas stays in survey coordinates. Add vertices only around
// the arrival terraces and upper garden, retaining the same UVs throughout.
export function resortTerrain() {
  const axis = (extent: number, start: number, end: number, bend: [number, number]) => {
    const pixels = [0]
    const step = 5
    const last = Math.ceil(end / step) * step + step
    for (let p = start - step; p <= last; p += step) {
      pixels.push(p)
      // Half-spacing across the compound slope at the spa junction keeps
      // the road surface close to the grade used by the route overlay.
      if (p >= bend[0] && p < bend[1]) pixels.push(p + step / 2)
    }
    return [...pixels, extent]
  }
  const columns = axis(W, gardenBounds.west, 790, [475, 735])
  const rows = [0]
  for (let v = 100; v < gardenBounds.north - 5; v += v < 440 ? 2.5 : 10) rows.push(v)
  rows.push(...axis(H, gardenBounds.north, gardenBounds.south, [860, 955]).slice(1))
  const mesh = new PlaneGeometry(1, 1, columns.length - 1, rows.length - 1)
  const { position, uv } = mesh.attributes
  let i = 0
  for (const v of rows) {
    for (const u of columns) {
      // Keep the soil just under the cottage paving where the two meet.
      // A terrain triangle can span the bottom riser and the flat landing.
      // Recess the soil under the flights without lowering the route above.
      const grade = gardenHeight(u, v)
      // Keep a millimetre of depth separation under the level stone deck
      // to avoid coincident faces where setts and smooth paving meet.
      const clearance = 0.001 + Math.min(1, Math.abs(grade - terraceHeight)) * 0.017
      const height = grade <= 0 ? grade : Math.max(0, grade - (lawnRecess(u, v) ? 0.12 : clearance))
      position.setXYZ(i, (u - W / 2) * meterPerPixel, (H / 2 - v) * meterPerPixel, height)
      uv.setXY(i++, u / W, 1 - v / H)
    }
  }
  mesh.computeVertexNormals()
  return mesh
}
