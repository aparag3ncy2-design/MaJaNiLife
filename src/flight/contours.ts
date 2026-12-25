import * as T from 'three'
import { meterPerPixel, type Point } from '../geo.ts'

type Profile = number | ((t: number) => number)
const at = (profile: Profile, t: number) => (typeof profile === 'number' ? profile : profile(t))

// Coordinates run west to east along the pool-facing side, returning along
// the rear. Fractional stations let a window or balcony follow the same curve
// as the masonry. Distance along the curve controls the scale of stone courses.
export function outline(points: Point[], origin: Point, steps = 6) {
  const curve = new T.CatmullRomCurve3(
    points.map(
      ([x, z]) =>
        new T.Vector3((x - origin[0]) * meterPerPixel, 0, (z - origin[1]) * meterPerPixel),
    ),
    true,
  )
  const count = points.length * steps
  const samples = curve.getPoints(count).slice(0, -1)
  const length = [0]
  const normals = samples.map((p, i) => {
    const next = samples[(i + 1) % count]
    length.push(length[i] + p.distanceTo(next))
    const d = next
      .clone()
      .sub(samples[(i + count - 1) % count])
      .normalize()
    return new T.Vector3(-d.z, 0, d.x)
  })
  function station(t: number) {
    const i = Math.round(t * steps) % count
    const { x, z } = samples[i]
    return { x, z, yaw: Math.atan2(normals[i].x, normals[i].z) }
  }

  // Each pair of profiles produces one continuous strip. This keeps the
  // rounded sides smooth while preserving crisp edges at the soffit and coping.
  function strip(bottom: Profile, top: Profile, start: Profile = 0, end: Profile = start) {
    const pos: number[] = [],
      uv: number[] = [],
      index: number[] = []
    for (let i = 0; i <= count; i++) {
      const j = i % count,
        t = j / steps
      const { x, z } = samples[j],
        n = normals[j]
      const a = at(start, t),
        b = at(end, t),
        lo = at(bottom, t),
        hi = at(top, t)
      pos.push(x + n.x * a, lo, z + n.z * a, x + n.x * b, hi, z + n.z * b)
      uv.push(length[i] / 5, lo / 3, length[i] / 5, (hi + Math.abs(b - a)) / 3)
      if (i < count) {
        const k = 2 * i
        index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
      }
    }
    const mesh = new T.BufferGeometry()
    mesh.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    mesh.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    mesh.setIndex(index)
    mesh.computeVertexNormals()
    const normal = mesh.getAttribute('normal')
    for (let i = 0; i < 2; i++) {
      const n = new T.Vector3()
        .fromBufferAttribute(normal, i)
        .add(new T.Vector3().fromBufferAttribute(normal, 2 * count + i))
        .normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
      normal.setXYZ(2 * count + i, n.x, n.y, n.z)
    }
    return mesh
  }

  function slab(hole?: { x: number; z: number; r: number }) {
    const shape = new T.Shape(samples.map((p) => new T.Vector2(p.x, -p.z)))
    if (hole) {
      const opening = new T.Path()
      opening.absarc(hole.x, -hole.z, hole.r, 0, 2 * Math.PI, true)
      shape.holes.push(opening)
    }
    const geo = new T.ShapeGeometry(shape).rotateX(-Math.PI / 2)
    const uv = geo.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4)
    return geo
  }
  const perimeter = () => samples.map(({ x, z }): Point => [x, z])
  return { station, strip, slab, perimeter, count, steps }
}
