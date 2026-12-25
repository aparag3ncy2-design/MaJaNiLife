import { surface as makeSurface } from './paint'
import * as T from 'three'
import { meterPerPixel } from '../geo'
import { radial } from './soil'
import type { poolLayout } from './poolLayout'

export type WaterFactory = (bed: T.Texture) => { material: T.Material; clock: { value: number } }

// Bake underwater detail once in the same coordinates as the physical
// coping. Refraction moves the image beneath a stationary edge on both GPUs.
export function poolFloor(
  surface: T.ShapeGeometry,
  { ring, overflow }: ReturnType<typeof poolLayout>,
  edge: Path2D,
  night: boolean,
) {
  const plane = makeSurface(384, 384)
  const c = plane.getContext('2d')!
  const bounds = new T.Box3().setFromPoints(ring).expandByScalar(2)
  const { x: left, y: top } = bounds.min
  const size = bounds.getSize(new T.Vector3())
  c.scale(plane.width / size.x, plane.height / size.y)
  c.translate(-left, -top)
  const { position, uv } = surface.attributes
  for (let i = 0; i < position.count; i++) {
    const x = 640 + position.getX(i) / meterPerPixel
    const y = 830 - position.getY(i) / meterPerPixel
    uv.setXY(i, (x - left) / size.x, 1 - (y - top) / size.y)
  }
  const depth = c.createLinearGradient(501, 1140, 581, 1205)
  const blues = night
    ? ['#0e597c', '#166d92', '#08466f', '#0c4166']
    : ['#3d999f', '#319da8', '#1b7e96', '#1a768c']
  blues.forEach((v, i) => depth.addColorStop(i / 3, v))
  c.fillStyle = depth
  c.fillRect(left, top, size.x, size.y)
  // Slight changes in glaze and thin grout become visible near the pool.
  const tiles = makeSurface(64, 64)
  const t = tiles.getContext('2d')!
  t.fillStyle = '#b7faff25'
  t.fillRect(0, 0, 64, 64)
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 16; i++) {
      const x = i * 4,
        y = j * 4
      t.clearRect(x, y, 3.65, 3.65)
      t.fillStyle = ['#cef6ff0c', '#063a5617', '#04213e12', '#74edef12'][
        (Math.imul(i + 3, j + 7) ^ (i * 13 + j * 27)) & 3
      ]
      t.fillRect(x, y, 3.65, 3.65)
    }
  const finish = c.createPattern(tiles, 'repeat')!
  finish.setTransform(new DOMMatrix().rotate(10).scale(0.218))
  c.fillStyle = finish
  c.fillRect(left, top, size.x, size.y)
  c.lineJoin = 'round'
  for (const w of [15, 9, 5, 2.8, 1.7, 1.1]) {
    c.strokeStyle = '#0119312b'
    c.lineWidth = w
    c.stroke(edge)
  }
  if (night) {
    // Match every underwater light, excluding the infinity lip.
    ring.forEach(({ x, y }, i) => {
      if (i % 9 || overflow(i)) return
      radial(c, x, y, 15, '#62dff384')
      radial(c, x, y, 5, '#91f4ffba')
    })
  } else {
    // Raised circular lawn and stone wall shade the west end of the pool.
    radial(c, 486, 1167, 31, '#042339d5')
    radial(c, 558, 1133, 22, '#8cd6ca45')
    radial(c, 570, 1210, 33, '#4cd5cf9c')
  }
  const bed = new T.CanvasTexture(plane)
  bed.colorSpace = T.SRGBColorSpace
  bed.anisotropy = 4
  return bed
}
