import * as T from 'three'
import { distance, type Point } from '../geo.ts'
import { advance, direction } from './cottages.ts'

// A continuous strip for each return, parapet or coping. Texture
// distance follows the bend rather than restarting at each segment.
export function ribbon(
  path: Point[],
  thickness: number,
  bottom: number | ((t: number) => number),
  top: number | ((t: number) => number),
) {
  const pos: number[] = [],
    uv: number[] = [],
    index: number[] = []
  const last = path.length - 1
  const ring = distance(path[0], path[last]) < 0.0001
  let len = 0
  const corners = path.map((p, i) => {
    const yaw = direction(
      path[i - 1] ?? path[ring ? last - 1 : 0],
      path[i + 1] ?? path[ring ? 1 : last],
    )
    if (i) len += distance(path[i - 1], p)
    const h = typeof top === 'number' ? top : top(i / last)
    const a = advance(p, yaw, 0, thickness / 2),
      b = advance(p, yaw, 0, -thickness / 2)
    return { a, b, h, y: typeof bottom === 'number' ? bottom : bottom(i / last), u: len / 5 }
  })
  function quad(
    a: Point,
    y0: number,
    b: Point,
    y1: number,
    c: Point,
    y2: number,
    d: Point,
    y3: number,
    u: number,
    v: number,
  ) {
    const i = pos.length / 3
    pos.push(a[0], y0, a[1], b[0], y1, b[1], c[0], y2, c[1], d[0], y3, d[1])
    uv.push(u, y0 / 3, v, y1 / 3, v, y2 / 3, u, y3 / 3)
    index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  for (let i = 0; i < last; i++) {
    const p = corners[i],
      q = corners[i + 1]
    quad(p.a, p.y, q.a, q.y, q.a, q.h, p.a, p.h, p.u, q.u)
    quad(q.b, q.y, p.b, p.y, p.b, p.h, q.b, q.h, q.u, p.u)
    quad(p.a, p.h, q.a, q.h, q.b, q.h, p.b, p.h, p.u, q.u)
  }
  if (!ring) {
    const l = corners[0],
      r = corners[last]
    quad(l.b, l.y, l.a, l.y, l.a, l.h, l.b, l.h, 0, thickness / 5)
    quad(r.a, r.y, r.b, r.y, r.b, r.h, r.a, r.h, 0, thickness / 5)
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  mesh.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  mesh.setIndex(index)
  mesh.computeVertexNormals()
  return mesh
}

export function flagstones(path: Point[], diamond = false) {
  const g = new T.ShapeGeometry(new T.Shape(path.map(([x, z]) => new T.Vector2(x, -z)))).rotateX(
    -Math.PI / 2,
  )
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i)
    if (diamond) uv.setXY(i, (u + v) / 3.65, (v - u) / 4.85)
    else uv.setXY(i, u / 4, v / 4)
  }
  return g
}

// The pool floor darkens under the coping. Nested rings keep the falloff
// anchored to the actual tapered perimeter as every pool has its own shape.
export function basin(rim: Point[], center: Point, yaw: number) {
  const positions: number[] = [],
    uv: number[] = [],
    light: number[] = [],
    index: number[] = []
  const n = rim.length
  function vertex([x, z]: Point, level: number) {
    positions.push(x, 0, z)
    const dx = x - center[0],
      dz = z - center[1]
    uv.push(
      0.5 + (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / 2.2,
      0.5 + (dz * Math.cos(yaw) + dx * Math.sin(yaw)) / 3.4,
    )
    light.push(level)
  }
  vertex(center, 1)
  for (const [scale, level] of [
    [0.68, 0.98],
    [0.9, 0.63],
    [1, 0.19],
  ]) {
    const start = light.length
    rim.forEach((point, i) => {
      vertex(
        [center[0] + scale * (point[0] - center[0]), center[1] + scale * (point[1] - center[1])],
        level,
      )
      const a = start + i,
        b = start + ((i + 1) % n)
      if (start === 1) index.push(0, b, a)
      else index.push(a - n, b, a, a - n, b - n, b)
    })
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  mesh.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  mesh.setAttribute('occlusion', new T.Float32BufferAttribute(light, 1))
  mesh.setIndex(index)
  mesh.computeVertexNormals()
  return mesh
}
