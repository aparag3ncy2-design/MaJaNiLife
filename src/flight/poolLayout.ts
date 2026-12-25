import * as T from 'three'
import { meterPerPixel, type Point } from '../geo.ts'
import { world } from './registration.ts'

// Clockwise from the cottage wall. The room-block fountains at (604,1308)
// and (646,1098) register the rotated Apple Maps close-up to this grid.
// Leave clearance at the tip where the raised lawn meets the water.
const shoreline: Point[] = [
  [490, 1154], [497, 1149], [507, 1145], [520, 1138], [534, 1132],
  [553, 1132], [568, 1135], [581, 1144], [591, 1159], [597, 1173],
  [598, 1193], [595, 1213], [588, 1225], [580, 1231], [570, 1235],
  [560, 1234], [554, 1231], [549, 1225], [546, 1213], [547, 1197],
  [548, 1192], [543, 1183], [534, 1174], [524, 1171], [515, 1173],
  [507, 1181], [500, 1186], [499, 1173], [496, 1165],
]

export function poolLayout() {
  const curve = new T.CatmullRomCurve3(shoreline.map(([x, y]) => new T.Vector3(x, y)), true)
  const ring = curve.getSpacedPoints(140).slice(0, -1)
  // Anchor fittings by position so they stay attached when the curve changes.
  const nearest = (x: number, y: number) => {
    const target = new T.Vector3(x, y)
    return ring.reduce(
      (best, p, i) => p.distanceToSquared(target) < ring[best].distanceToSquared(target) ? i : best,
      0,
    )
  }
  const start = nearest(590, 1220)
  const end = nearest(548, 1192)
  const lawn = nearest(500, 1186)
  const sills = [
    new T.CubicBezierCurve3(
      ring[nearest(518, 1172)], new T.Vector3(530, 1161),
      new T.Vector3(535, 1148), ring[nearest(523, 1137)],
    ),
    new T.CubicBezierCurve3(
      ring[end], new T.Vector3(558, 1165),
      new T.Vector3(589, 1164), ring[nearest(598, 1191)],
    ),
  ]
  return {
    ring, sills,
    rails: [nearest(536, 1132), nearest(580, 1144), nearest(596, 1206)],
    overflow: (i: number) => i >= start && i < end,
    insideWall: (i: number) => i > end && i <= lawn,
    arc: ring.slice(start, end + 1),
  }
}

function section(p: T.Vector3, a: T.Vector3, b: T.Vector3) {
  const [x, z] = world([p.x, p.y])
  const normal = new T.Vector3(b.y - a.y, 0, a.x - b.x).normalize()
  return (offset: number, height: number) =>
    new T.Vector3(x, height, z).addScaledVector(normal, offset * meterPerPixel)
}

function stonework() {
  const positions: number[] = []
  const colors: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const quad = (a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, tint: T.Color) => {
    const n = positions.length / 3
    for (const p of [a, b, c, d]) {
      positions.push(p.x, p.y, p.z)
      colors.push(tint.r, tint.g, tint.b)
    }
    // Keep the radial stone joints aligned from the lip to the top step.
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1)
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  const finish = () => {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  return { quad, finish }
}

const lip = 1.55

// The overflow and its three tiers end at a short raised return along the
// concave bank. Mitre the cap around the entire basin, including the narrow
// tip tucked under Necklace Garden. Loose box segments left open corners.
export function poolRim(
  { ring, overflow, insideWall }: ReturnType<typeof poolLayout>,
  pickStone: (colors: T.Color[]) => T.Color = colors => colors[0],
) {
  const { quad, finish } = stonework()
  const profile = ring.map((p, i) => {
    // The normal at each end of the stepped arc must match its end tread.
    const prev = overflow(i) && !overflow(i - 1) ? p : ring[(i + ring.length - 1) % ring.length]
    const next = !overflow(i) && overflow(i - 1) ? p : ring[(i + 1) % ring.length]
    const at = section(p, prev, next)
    const h = insideWall(i) ? 0.47 : overflow(i) || overflow(i - 1) ? 0.099 : 0.162
    return [at(0, 0), at(0, h - 0.05), at(0, h), at(lip, h), at(lip, h - 0.05), at(lip, 0)]
  })
  const limestone = ['#ede6d3', '#e0dcce', '#e9e2d6', '#ebe7df'].map(color => new T.Color(color))
  const joint = new T.Color('#b1a692')
  const stone = new T.Color('#8e887a')
  const tile = new T.Color('#396768')
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i], b = profile[(i + 1) % profile.length]
    const strip = [tile, joint, pickStone(limestone), joint, stone]
    for (let j = 0; j < strip.length; j++) quad(a[j], b[j], b[j + 1], a[j + 1], strip[j])
  }
  return finish()
}

// Sweep three shallow stone courses along the infinity lip. Adjacent treads
// share their corner positions, including at the tight turn by the lawn.
export function poolSteps(arc: T.Vector3[]) {
  const { quad, finish } = stonework()
  const sections = arc.map((p, i) => section(p, arc[i - 1] ?? p, arc[i + 1] ?? p))
  const face = new T.Color('#405852')
  const trim = new T.Color('#bdc3b1')
  const stone = new T.Color('#637d75')
  for (let tier = 0; tier < 3; tier++) {
    const inner = lip + tier * 3.5, outer = inner + 3.5
    const h = 0.19 + 0.14 * tier
    const row = sections.map(at => [
      at(inner, 0), at(inner, h), at(inner + 0.68, h), at(outer, h), at(outer, 0),
    ])
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i]
      quad(a[0], b[0], b[1], a[1], face)
      quad(a[1], b[1], b[2], a[2], trim)
      quad(a[2], b[2], b[3], a[3], stone)
      if (tier === 2) quad(a[3], b[3], b[4], a[4], face)
    }
    const a = row[0], b = row[row.length - 1]
    quad(a[0], a[1], a[3], a[4], face)
    quad(b[4], b[3], b[1], b[0], face)
  }
  return finish()
}
