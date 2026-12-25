import { PlaneGeometry } from 'three'
import { meterPerPixel } from '../geo.ts'
import { gardenBounds, gardenHeight, terraceHeight } from './registration.ts'
import { lawnEdge, lawnRun } from './aravali.ts'
import { H, W } from './soil.ts'

// The ground atlas stays in survey coordinates. Add vertices only around
// the upper garden, with a flat border to keep normals level elsewhere.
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
  const columns = axis(W, gardenBounds.west, gardenBounds.east, [540, 735])
  const rows = axis(H, gardenBounds.north, gardenBounds.south, [860, 955])
  const mesh = new PlaneGeometry(1, 1, columns.length - 1, rows.length - 1)
  const { position, uv } = mesh.attributes
  let i = 0
  for (const v of rows) {
    for (const u of columns) {
      // Keep the soil just under the cottage paving where the two meet.
      // A terrain triangle can span the bottom riser and the flat landing.
      // Recess the soil under the flights without lowering the route above.
      const depth = v - lawnEdge(u)
      const underSteps = u >= 670 && u <= 712 && depth > 4 && depth < lawnRun
      const grade = gardenHeight(u, v)
      // Keep a millimetre of depth separation under the level stone deck
      // to avoid coincident faces where setts and smooth paving meet.
      const clearance = 0.001 + Math.min(1, Math.abs(grade - terraceHeight)) * 0.017
      const height = Math.max(0, grade - (underSteps ? 0.12 : clearance))
      position.setXYZ(i, (u - W / 2) * meterPerPixel, (H / 2 - v) * meterPerPixel, height)
      uv.setXY(i++, u / W, 1 - v / H)
    }
  }
  mesh.computeVertexNormals()
  return mesh
}
