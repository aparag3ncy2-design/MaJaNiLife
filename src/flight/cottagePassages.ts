import * as T from 'three'
import { meterPerPixel } from '../geo.ts'
import { cottageOrigin } from './cottages.ts'
import { passageRise, passages } from './passagePlan.ts'

function batch() {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  function point(p: T.Vector3, y: number, u = p.x / 4, v = p.z / 4) {
    uv.push(u, v)
    const index = positions.length / 3
    positions.push(p.x, y, p.z)
    return index
  }
  function quad(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, a, c, d)
  }
  function face(a: T.Vector3, b: T.Vector3, lo: number, hi: number) {
    const w = a.distanceTo(b) / 4
    quad(
      point(a, lo, 0, lo / 3),
      point(b, lo, w, lo / 3),
      point(b, hi, w, hi / 3),
      point(a, hi, 0, hi / 3),
    )
  }
  function finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  }
  return { point, quad, face, finish }
}

// Both passages are local to the cottage terrace. The plan numbers risers,
// with a wider level landing at each break in the numbering.
export function cottagePassages() {
  const steps = batch(),
    nosings = batch(),
    walls = batch()

  for (const { path, levels: heights, width } of passages) {
    const centre = new T.CatmullRomCurve3(
      path.map(
        ([x, z]) =>
          new T.Vector3(
            (x - cottageOrigin[0]) * meterPerPixel,
            0,
            (z - cottageOrigin[1]) * meterPerPixel,
          ),
      ),
    )
    const last = heights.length - 1
    const going = centre.getLength() / last
    // The last straight on each survey line is normal to the upper walk.
    const end = centre.points.at(-1)!.clone().sub(centre.points.at(-2)!).normalize()
    const rows = heights.map((y, i) => {
      const t = i / last
      const p = centre.getPointAt(t)
      const { x, z } = i === last ? end : centre.getTangentAt(t)
      const at = (d: number) => new T.Vector3(p.x - z * d, 0, p.z + x * d)
      const half = width(t) / 2
      return { y, at, half, left: at(-half), right: at(half) }
    })
    for (let i = 0; i < last; i++) {
      const a = rows[i],
        b = rows[i + 1]
      let { left, right } = a
      if (b.y > a.y) {
        steps.face(a.left, a.right, a.y, b.y - 0.034)
        nosings.face(a.left, a.right, b.y - 0.034, b.y)
        // Carry a narrow blue edge onto the tread so each drop reads
        // from the garden and overhead. Leave the flat landings unbroken.
        left = a.left.clone().lerp(b.left, 0.05 / going)
        right = a.right.clone().lerp(b.right, 0.05 / going)
        steps.quad(
          steps.point(a.left, b.y),
          steps.point(a.right, b.y),
          steps.point(right, b.y),
          steps.point(left, b.y),
        )
      }
      nosings.quad(
        nosings.point(left, b.y),
        nosings.point(right, b.y),
        nosings.point(b.right, b.y),
        nosings.point(b.left, b.y),
      )
    }
    walls.face(rows[last].right, rows[last].left, 0, passageRise)

    // Continue the white sides around the bends. Share vertices along each
    // face, keeping the narrow bevel of the cap separate from the tall sides.
    for (const side of [-1, 1]) {
      let previous: number[] = []
      rows.forEach(({ y, half, at }, i) => {
        const mid = side * (half + 0.065)
        const l = at(mid - 0.065),
          r = at(mid + 0.065)
        const top = 0.9 + (y + (heights[i + 1] ?? y)) / 2
        const shoulder = top - 0.025
        const a = at(mid - 0.04),
          b = at(mid + 0.04)
        const u = (going * i) / 4
        const current = [
          walls.point(l, 0, u, 0),
          walls.point(l, shoulder, u, shoulder / 3),
          walls.point(l, shoulder),
          walls.point(a, top),
          walls.point(b, top),
          walls.point(r, shoulder),
          walls.point(r, shoulder, u, shoulder / 3),
          walls.point(r, 0, u, 0),
        ]
        if (i) {
          for (const k of [0, 2, 3, 4, 6])
            walls.quad(previous[k], previous[k + 1], current[k + 1], current[k])
        }
        if (i === 0 || i === last) {
          const [left, right, innerLeft, innerRight] = i ? [r, l, b, a] : [l, r, a, b]
          walls.face(left, right, 0, shoulder)
          walls.quad(
            walls.point(left, shoulder),
            walls.point(right, shoulder),
            walls.point(innerRight, top),
            walls.point(innerLeft, top),
          )
        }
        previous = current
      })
    }
  }

  return { steps: steps.finish(), nosings: nosings.finish(), walls: walls.finish() }
}
