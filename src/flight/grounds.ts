import { surface as makeSurface, type Painter } from './paint'
import { W, H, atlasScale, paintSoil, radial, type Soil } from './soil'
import { canopyGeometry } from './valley'
import { fountainSpray } from './fountains'
import { poolFloor, type WaterFactory } from './pool'
import { poolLayout, poolRim, poolSteps } from './poolLayout'
import { spaCanopy, spaCounter, spaGarden, spaPoolBeds, spaRoof } from './pavilion'
import { gardenHeight, roomFountains, terrace as cottageTerrace, terraceFront } from './registration'
import { resortTerrain } from './terrain'
import { lawnSteps } from './lawnSteps'
import { seatingTiers } from './amphitheatre'
import { landmarks, meterPerPixel as m, nodes, walkingEdges } from '../geo'
import { islands, lot, lotYaw, strips } from '../parking'
import { entranceLevel, entranceYaw } from './arrival'
import * as THREE from 'three'

// Survey grid shared with the guide. Distances on the canvas use pixels from
// the north-up reference. Heights and the physical sizes of props use metres.
type XY = [number, number]
const X = (x: number) => (x - 640) * m
const Z = (y: number) => (y - 830) * m
const pi = Math.PI
function canvas(w: number, h: number) {
  const c = makeSurface(w, h)
  return c.getContext('2d', { willReadFrequently: true })!
}
function texture(c: Painter) {
  const t = new THREE.CanvasTexture(c.canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
// The apron meets the highway obliquely. Paint the small staggered setts
// separately so they still read as individual blocks from the road.
function entrancePaving(night: boolean) {
  const face = canvas(1024, 1024)
  const colors = ['#c8c4b7', '#c3c4be', '#d2c5ac', '#a8aba7', '#c9baa8', '#b8b8b6', '#ddd5c3']
  const width = 18, start = -1
  face.scale(1024 / width, 1024 / width)
  face.translate(width / 2, -start)
  face.fillStyle = '#706d62'
  face.fillRect(-9, start, width, width)
  let seed = 420
  for (let row = 0; row < 100; row++) {
    const y = start + row * 0.18
    for (let j = -26; j < 26; j++) {
      const x = (j + 0.5 * (row % 2)) * 0.36
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      face.fillStyle = colors[seed % colors.length]
      face.fillRect(x, y, 0.347, 0.167)
      face.fillStyle = '#fff6de8c'
      face.fillRect(x, y, 0.347, 0.015)
      face.fillStyle = '#44382944'
      face.fillRect(x, y + 0.153, 0.347, 0.014)
    }
  }
  const street = (x: number) => 10.88 - 0.57 * x
  face.strokeStyle = '#ad6a66df'
  face.lineWidth = 1.55
  face.beginPath()
  face.moveTo(-9, street(-9))
  face.lineTo(9, street(9))
  face.stroke()
  for (const side of [-1, 1]) {
    const shade = face.createLinearGradient(side * 1.6, 0, side * 3.65, 0)
    shade.addColorStop(0, '#201b1100')
    shade.addColorStop(1, '#201b117d')
    face.fillStyle = shade
    face.fillRect(0, start, side * 3.7, 6.8)
  }
  const shape = new THREE.Shape()
  shape.moveTo(-7, start)
  shape.lineTo(7, start)
  shape.lineTo(7, 5.7)
  shape.lineTo(9, 5.7)
  shape.lineTo(9, street(9))
  shape.lineTo(-9, street(-9))
  shape.lineTo(-9, 5.7)
  shape.lineTo(-7, 5.7)
  const geometry = new THREE.ShapeGeometry(shape)
  const { position, uv } = geometry.attributes
  for (let i = 0; i < position.count; i++)
    uv.setXY(i, 0.5 + position.getX(i) / width, 1 - (position.getY(i) - start) / width)
  geometry.rotateX(Math.PI / 2)
  const apron = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
    map: texture(face), side: THREE.BackSide, emissive: night ? '#34291e' : 0,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3,
  }))
  apron.position.set(X(landmarks.gate[0]), entranceLevel + 0.018, Z(landmarks.gate[1]))
  apron.rotation.y = entranceYaw
  apron.receiveShadow = true
  return apron
}
// Repeated sub-decimetre detail. This samples a second time at the same world
// scale regardless of the resolution chosen for the much larger ground atlas.
function surfaceGrain() {
  const tile = canvas(256, 256)
  const img = tile.createImageData(256, 256)
  let seed = 15
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    const grain = 224 + (seed >> 25) * 0.75
    img.data[i] = img.data[i + 1] = img.data[i + 2] = grain
    img.data[i + 3] = 255
  }
  tile.putImageData(img, 0, 0)
  const ao = texture(tile)
  ao.colorSpace = THREE.NoColorSpace
  ao.channel = 0
  ao.wrapS = ao.wrapT = THREE.RepeatWrapping
  ao.repeat.set(32, 51)
  return ao
}

// Blend several sizes of wear into the ground atlas while painting it. A
// wrapped grid gives continuous colour through the joints between repeats.
// Use a separate seed so changing the finish never moves palms or parking.
function mottling(c: Painter) {
  const tile = canvas(256, 256)
  const img = tile.createImageData(256, 256)
  const noise = new Int8Array(256 * 256)
  let seed = 721
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    noise[i] = seed >> 24
  }
  function sample(x: number, y: number, step: number) {
    const u = x % step,
      v = y % step
    const a = x - u,
      b = (y - v) * 256
    const right = (a + step) & 255,
      below = (b + step * 256) & 65535
    const top = noise[b + a] * (step - u) + noise[b + right] * u
    const bottom = noise[below + a] * (step - u) + noise[below + right] * u
    return (top * (step - v) + bottom * v) / (step * step)
  }
  for (let i = 0; i < noise.length; i++) {
    const x = i & 255,
      y = i >> 8
    const n =
      0.41 * sample(x, y, 32) + 0.29 * sample(x, y, 8) + 0.26 * sample(x, y, 2) + 0.22 * noise[i]
    img.data[i * 4] = n > 0 ? 185 : 16
    img.data[i * 4 + 1] = n > 0 ? 174 : 34
    img.data[i * 4 + 2] = n > 0 ? 123 : 34
    img.data[i * 4 + 3] = Math.abs(n)
  }
  tile.putImageData(img, 0, 0)
  const pattern = c.createPattern(tile.canvas, 'repeat')!
  return (area: Path2D, strength: number, size: number, ctx = c) => {
    pattern.setTransform(new DOMMatrix().rotate(23 * size).scale(size))
    ctx.save()
    ctx.globalAlpha = strength
    paint(ctx, area, pattern)
    ctx.restore()
  }
}

function line(c: Painter, p: Path2D, w: number, color: string | CanvasPattern) {
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke(p)
}
function paint(c: Painter, p: Path2D, color: string | CanvasPattern) {
  c.fillStyle = color
  c.fill(p)
}
function circle(x: number, y: number, r: number) {
  const p = new Path2D()
  p.arc(x, y, r, 0, 2 * pi)
  return p
}
function edge(a: XY, b: XY) {
  const p = new Path2D()
  p.moveTo(...a)
  p.lineTo(...b)
  return p
}

// A small local texture keeps the cobalt inlay sharp at close range without
// increasing the resolution of the entire grounds or loading another image.
function gardenFountain() {
  const face = canvas(256, 256)
  face.translate(128, 128)
  paint(face, circle(0, 0, 128), '#ece8d9')
  paint(face, circle(0, 0, 120), '#807c6b')
  radial(face, 0, 0, 119, '#52594c')
  const petal = new Path2D('M0 0C34 -1 40 -17 62 -12Q80 0 62 12C40 17 34 1 0 0Z')
  const fan = new Path2D('M0 0Q-7 -22 0 -24Q7 -22 0 0Z')
  for (const radius of [94, 69]) {
    face.rotate(pi / 12)
    for (let i = 0; i < 12; i++) {
      face.rotate(pi / 6)
      paint(face, circle(radius + 2, 0, 21), '#535644')
      paint(face, circle(radius, 0, 20), '#edece4')
      paint(face, circle(radius, 0, 18), '#717464')
      face.save()
      face.translate(radius - 9, 0)
      face.rotate(pi / 2)
      for (let j = -2; j <= 2; j++) {
        face.save()
        face.rotate(j * 0.42)
        paint(face, fan, '#faf7ed')
        face.restore()
      }
      face.restore()
    }
  }
  paint(face, circle(0, 0, 66), '#696c5c')
  for (let i = 0; i < 12; i++) {
    paint(face, petal, '#e9ecea')
    face.rotate(pi / 6)
  }
  paint(face, circle(0, 0, 3), '#47564b')
  // The two ranks of overlapping inlays stand proud of the stone base.
  // Conform each concentric ring to the same 12 lobes as the mosaic.
  const profile = [
    [0, 0.34],
    [65, 0.34],
    [79, 0.34],
    [79, 0.19],
    [88, 0.19],
    [106, 0.19],
    [106, 0.047],
    [120, 0.047],
    [120, 0.12],
    [128, 0.12],
    [128, 0],
  ]
  const segments = 144
  const base = new THREE.RingGeometry(0, 15.7 * m, segments, profile.length - 1)
  const pos = base.attributes.position
  const uv = base.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    const [r, z] = profile[Math.floor(i / (segments + 1))]
    const angle = ((i % (segments + 1)) / segments) * 2 * pi
    const lobe = Math.cos(12 * angle)
    const radius = (r + (r === 79 ? 9 * lobe : r === 106 ? -9 * lobe : 0)) / 128
    const x = Math.cos(angle) * radius,
      y = Math.sin(angle) * radius
    uv.setXY(i, 0.5 + x / 2, 0.5 + y / 2)
    pos.setXYZ(i, x * 15.7 * m, y * 15.7 * m, z)
  }
  base.computeVertexNormals()
  const fountain = new THREE.Mesh(base, new THREE.MeshLambertMaterial({ map: texture(face) }))
  fountain.rotation.x = -pi / 2
  const [x, y] = landmarks.fountain
  fountain.position.set(X(x), 0, Z(y))
  fountain.receiveShadow = true
  return fountain
}

function along(
  points: XY[],
  gap: number,
  fn: (x: number, y: number, yaw: number, i: number) => void,
) {
  let n = 0,
    rem = 0
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]
    const dx = points[i][0] - x,
      dy = points[i][1] - y
    const d = Math.hypot(dx, dy)
    for (; rem < d; rem += gap) fn(x + (dx * rem) / d, y + (dy * rem) / d, Math.atan2(dx, dy), n++)
    rem -= d
  }
}
function batches(
  g: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  cast = true,
) {
  const transforms: number[] = [],
    colors: number[] = []
  const matrix = new THREE.Matrix4(),
    rotation = new THREE.Euler(),
    scale = new THREE.Vector3(),
    tint = new THREE.Color()
  const build = (
    x: number,
    y: number,
    h: number,
    a: number,
    b: number,
    c: number,
    color: THREE.ColorRepresentation,
    yaw = 0,
    tilt = 0,
    rise = 0,
  ) => {
    matrix.makeRotationFromEuler(rotation.set(tilt, yaw, 0, 'YXZ'))
    matrix.scale(scale.set(a, b, c))
    // Vertical ends on sloping sections keep the cap and masonry together.
    matrix.elements[9] += rise
    matrix.setPosition(X(x), gardenHeight(x, y) + h, Z(y))
    matrix.toArray(transforms, transforms.length)
    tint.set(color).toArray(colors, colors.length)
  }
  function flush() {
    if (!transforms.length) return
    const part = new THREE.InstancedMesh(geometry, material, transforms.length / 16)
    part.instanceMatrix.array.set(transforms)
    part.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors), 3)
    transforms.length = colors.length = 0
    part.castShadow = cast
    part.receiveShadow = true
    g.add(part)
    return part
  }
  return { build, flush }
}

export function makeGrounds(
  night: boolean,
  gpuWater: WaterFactory | undefined,
  canopy: THREE.Texture,
  soil?: Soil,
  undergrowth?: (c: Painter) => void,
) {
  const group = new THREE.Group()
  group.name = 'Resort landscape'
  const scale = atlasScale()
  const c = canvas(W * scale, H * scale)
  if (soil) {
    c.drawImage(soil.image, 0, 0)
  }
  c.scale(scale, scale)
  let s = soil?.seed ?? paintSoil(c)
  undergrowth?.(c)
  const rand = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
  const between = (a: number, b: number) => a + rand() * (b - a)
  const pick = <T>(items: T[]) => items[Math.floor(rand() * items.length)]

  c.lineJoin = c.lineCap = 'round'
  const emission = night ? canvas(W / 2, H / 2) : canvas(1, 1)
  emission.scale(0.5, 0.5)
  emission.lineJoin = emission.lineCap = 'round'
  emission.fillStyle = '#000'
  emission.fillRect(0, 0, W, H)
  const solid = new THREE.MeshLambertMaterial()
  const lit = new THREE.MeshBasicMaterial({ toneMapped: false })
  const boxes = batches(group, new THREE.BoxGeometry(), solid)
  // Most columns terminate in a light fixture or a leafy crown. Omit their
  // hidden caps to leave room for the raised stonework.
  const columns = batches(group, new THREE.CylinderGeometry(0.38, 0.5, 1, 7, 1, true), solid)
  const lights = batches(group, new THREE.BoxGeometry(), lit, false)
  const dot = canvas(64, 64)
  radial(dot, 32, 32, 32, '#ffffff56')
  radial(dot, 32, 32, 13, '#ffffffe0')
  const halos = batches(
    group,
    new THREE.PlaneGeometry(),
    new THREE.MeshBasicMaterial({
      map: texture(dot),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
    false,
  )
  const shadow = (x: number, y: number, r: number) => radial(c, x, y, r, '#111d1bcd')
  const mottle = mottling(c)
  function contact(x: number, y: number, width: number, length: number, yaw: number, ctx = c) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(-yaw)
    ctx.scale(width / m, length / m)
    radial(ctx, 0, 0, 1.14, '#201611bb')
    radial(ctx, 0, 0, 0.7, '#140e0785')
    ctx.restore()
  }
  // Bake the falloff of shielded fixtures into the terrain light map. Taller
  // lights spread across more of the road, with a less concentrated centre.
  function glow(x: number, y: number, r: number, color = '#ffc388', yaw = 0, spread = 1) {
    if (!night) return
    emission.save()
    emission.translate(x, y)
    emission.rotate(-yaw)
    emission.scale(spread, 1)
    const spill = emission.createRadialGradient(0, 0, 0, 0, 0, r)
    spill.addColorStop(0, color + 'b8')
    spill.addColorStop(0.18, color + '9d')
    spill.addColorStop(0.5, color + '52')
    spill.addColorStop(1, color + '00')
    emission.fillStyle = spill
    emission.fillRect(-r, -r, r * 2, r * 2)
    emission.restore()
  }

  const campus = new Path2D(
    'M506 332L538 226L728 321L743 390L937 551L978 683L930 993L773 1064L813 1163L771 1482L620 1442L422 1377L349 1180L260 1110L411 961L565 752L608 449Z',
  )
  paint(c, campus, '#435e3c')
  c.save()
  c.clip(campus)
  // The irrigated garden grades gently into the planted borders, including
  // underneath the curved walk and the rows of amphitheatre seating.
  radial(c, 513, 1320, 163, '#749552')
  radial(c, 594, 1246, 89, '#6b8d4b73')
  radial(c, 510, 1204, 78, '#203f2e96')
  radial(c, 768, 937, 120, '#698344ab')
  radial(c, 516, 1290, 52, '#7a994c5c')
  c.restore()
  mottle(campus, 0.75, 0.76)
  const road = (p: Path2D, w: number, base: string) => {
    line(c, p, w + 6, '#22292591')
    line(c, p, w + 2.5, '#b5b3a8')
    line(c, p, w, base)
  }
  // Outer road and the two carriageways of NH 8.
  const highway = new Path2D('M588 -30L-50 1388')
  const service = new Path2D(
    'M712 0Q699 175 754 318C780 427 840 397 919 484Q990 559 993 730Q1018 1054 1160 1172L1300 1220M334 1372Q505 1469 685 1478Q767 1487 941 1628L1285 1598M1017 920L919 1001Q826 981 767 1010',
  )
  // Dust collects in the verge and softens the edges of the service lanes.
  line(c, service, 25, '#302e245b')
  line(c, service, 18, '#95846680')
  line(c, service, 13, '#948877dc')
  line(c, highway, 140, '#ab906637')
  line(c, highway, 129, '#84745785')
  line(c, highway, 118, '#796e59cf')
  const hillside = new Path2D()
  hillside.rect(0, 0, W, H)
  mottle(hillside, 0.9, 1.7)
  line(c, highway, 104, '#474a47')
  line(c, highway, 93, '#bebba7')
  line(c, highway, 90, '#444845')
  line(c, highway, 54, '#5d605d')
  line(c, highway, 34, '#484a45')
  c.lineCap = 'butt'
  c.setLineDash([14, 12])
  line(c, highway, 52, '#c4c2b4')
  c.setLineDash([])
  c.lineCap = 'round'
  line(c, highway, 49, '#4c514d')
  // Worn tyre grooves, reflectors and breaks in the shoulder.
  for (const offset of [-42, -36, -18, -12, 12, 18, 36, 42]) {
    c.save()
    c.translate(offset, 0)
    line(c, highway, 3, '#25272a46')
    line(c, highway, 1.2, '#1d212323')
    c.restore()
  }
  for (let k = 0; k < 47; k++) {
    const y = k * 26 + 6
    for (const d of [-1, 1]) {
      const x = 574.5 - 0.45 * y + 50 * d
      if (d === 1 && y > 190 && y < 267) continue
      paint(c, circle(x, y, 0.87), '#faedbf')
    }
  }
  line(c, highway, 12, '#b4a988')
  line(c, highway, 9, '#465638')
  // Sandstone pavers and parking bays
  const pavers = canvas(72, 48)
  pavers.fillStyle = '#8a8880'
  pavers.fillRect(0, 0, 72, 48)
  for (let i = 0; i < 8; i++)
    for (let j = -1; j < 8; j++) {
      const u = j * 9 + (i % 2 ? 4.5 : 0),
        v = i * 6
      pavers.fillStyle = pick(['#b4a99d', '#aea699', '#bbb4a8', '#b0a89b', '#c3bcaf'])
      pavers.fillRect(u, v, 8.54, 5.59)
      pavers.fillStyle = '#554c4452'
      pavers.fillRect(u, v + 5.1, 8.48, 0.56)
      pavers.fillRect(u, v, 0.53, 5.26)
      pavers.fillStyle = '#fff8eb5b'
      pavers.fillRect(u + 0.53, v, 7.95, 0.52)
    }
  const tile = c.createPattern(pavers.canvas, 'repeat')!
  tile.setTransform(new DOMMatrix().rotate(-23.6).scale(0.49))
  const forecourt = new Path2D(
    'M580 567L612 442L506 397L537 328L520 319L536 250L576 220L589 205L609 212L684 252L735 298L754 405L857 473L894 540L709 624Z',
  )
  paint(c, forecourt, tile)
  mottle(forecourt, 0.42, 1.3)
  // Larger patches of weathering break up the repeating joints in the stone.
  c.save()
  c.clip(forecourt)
  for (const [x, y, r] of [
    [557, 375, 87],
    [635, 437, 76],
    [718, 345, 41],
    [677, 548, 63],
  ]) {
    radial(c, x, y, r, '#6356443a')
    radial(c, x + r * 0.64, y - r * 0.25, r * 0.61, '#ede0ca3b')
  }
  c.restore()
  const entry = new Path2D(
    'M556 235Q566 254 581 244Q624 218 681 289Q715 329 714 348L717 421Q651 468 624 560L686 591Q785 628 857 534',
  )
  c.lineCap = 'butt'
  road(entry, 24, '#ada79c')
  line(c, entry, 22.5, tile)
  line(c, entry, 21, '#ece2cf27')
  c.lineCap = 'round'
  contact(571, 222, 3.6, 3.3, entranceYaw)
  contact(541, 246, 3.4, 1.3, entranceYaw)
  group.add(entrancePaving(night))
  for (const [x, y] of [
    [636, 480],
    [651, 541],
    [716, 408],
    [700, 330],
    [760, 574],
    [803, 568],
    [857, 560],
  ])
    glow(x, y, 28)
  // Mark each empty stall. The long bus bays and short cart bays read
  // differently even when zoomed out, without implying live availability.
  const parking = new Path2D()
  function bays(
    at: (s: number, t: number) => XY,
    start: number,
    end: number,
    count: number,
    inner: number,
    outer: number,
    skew = 0,
    color = '#908e85',
  ) {
    const strip = new Path2D()
    const lines = new Path2D()
    strip.moveTo(...at(start, inner))
    for (let j = 0; j <= count; j++) {
      const s = start + ((end - start) * j) / count
      strip.lineTo(...at(s, inner))
      lines.moveTo(...at(s, inner))
      lines.lineTo(...at(s + skew, outer))
    }
    for (let j = count; j >= 0; j--) {
      strip.lineTo(...at(start + ((end - start) * j) / count + skew, outer))
    }
    strip.closePath()
    parking.addPath(strip)
    paint(c, strip, color)
    line(c, strip, 0.8, '#e0dccc')
    line(c, lines, 0.85, '#faf5e6')
  }
  for (const { at, start, end, gateSide, lobbySide, inset } of islands) {
    const median = new Path2D()
    median.moveTo(...at(start, 0))
    for (let s = start; s < end; s += 4) median.lineTo(...at(s, 0))
    median.lineTo(...at(end, 0))
    line(c, median, 5, '#56573c')
    line(c, median, 4, '#91a052')
    bays(at, start + inset, end - 4, gateSide, -2.5, -19, -6)
    bays(at, start + 4, end, lobbySide, 2.5, 19, -6)
  }
  for (const { at, start, end, count, depth, color } of Object.values(strips))
    bays(at, start, end, count, 0, depth, 0, color)
  paint(c, new Path2D('M713 625L875 508L954 681L938 746L900 846L812 845L787 811L722 719Z'), tile)
  for (const [x, y, r] of [
    [742, 525, 84],
    [850, 676, 87],
  ]) {
    line(c, circle(x, y, r), 3, '#7e705b')
    line(c, circle(x, y, r + 2), 1.25, '#e9d7b8')
    line(c, circle(x, y, r + 11), 1, '#efdcba')
    for (let i = 0; i < 65; i++) {
      const a = (2 * pi * i) / 65
      line(
        c,
        edge(
          [x + r * Math.sin(a), y + r * Math.cos(a)],
          [x + (r + 11) * Math.sin(a), y + (r + 11) * Math.cos(a)],
        ),
        0.78,
        '#d7b894',
      )
    }
  }
  // Main artery, terraces and garden paths
  const loop = new Path2D(
    'M650 575C558 649 564 717 606 788C635 845 578 871 645 925' +
      'C660 937 666 957 690 957C724 957 733 930 764 904' +
      'C798 876 828 837 805 792C774 746 749 743 737 666Q722 607 650 575Z',
  )
  const villas = new Path2D()
  villas.moveTo(...nodes.lawn)
  villas.quadraticCurveTo(616, 911, ...nodes.cottageApproach)
  villas.quadraticCurveTo(605, 924, ...nodes.cottageEntry)
  villas.bezierCurveTo(598, 974, 591, 1014, 551, 1064)
  villas.quadraticCurveTo(532, 1098, 467, 1129)
  villas.quadraticCurveTo(421, 1143, ...nodes.cottageFork)
  // The paved road wraps around the end cottage. A narrower lane continues
  // along the back of the garden towards the turning circle.
  const lane = new Path2D()
  lane.moveTo(...nodes.laneRear)
  lane.bezierCurveTo(368, 1047, 376, 1042, ...nodes.gardenWest)
  lane.bezierCurveTo(484, 1028, 492, 1011, 504, 968)
  const island: XY = [519, 907]
  lane.quadraticCurveTo(510, 943, ...island)
  const turning = circle(...island, 25)
  // The rear lane turns outwards around the second bank of rooms in B,
  // then narrows between their east wall and the lower plant buildings.
  const rearLane = new Path2D(
    'M667 1441Q718 1453 721 1422L732 1343Q734 1325 725 1316' +
      'L722 1311Q716 1301 720 1275L760 1012',
  )
  // Paving reaches the service doors on both sides of the lane, stepping
  // back with the plant rooms and widening around the rear return of B.
  const serviceApron = new Path2D(
    'M731 998L770 1007L747 1146L778 1160L755 1249L742 1254L740 1266' +
      'L755 1276L741 1442Q703 1454 658 1434L662 1412L698 1390L701 1340L681 1300Z',
  )
  // The rear service drive stays behind Block A. The lawn road turns
  // around the spa on the other side of the wing.
  const south = new Path2D('M760 1012Q764 988 781 983Q838 976 891 954L891 847L811 844')
  const westBend = new Path2D()
  westBend.moveTo(...nodes.laneRear)
  westBend.bezierCurveTo(328, 1070, 321, 1076, ...nodes.laneTurn)
  westBend.quadraticCurveTo(305, 1095, ...nodes.laneWest)
  westBend.bezierCurveTo(305, 1114, 310, 1119, ...nodes.laneBend)
  south.addPath(westBend)
  south.bezierCurveTo(338, 1137, 362, 1145, ...nodes.laneFoot)
  south.quadraticCurveTo(390, 1154, ...nodes.laneJunction)
  south.bezierCurveTo(400, 1170, 405, 1212, ...nodes.gardenLane)
  south.bezierCurveTo(421, 1279, 429, 1295, ...nodes.gardenCurve)
  south.quadraticCurveTo(437, 1356, ...nodes.southWalk)
  south.bezierCurveTo(496, 1387, 566, 1420, ...nodes.end)
  south.quadraticCurveTo(630, 1444, 667, 1441)
  const poolWalk = new Path2D(
    'M686 957Q672 955 675 965C690 1011 663 1048 627 1077C615 1117 654 1179 600 1252' +
      'C580 1278 571 1301 579 1330C586 1355 599 1381 602 1402Q604 1415 600 1422',
  )
  // The plaza behind the round lobby links to the perimeter road around
  // Imperial. Gates 2 and 3 open to the service lane, off the guest walk.
  const banquetRoad = new Path2D(
    'M717 410C766 400 839 467 857 534L876 533L930 504' +
      'M876 533C913 558 950 613 962 677Q968 705 945 741L891 847' +
      'M959 665L984 660',
  )
  // Curb lines are painted beneath all joined central paths.
  const drives = [loop, villas, south, poolWalk, banquetRoad]
  // Keep ground-level plants outside the raised walk and away from the
  // footpaths. Do these tests once during construction, in reference pixels.
  const clearance = canvas(1, 1)
  clearance.lineJoin = clearance.lineCap = 'round'
  // Keep the booth, planted returns and tapered service wing clear.
  const occupied = new Path2D(
    'M514 227L562 192L581 221L535 255Z' +
      'M882 602L896 596L905 605L950 684L929 717L919 693Z' + // stepped hall annex
      'M849 743L932 721L874 828L857 828Z' + // banquet service wing
      'M694 986L748 997L697 1300L710 1306L706 1332L724 1335L710 1430L625 1418Z' +
      'M767 1158L818 1171L795 1258L744 1245Z' + // plant and panel rooms
      'M747 1271L790 1278L768 1492L731 1487Z',
  )
  occupied.addPath(parking)
  occupied.addPath(serviceApron)
  // The verge beside Reception stays open, clear of generated vegetation.
  occupied.addPath(new Path2D('M661 514Q649 522 641 549Q639 555 658 560L671 566Q661 545 661 514Z'))
  // Leave the three open approaches and the full width of the twin stair
  // clear of lamps and perimeter hedges. The northern opening faces parking.
  const lawnWays = new Path2D(
    'M632 587Q641 584 641 607L661 608Q659 588 674 589L652 579Z' +
      'M705 612Q715 621 689 638L703 657Q710 644 730 646L720 624Z' +
      'M740 704Q744 715 718 721L726 739Q739 724 756 728L749 711Z',
  )
  const spaLanding = new Path2D(
    'M667 933Q691 944 715 940L713 951Q692 960 668 950Z',
  )
  occupied.addPath(lawnWays)
  occupied.addPath(spaLanding)
  // The clipped hedge is set back from the stair head on the grass side.
  occupied.rect(664, 900, 55, 28)
  for (const perimeter of [spaRoof, spaCanopy, spaGarden, spaCounter]) {
    occupied.moveTo(...perimeter[0])
    for (const p of perimeter.slice(1)) occupied.lineTo(...p)
    occupied.closePath()
  }
  const terraceEdge = new Path2D()
  terraceEdge.moveTo(...cottageTerrace[0])
  for (const [x, y] of cottageTerrace) terraceEdge.lineTo(x, y)
  terraceEdge.closePath()
  occupied.addPath(terraceEdge)
  occupied.addPath(turning)
  for (const [x, y, r] of roomFountains) occupied.addPath(circle(x, y, r + 3))
  // Road-facing and woodland edges have a narrow stone lip. The north
  // side opens across its full width into the level cottage forecourt.
  const patioCorners: XY[] = [[405, 1159], [412, 1200], [449, 1193], [441, 1152]]
  const patio = new Path2D()
  patio.moveTo(...patioCorners[0])
  for (const corner of patioCorners.slice(1)) patio.lineTo(...corner)
  patio.closePath()
  occupied.addPath(patio)
  const pathPlan = new Path2D()
  for (const p of [...drives, rearLane, lane, entry]) pathPlan.addPath(p)
  // Also clear the walking graph, including paths through paved forecourts.
  for (const [start, stop] of walkingEdges) {
    pathPlan.moveTo(...nodes[start])
    pathPlan.lineTo(...nodes[stop])
  }
  function clearOfWalk(x: number, y: number, radius: number) {
    // Keep the full width of both arrival lanes and the gate returns clear.
    if (y < 860) {
      clearance.lineWidth = 2 * (radius + 9)
      if (
        clearance.isPointInStroke(banquetRoad, x, y) ||
        clearance.isPointInStroke(entry, x, y) ||
        clearance.isPointInStroke(service, x, y)
      ) return false
    }
    clearance.lineWidth = 2 * radius
    return (
      !clearance.isPointInPath(occupied, x, y) &&
      !clearance.isPointInStroke(occupied, x, y) &&
      !clearance.isPointInStroke(pathPlan, x, y)
    )
  }
  // The lane shares the garden level behind the cottages. Feather the
  // dusty verge into the treeline, leaving the courtyard approaches open.
  line(c, lane, 34, '#99a28149')
  line(c, lane, 25, '#a8a98f7a')
  line(c, lane, 16, '#b6b19ab8')
  line(c, lane, 10, '#bfbda957')
  paint(c, turning, '#adae96')
  mottle(turning, 0.8, 0.77)
  paint(c, circle(...island, 14), '#858e6c')
  radial(c, ...island, 16, '#6c8257')
  paint(c, serviceApron, '#afa796')
  mottle(serviceApron, 0.93, 0.84)
  road(rearLane, 12, '#8a8479')
  line(c, rearLane, 10, tile)
  for (const drive of drives) line(c, drive, 28, '#1a231b36')
  for (const drive of drives) line(c, drive, 22, '#1b1c1e8d')
  for (const drive of drives) line(c, drive, 20, '#c4beb2')
  c.lineCap = 'butt'
  c.setLineDash([0.5, 3.35])
  for (const drive of drives) line(c, drive, 20, '#523a2799')
  c.setLineDash([])
  c.lineCap = 'round'
  // Lay continuous setts over the joint so no end cap crosses another road.
  for (const drive of drives) line(c, drive, 17, '#8a8479')
  for (const drive of drives) line(c, drive, 15, '#eee3d253')
  for (const drive of drives) line(c, drive, 13, tile)
  // The road broadens into the cottage walk on the inside of the turn.
  // Fill across the inner kerb so there is no separate stub or grass slit.
  const westApron = new Path2D(westBend)
  // Follow the curve all the way to the upper paving. The lower walk
  // overlaps the inner side of this apron at the same finished level.
  westApron.bezierCurveTo(350, 1142, 378, 1151, 401, 1189)
  westApron.lineTo(...patioCorners[1])
  westApron.lineTo(...patioCorners[0])
  westApron.lineTo(...patioCorners[3])
  westApron.lineTo(440, 1130)
  westApron.lineTo(379, 1089)
  westApron.lineTo(385, 1045)
  westApron.quadraticCurveTo(363, 1039, 334, 1054)
  westApron.closePath()
  paint(c, westApron, tile)
  paint(c, westApron, '#e6dac969')
  paint(c, patio, tile)
  paint(c, patio, '#e8daba55')
  mottle(patio, 0.47, 0.61)

  for (const i of [0, 1]) {
    const [x, y] = patioCorners[i], [u, v] = patioCorners[i + 1]
    line(c, edge([x, y], [u, v]), 1.9, '#5549328c')
    boxes.build((x + u) / 2, (y + v) / 2, 0.045,
      Math.hypot(u - x, v - y) * m + 0.1, 0.14, 0.25, '#dfd2bb', Math.atan2(y - v, u - x))
  }
  for (const [x, y, yaw] of [[440, 1172, Math.atan2(-41, 8)], [429, 1193, Math.atan2(7, 37)]]) {
    contact(x, y, 1.85, 0.6, yaw)
    boxes.build(x, y, 0.39, 1.85, 0.12, 0.51, '#ded2bb', yaw)
    for (const dir of [-1, 1])
      boxes.build(x + dir * 2.4 * Math.cos(yaw), y - dir * 2.4 * Math.sin(yaw),
        0.15, 0.2, 0.36, 0.42, '#b0a58e', yaw)
  }
  // Sweep off the lawn loop into the whole width of the 1101 entrance.
  // Finish under the terrace, with the shoulder tangent to the railing.
  const northApron = new Path2D(
    'M601 873C604 892 610 895 602 906C595 915 587 925 585 942' +
      'L611 944C613 923 621 917 635 930L645 925Q615 903 611 873Z',
  )
  paint(c, northApron, tile)
  paint(c, northApron, '#e6dac969')
  // Both service gates meet the dirt lane flush, with the setts ending
  // at its near edge instead of a rounded cul-de-sac across the lane.
  c.save()
  const junctions = circle(934, 502, 19)
  junctions.addPath(circle(988, 659, 19))
  c.clip(junctions)
  line(c, service, 16, '#988e7ad9')
  line(c, service, 13, '#948877')
  c.restore()
  // The treeline is the edge of Amangiri Bagh. Keep the centre clear
  // and the lower end open where the lane rounds the cottages.
  const amangiri = new Path2D(
    'M408 1010C410 984 433 947 459 914Q480 888 495 907' +
      'C504 931 484 993 451 1016Q418 1031 408 1010Z',
  )
  line(c, amangiri, 12, '#49703c70')
  paint(c, amangiri, '#397039')
  c.save()
  c.clip(amangiri)
  radial(c, 462, 962, 76, '#64a549')
  for (let x = 398; x < 550; x += 17) line(c, edge([x, 927], [x + 76, 994]), 8.5, '#ecffca0d')
  mottle(amangiri, 0.61, 0.6)
  line(c, amangiri, 15, '#15332326')
  c.restore()
  const lawn = new Path2D(
    'M651 600C596 620 589 689 609 743C665 826 592 914 662 922' +
      // Grass follows the shoulders, leaving the lower landing on the drive.
      'C667 923 664 930 670 933Q691 941 713 938C719 936 716 918 724 915' +
      'C775 894 816 825 777 794C743 767 730 748 717 699Q706 613 651 600Z',
  )
  paint(c, lawnWays, tile)
  paint(c, lawn, '#507543')
  c.save()
  c.clip(lawn)
  radial(c, 697, 746, 207, '#709447')
  mottle(lawn, 0.85, 1.2)
  // Alternating lawn stripes and subtle variation in the grass sward.
  for (let j = 0; j < 117; j++)
    radial(
      c,
      between(592, 802),
      between(590, 931),
      between(6, 30),
      pick(['#afa65a33', '#2a4a353c', '#79934f20']),
    )
  for (let x = 500; x < 960; x += 27) line(c, edge([x, 560], [x - 120, 945]), 13.5, '#e3edc70e')
  for (let j = 0; j < 9200; j++) {
    c.fillStyle = pick(['#38562f58', '#f6ed7555', '#3648224a'])
    c.fillRect(between(592, 802), between(590, 931), 0.6, between(0.4, 1.4))
  }
  line(c, lawn, 28, '#1226041c')
  line(c, lawn, 12, '#182c0421')
  c.restore()
  paint(c, spaLanding, tile)
  const stairStone = texture(pavers)
  stairStone.wrapS = stairStone.wrapT = THREE.RepeatWrapping
  group.add(lawnSteps(stairStone))
  // Butterfly Garden has two planted lobes tapering down towards Block A.
  const eastLawn = new Path2D(
    'M769 945C778 917 820 866 850 878Q867 886 851 913C838 940 816 949 791 949Q766 960 769 945Z',
  )
  const lowerLawn = new Path2D(
    'M734 957Q743 944 753 938Q763 934 764 944Q767 956 789 955Q779 967 752 966Q727 968 734 957Z',
  )
  for (const shape of [eastLawn, lowerLawn]) {
    paint(c, shape, shape === eastLawn ? '#719e48' : '#537d3b')
    mottle(shape, 0.86, 0.8)
    line(c, shape, 1.6, '#c8be9d')
  }
  const shadows: [number, number, number][] = [
    [744, 528, 119],
    [841, 681, 125],
    [619, 1002, 75],
    [394, 1095, 59],
    [478, 1064, 63],
    [536, 1021, 55],
    [557, 972, 49],
  ]
  for (const [x, y, r] of shadows) {
    shadow(x, y, r)
    shadow(x, y, r * 0.91)
  }
  for (let i = 0; i < 10; i++) shadow(717 - i * 8, 1021 + 41 * i, 59)
  // Guest-wing forecourt and circular feature at Santorini Garden.
  line(c, edge([718, 1014], [649, 1403]), 79, tile)
  line(c, edge([729, 1007], [660, 1416]), 65, '#443a2b9e')
  // Survey outlines trace the pool indentation, narrow woodland tip and
  // the worn grass clearing between the amphitheatre and the Block B drive.
  const santorini = new Path2D(
    'M470 1305Q505 1292 519 1284Q532 1274 540 1249L559 1253' +
      'Q565 1269 565 1305C565 1333 586 1374 590 1408' +
      'Q552 1405 492 1372Q459 1356 456 1330Z',
  )
  const woodland = new Path2D(
    'M412 1202L449 1194Q468 1197 485 1191L511 1179Q534 1165 536 1190' +
      'Q531 1214 535 1233C530 1259 519 1293 490 1302Q465 1312 457 1345' +
      'Q449 1340 439 1295L422 1233Z',
  )
  paint(c, santorini, '#8b934d')
  c.save()
  c.clip(santorini)
  radial(c, 535, 1323, 54, '#ae945e')
  radial(c, 491, 1305, 32, '#9b6b43ae')
  radial(c, 542, 1269, 36, '#658343')
  mottle(santorini, 1.2, 1.1)
  c.restore()
  paint(c, woodland, '#2f512e')
  mottle(woodland, 0.88, 0.84)
  const [fx, fy] = landmarks.fountain
  shadow(fx, fy, 22)
  group.add(gardenFountain())
  glow(fx, fy, 31, '#e9d7be')

  // Use the actual outline for the contact shadow and tree clearance.
  const seating = seatingTiers()
  const footprint = new Path2D()
  for (const p of seating[0]) footprint.lineTo(...p)
  footprint.closePath()
  line(c, footprint, 4, '#18202729')
  line(c, footprint, 1.4, '#19212255')
  const limestone = new THREE.MeshLambertMaterial({ color: '#dccfb2' })
  for (const [row, outline] of seating.entries()) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(X(x), -Z(y))))
    const tier = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, {
      depth: 0.25, bevelEnabled: false,
    }), limestone)
    tier.position.y = row * 0.25
    tier.rotation.x = -pi / 2
    tier.receiveShadow = tier.castShadow = true
    group.add(tier)
  }

  const lamp = (x: number, y: number, h = 1.08) => {
    shadow(x, y, 2.3)
    columns.build(x, y, h / 2, 0.17, h, 0.17, '#392f24')
    lights.build(x, y, h, 0.24, 0.22, 0.24, night ? '#ffe6bb' : '#ead9ba')
    boxes.build(x, y, h + 0.132, 0.32, 0.055, 0.32, '#544533')
    if (night) {
      glow(x, y, 15 * Math.sqrt(h))
      halos.build(x, y, h, 2.35, 2.35, 1, '#ca945d', 0, -pi * 0.5)
      halos.build(x, y, h, 2.2, 1.72, 1, '#ac7948', 0, 0)
    }
  }
  const inner: XY[] = [
    [650, 595],
    [620, 614],
    [593, 657],
    [596, 725],
    [625, 800],
    [625, 868],
    [646, 903],
    [693, 920],
    [736, 907],
    [786, 863],
    [801, 815],
    [779, 783],
    [742, 749],
    [724, 705],
    [709, 646],
    [681, 608],
    [648, 595],
  ]
  const east: XY[] = [
    [734, 952],
    [776, 927],
    [816, 891],
    [846, 881],
    [861, 902],
    [840, 941],
    [810, 958],
    [764, 966],
  ]
  // The two breaks in the wall are the gate openings. The piers mark
  // the actual ends of the masonry, so the verge also stops at each gate.
  const plazaGate: [XY, XY] = [[895, 506], [910, 534]]
  const hallGate: [XY, XY] = [[973, 649], [978, 677]]
  const approach: XY[] = [
    [576, 220],
    [589, 205],
    [609, 212],
    [684, 252],
    [735, 298],
    [740, 386],
    [799, 416],
    [873, 466],
    plazaGate[0],
  ]
  const plazaWall: XY[] = [
    plazaGate[1],
    [925, 561],
    [960, 610],
    hallGate[0],
  ]
  const serviceWall: XY[] = [
    hallGate[1],
    [977, 708],
    [964, 742],
    [937, 789],
    [916, 849],
    [909, 967],
  ]
  const eastWalls = [approach, plazaWall, serviceWall]
  // The satellite view shows an open bank all the way round the cottage
  // bend. Stop both the masonry and its formal planting at each end.
  const entranceWall: XY[] = [
    [536, 250],
    [520, 319],
    [537, 328],
    [506, 397],
    [612, 442],
    [566, 622],
    [537, 836],
  ]
  const gardenWall: XY[] = [
    [365, 1179],
    [383, 1323],
    [418, 1380],
    [570, 1435],
    [636, 1461],
    [708, 1459],
  ]
  // Offset the planting strip inwards along each wall. Trunks and lamps
  // planted on the wall's centre line would be encased in the masonry.
  function plantedEdge(path: XY[], offset: number): XY[] {
    return path.map(([x, y], i) => {
      const [x0, y0] = path[Math.max(i - 1, 0)]
      const [x1, y1] = path[Math.min(i + 1, path.length - 1)]
      const f = offset / Math.hypot(x1 - x0, y1 - y0)
      return [x + (y1 - y0) * f, y - (x1 - x0) * f]
    })
  }
  const borders = [
    inner,
    east,
    ...eastWalls.map((wall) => plantedEdge(wall, -4.8)),
    plantedEdge(entranceWall, 4.8),
  ]
  for (const path of borders) {
    along(path, 33, (x, y) => {
      if (clearOfWalk(x, y, 6)) lamp(x, y)
    })
    along(path, 18, (x, y, angle) => {
      if (!clearOfWalk(x, y, 8)) return
      boxes.build(x, y, 0.25, 1.1, 0.5, 5, '#475724', angle)
      contact(x, y, 1.2, 4.5, angle)
      shadow(x, y, 7)
    })
  }
  for (const gate of [plazaGate, hallGate]) {
    const angle = Math.atan2(gate[1][0] - gate[0][0], gate[1][1] - gate[0][1])
    for (const [x, y] of gate) {
      contact(x, y, 1.65, 1.65, angle)
      boxes.build(x, y, 1.29, 1.26, 2.58, 1.26, '#ede6d6', angle)
      boxes.build(x, y, 0.33, 1.47, 0.66, 1.47, '#a89782', angle)
      boxes.build(x, y, 2.62, 1.52, 0.21, 1.52, '#fff5e5', angle)
      lights.build(x, y, 2.94, 0.53, 0.46, 0.53, night ? '#ffdfac' : '#d4c9ad', angle)
      boxes.build(x, y, 3.2, 0.64, 0.11, 0.64, '#344e68', angle)
      glow(x, y, 25)
    }
  }
  for (const path of [entranceWall, gardenWall, ...eastWalls]) {
    // Close the outer mitres at changes of bearing. A continuous cap sits
    // above each joint, including at the two right-angle parking returns.
    for (const [x, y] of path.slice(1, -1)) {
      boxes.build(x, y, 0.73, 0.87, 1.48, 0.87, '#a49781')
      boxes.build(x, y, 1.52, 0.97, 0.14, 0.97, '#e1d9c6')
    }
    // Each span ends exactly on a bend. A fixed stride overshot the lodge
    // drive at one end and left gaps where the boundary changed direction.
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1],
        [u, v] = path[i]
      const length = Math.hypot(u - x, v - y) * m
      const wall = edge([x, y], [u, v])
      line(c, wall, 7, '#19211d35')
      line(c, wall, 4, '#18201d68')
      const graded = Math.min(y, v) < 440
      const n = Math.ceil(length / (graded ? 0.77 : 3.65)),
        angle = Math.atan2(u - x, v - y)
      let last = gardenHeight(x, y)
      for (let j = 0; j < n; j++) {
        const a = x + (u - x) * ((j + 0.5) / n),
          b = y + (v - y) * ((j + 0.5) / n)
        const next = gardenHeight(x + (u - x) * ((j + 1) / n), y + (v - y) * ((j + 1) / n))
        const rise = graded ? next - last : 0
        const offset = graded ? (last + next) / 2 - gardenHeight(a, b) : 0
        const bury = graded ? 0.45 : 0
        boxes.build(a, b, 0.65 + offset - bury, 0.54, 1.3 + 2 * bury, length / n + 0.1, '#a49781', angle, 0, rise)
        boxes.build(a, b, 1.36 + offset, 0.72, 0.15, length / n + 0.13, '#d4cdbb', angle, 0, rise)
        last = next
      }
    }
  }
  for (let i = 0; i < 14; i++) {
    const y = i * 85 + 75,
      x = 574.5 - y * 0.45
    // Continue the footing below both surfaces at the feathered road edge.
    columns.build(x, y, 3.35, 0.18, 7.3, 0.18, '#67615a')
    boxes.build(x, y, 7, 7.2, 0.13, 0.13, '#675d50', -0.423)
    for (const d of [-1, 1]) {
      lights.build(
        x + d * 11.8,
        y + d * 5.32,
        6.9,
        0.9,
        0.15,
        0.44,
        night ? '#fff5ce' : '#dacbaa',
        -0.423,
      )
      glow(x + d * 18, y + d * 8, 38, '#c9b69d', -0.423, 0.68)
    }
  }

  // Flare the walk into the deck without a lip or a cut across the paving.
  // The short bend beneath the trees is inferred between the marked edges.
  const deck = new Path2D(
    'M483 1142C496 1131 533 1121 555 1107Q578 1119 587 1105' +
      'C593 1096 596 1080 602 1073C613 1062 633 1056 635 1049L637 1038L646 1038' +
      'Q645 1056 637 1062C619 1074 609 1076 605 1091Q601 1103 608 1104' +
      'C610 1130 636 1129 626 1170Q625 1206 611 1233Q601 1236 589 1223' +
      'Q555 1236 548 1192C541 1174 521 1164 502 1187Q497 1190 494 1185Z',
  )
  // The pool apron is laid in broad terracotta slabs with contrasting
  // limestone joints. The narrower guest-wing walk keeps the resort pavers.
  const apron = canvas(96, 96)
  apron.fillStyle = '#d4c9b9'
  apron.fillRect(0, 0, 96, 96)
  const earthen = ['#c6ac8c', '#cab290', '#c3a988', '#c0a386', '#c8ad89']
  for (let row = 0; row < 6; row++)
    for (let col = 0; col < 4; col++) {
      const x = col * 24,
        y = row * 16
      apron.fillStyle = earthen[(col * 3 + row * row + Math.floor(row / 3)) % earthen.length]
      apron.fillRect(x, y, 22.8, 14.9)
      apron.fillStyle = '#4d342856'
      apron.fillRect(x, y, 22.8, 0.72)
      apron.fillRect(x, y, 0.53, 14.9)
    }
  // Resolve the slender joints on a local tile instead of oversampling the
  // entire site. The CPU generates this once for either rendering backend.
  // The same joints run from the canopy threshold to the southern landing.
  const apronBounds = { x: 473, y: 1031, width: 175, height: 247 }
  const density = scale === 1 ? 3 : 4
  const paving = canvas(apronBounds.width * density, apronBounds.height * density)
  paving.scale(density, density)
  paving.translate(-apronBounds.x, -apronBounds.y)
  const poolTile = paving.createPattern(apron.canvas, 'repeat')!
  poolTile.setTransform(new DOMMatrix().rotate(10).scale(0.235))
  // Connect the spa forecourt to the guest tower and lobby steps.
  const guestWalk = new Path2D(
    'M566 1088Q600 1036 605 972Q609 934 638 940Q657 947 676 967L707 989' +
      'L653 1315L618 1324Q577 1317 586 1260Q645 1180 601 1108Z',
  )
  paint(c, guestWalk, tile)
  mottle(guestWalk, 0.43, 0.8)
  // Trace the enclosure between the terrace and Block A in one sweep.
  // End the verge at the covered entrance. The paving runs all the way
  // through the opening from the road, leaving no kerb across the path.
  const spaVerge = new Path2D(
    'M599 1021Q603 983 612 958C621 946 637 942 652 949' +
      'C669 956 675 977 674 995C674 1013 661 1034 645 1048' +
      'L643 1034Q668 999 646 975L624 987L610 1010Z',
  )
  line(c, spaVerge, 2.2, '#d4c9b4')
  paint(c, spaVerge, '#4d6437')
  mottle(spaVerge, 0.7, 0.52)
  const spaPath = new Path2D()
  for (const p of [nodes.roomTurn, nodes.terraceFoot, nodes.spaCanopy, nodes.spa]) spaPath.lineTo(...p)
  line(c, spaPath, 12, tile)
  // Pull the apron back to the pool side of the counter. The open area
  // between the two returns is level with the paving below the canopy.
  const recess = new Path2D(
    'M547 1111C569 1098 579 1080 586 1060Q607 1060 623 1069' +
      'L626 1118L578 1122Z',
  )
  paint(c, recess, tile)
  mottle(recess, 0.54, 0.81)
  // Only Block A has crosswalks through the lawn. Block B has one
  // uninterrupted grass verge on each side of the fountain entrance.
  const blockALawns = new Path2D(
    'M662 1061Q677 1043 683 1022L676 1069Z M649 1073L659 1065L673 1076L670 1091Z ' +
      'M641 1110L666 1116L659 1151Q638 1145 641 1110Z M637 1143L658 1157L653 1188Z',
  )
  line(c, blockALawns, 1.4, '#c9c6b1')
  paint(c, blockALawns, '#587941')
  mottle(blockALawns, 0.68, 0.42)
  const blockAPath = new Path2D()
  for (const point of [nodes.roomTurn, nodes.blockAWalk, nodes.blockAEntry]) blockAPath.lineTo(...point)
  line(c, blockAPath, 10, tile)
  // Block A and B fountains keep the survey footprints and low limestone rims.
  const sprays: ReturnType<typeof fountainSpray>[] = []
  const blue = canvas(192, 192)
  blue.fillStyle = '#124365'
  blue.fillRect(0, 0, 192, 192)
  radial(blue, 93, 92, 93, '#4bb8c8')
  radial(blue, 129, 68, 51, '#9edcd981')
  mottle(circle(96, 96, 96), 0.7, 0.35, blue)
  for (let i = 0; i < 24; i++) {
    const ripple = new Path2D()
    ripple.arc(96, 96, 13 + i * 3.2, i * 2, i * 2 + 1.4)
    line(blue, ripple, 1, '#a8f4fc47')
  }
  const basins = batches(
    group,
    new THREE.CylinderGeometry(1, 1, 1, 40),
    new THREE.MeshLambertMaterial({
      map: texture(blue),
      emissive: night ? '#146093' : 0,
    }),
  )
  for (const [x, y, r] of roomFountains) {
    paint(c, circle(x, y, r + 9), tile)
    line(c, edge([x, y], [x + 34, y + 5]), 13, tile)
    mottle(circle(x, y, r + 9), 0.46, 0.65)
    shadow(x, y, r + 12)
    basins.build(x, y, 0.22, r * m, 0.44, r * m, '#ffffff')
    const spray = fountainSpray(r * m, night)
    spray.group.position.set(X(x), gardenHeight(x, y) + 0.44, Z(y))
    sprays.push(spray)
    group.add(spray.group)
    const step = (2 * pi) / 40
    for (let j = 0; j < 40; j++) {
      const a = j * step
      const rail = r + 0.6
      const u = x + Math.sin(a) * rail,
        v = y + Math.cos(a) * rail
      columns.build(u, v, 0.88, 0.045, 0.66, 0.045, '#203f6f')
      for (const h of [0.68, 1.21])
        boxes.build(u, v, h, 2 * rail * m * Math.tan(step / 2), 0.046, 0.055, '#234774', a)
      for (let tier = 0; tier < 3; tier++) {
        const d = r * m + 0.16 + tier * 0.32
        const h = 0.56 - 0.18 * tier
        const color = tier === 0 ? '#ebe1cb' : tier === 1 ? '#b6a795' : '#d4c9b5'
        boxes.build(
          x + (Math.sin(a) * d) / m,
          y + (Math.cos(a) * d) / m,
          h / 2,
          (d + 0.16) * Math.tan(step / 2) * 2,
          h,
          0.33,
          color,
          a,
        )
      }
    }
    glow(x, y, r + 17, '#82d7ef')
  }
  basins.flush()
  // The façade walk stays open from the pool to the perimeter road.
  // The two arcs leave a paved apron on both sides of the round basin.
  const frontage = new Path2D(
    'M650 1192L669 1199L633 1426Q620 1429 607 1419' +
      'C607 1391 589 1363 584 1329Q579 1299 597 1272Q630 1230 650 1192Z',
  )
  paint(c, frontage, tile)
  mottle(frontage, 0.45, 0.78)
  // The drawing uses the same paving hatch on the fountain apron and
  // the pool landing. Both approaches open directly onto the curved road.
  const checks = canvas(32, 32)
  checks.fillStyle = '#bda887'
  checks.fillRect(0, 0, 32, 32)
  checks.fillStyle = '#d1c1a5'
  checks.fillRect(0, 0, 16, 16)
  checks.fillRect(16, 16, 16, 16)
  const inlay = paving.createPattern(checks.canvas, 'repeat')!
  inlay.setTransform(new DOMMatrix().rotate(-6).scale(0.17))
  const court = new Path2D(
    'M636 1294L632 1321L591 1345C581 1312 577 1307 602 1269Z',
  )
  line(c, court, 1.6, '#dbd3c0')
  paint(c, court, inlay)
  mottle(court, 0.54, 0.69)
  const blockBLawns = new Path2D(
    'M650 1205L636 1294C626 1284 617 1281 604 1281Q595 1281 602 1269' +
      'C618 1246 637 1234 650 1205Z ' +
      'M632 1321L618 1415Q613 1411 611 1400C608 1382 596 1362 591 1345' +
      'Q588 1335 599 1334Q620 1334 632 1321Z',
  )
  line(c, blockBLawns, 2.2, '#8a8271')
  line(c, blockBLawns, 1.7, '#ddd6c4')
  paint(c, blockBLawns, '#658d49')
  mottle(blockBLawns, 0.67, 0.55)
  c.save()
  c.clip(blockBLawns)
  line(c, blockBLawns, 4, '#253d222a')
  c.restore()
  // The Block B landing is an inlay in the pool paving. Follow the inside
  // bend of the walk, rounding back into the deck along the lawn.
  const landing = new Path2D(
    'M611 1221Q599 1236 586 1256C579 1254 576 1251 575 1243L587 1224Z',
  )
  line(paving, landing, 2.4, '#978877')
  line(paving, landing, 1.8, '#d9cdb9')
  paint(paving, landing, inlay)
  mottle(landing, 0.52, 0.32, paving)
  line(paving, deck, 1.4, '#cec5b3')
  // Preserve the same base tone through the contact shadows of the terrace
  // when far overhead cameras lose depth precision between ground and tile.
  paint(c, deck, poolTile)
  paint(paving, deck, poolTile)
  mottle(deck, 0.49, 0.32, paving)
  mottle(deck, 0.36, 1.2, paving)
  // The west end wraps around the raised circular lawn. Keep the coping,
  // water and in-pool lights on the same clockwise curve.
  const pool = poolLayout()
  const { ring } = pool
  const slab = canvas(64, 64)
  const shade = slab.createLinearGradient(0, 0, 0, 64)
  shade.addColorStop(0, '#c2c9c5')
  shade.addColorStop(0.26, '#f2f3f1')
  shade.addColorStop(1, '#ffffff')
  slab.fillStyle = shade
  slab.fillRect(0, 0, 64, 64)
  slab.fillStyle = '#1a332e52'
  slab.fillRect(0, 0, 1.5, 64)
  const stone = new THREE.MeshLambertMaterial({ vertexColors: true, map: texture(slab) })
  for (const edge of [poolRim(pool, pick), poolSteps(pool.arc)]) {
    const part = new THREE.Mesh(edge, stone)
    part.receiveShadow = true
    part.castShadow = true
    group.add(part)
  }
  const bank = new Path2D()
  for (const p of pool.arc) bank.lineTo(p.x, p.y)
  line(c, bank, 28, '#233e2d75')
  line(c, bank, 24, '#4b6056')
  const edgePath = new Path2D()
  ring.forEach((p) => edgePath.lineTo(p.x, p.y))
  edgePath.closePath()
  line(paving, edgePath, 6.5, '#928470')
  line(paving, edgePath, 5.7, '#e7ddc7')
  paint(paving, edgePath, '#0f797b')
  paving.clip(deck)
  // Soft daylight occlusion follows each foundation, including the retaining
  // wall that spans grass, paving and the higher-resolution pool deck.
  function footing(path: Path2D, width = 0, ctx = c) {
    line(ctx, path, width + 21, '#111c2620')
    line(ctx, path, width + 13, '#111c2622')
    line(ctx, path, width + 7, '#10182038')
    line(ctx, path, width + 3, '#0c121950')
  }
  const poolWall = new Path2D()
  for (const [x, y] of terraceFront.slice(4)) poolWall.lineTo(x, y)
  footing(poolWall)
  footing(poolWall, 0, paving)
  const counter = new Path2D()
  for (const p of spaCounter) counter.lineTo(...p)
  counter.closePath()
  footing(counter)
  footing(counter, 0, paving)
  footing(circle(745, 529, 15 / m))
  footing(circle(839, 678, 21.13 / m))
  c.lineCap = 'butt'
  footing(new Path2D('M724 993L688 1205L655 1421'), 12.1 / m)
  c.lineCap = 'round'
  // Keep the lights on the inside of the same continuous stone rim.
  ring.forEach((p, i) => {
    if (pool.overflow(i) || i % 9 !== 0) return
    const q = ring[(i + 1) % ring.length],
      dx = q.x - p.x,
      dy = q.y - p.y
    const len = Math.hypot(dx, dy),
      a = Math.atan2(dx, dy)
    const u = (p.x + q.x) / 2 - (0.26 * dy) / len,
      v = (p.y + q.y) / 2 + (0.26 * dx) / len
    lights.build(u, v, 0.126, 0.068, 0.041, 0.36, night ? '#c6f2f7' : '#93b6bc', a)
    if (night) halos.build(u, v, 0.17, 2.7, 2.7, 1, '#63b9d2', 0, -pi * 0.5)
  })
  // Two crescent-shaped tiled sills separate the shallows from the main
  // basin. Terminate both on the sampled coping so no joint hangs over land.
  for (const curve of pool.sills) {
    const sill = curve.getPoints(24)
    for (let i = 1; i < sill.length; i++) {
      const p = sill[i - 1],
        q = sill[i],
        width = p.distanceTo(q) * m
      const x = (p.x + q.x) / 2,
        y = (p.y + q.y) / 2
      const a = Math.atan2(q.x - p.x, q.y - p.y)
      boxes.build(x, y, 0.064, 0.36, 0.12, width + 0.022, '#0a6980', a)
      boxes.build(x, y, 0.131, 0.22, 0.021, width - 0.004, '#81cfda', a)
    }
  }
  // Paired stainless handrails emerge from the water, curve back to the
  // paving and meet the same local tangent as the coping.
  const handrail = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, -0.32),
    new THREE.Vector3(0, 0.69, -0.32),
    new THREE.Vector3(0, 0.95, -0.18),
    new THREE.Vector3(0, 1.01, 0.06),
    new THREE.Vector3(0, 0.84, 0.29),
    new THREE.Vector3(0, 0, 0.37),
  ])
  const rails = batches(group, new THREE.TubeGeometry(handrail, 15, 0.027, 6), solid)
  for (const i of pool.rails) {
    const p = ring[i],
      q = ring[i + 1],
      a = Math.atan2(q.y - p.y, p.x - q.x)
    for (const sign of [-1, 1]) {
      const dx = (Math.cos(a) * sign * 0.29) / m,
        dy = (Math.sin(a) * sign * 0.29) / m
      rails.build(p.x + dx, p.y - dy, 0, 1, 1, 1, '#d3d9dc', a)
    }
  }
  rails.flush()
  const waterGeometry = new THREE.ShapeGeometry(
    new THREE.Shape(ring.map((p) => new THREE.Vector2(X(p.x), -Z(p.y)))),
  )
  const bed = poolFloor(waterGeometry, pool, edgePath, night)
  const waves = gpuWater?.(bed)
  const clock = waves?.clock ?? { value: 0 }
  const water = new THREE.Mesh(
    waterGeometry,
    waves?.material ??
      new THREE.ShaderMaterial({
        uniforms: { clk: clock, night: { value: night ? 1 : 0 }, basin: { value: bed } },
        vertexShader: `
      varying vec3 pos;
      varying vec2 bedUV;
      void main(){
        bedUV=uv;
        vec4 world=modelMatrix*vec4(position,1.);
        pos=world.xyz;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
        fragmentShader: `
      varying vec3 pos;
      varying vec2 bedUV;
      uniform sampler2D basin;
      uniform float clk,night;
      float wave(vec2 p){
        float a=sin(p.x*5.1 + p.y*3.7 + clk*1.9);
        float b=sin(p.x*3.4 - p.y*4.3 + clk*1.2 + a*.46);
        return sin(p.y*8.1 - clk*2.0 + b*.9)+a+b;
      }
      void main(){
        vec2 uv=pos.xz;
        float x=wave(uv*.86+.41*vec2(sin(uv.y*.6),cos(uv.x*.9)));
        float y=wave(uv.yx*1.33+vec2(cos(uv.x*.6),sin(uv.y*.7)));
        vec3 n=normalize(vec3(x*.031,1.,y*.026));
        vec3 eye=normalize(cameraPosition-pos);
        vec3 ray=reflect(-eye,n);
        float spec=pow(max(dot(ray,normalize(vec3(-300.,210.,82.))),0.),280.);
        float fres=pow(1.-clamp(dot(eye,n),0.,1.),3.4);
        float caustic=pow(max(1.-abs(sin(uv.x*6.8+x*.78)+sin(uv.y*8.7+y*.94)),0.),9.);
        vec3 color=texture2D(basin,bedUV+n.xz*.038).rgb*(1.+caustic*.31+x*.038);
        // Glancing rays pick up the sky and fragmented reflections of the
        // lit guest balconies lining the east side of the swimming pool.
        vec3 reflectColor=mix(vec3(.39,.61,.77),vec3(.032,.061,.12),night);
        float wall=(10.-uv.x)/max(ray.x,.001);
        vec2 h=vec2(uv.y+ray.z*wall,ray.y*wall);
        if(h.y>0. && h.y<15. && h.x>40. && h.x<162.){
          vec2 cell=fract(h/vec2(4.75,3.75));
          float lamp=smoothstep(.24,.33,cell.x)*(1.-smoothstep(.61,.68,cell.x))
            *smoothstep(.11,.21,cell.y)*(1.-smoothstep(.69,.77,cell.y));
          reflectColor=mix(vec3(.19,.24,.29),vec3(1.6,.79,.24),lamp*(.12+.88*night));
        }
        color=mix(color,reflectColor,.018+.69*fres);
        gl_FragColor=vec4(color+spec*vec3(1.8,1.67,1.51)*(1.-.94*night),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
      }),
  )
  water.rotation.x = -pi / 2
  water.position.y = 0.095
  group.add(water)
  const fabric = canvas(240, 96)
  for (let i = 0; i < 10; i++) {
    fabric.fillStyle = i % 2 ? '#eadfca' : '#fff8e5'
    fabric.fillRect(i * 24, 0, 24, 96)
    fabric.fillStyle = '#6b514045'
    fabric.fillRect(i * 24, 0, 2, 96)
    fabric.fillStyle = '#c7ab85'
    fabric.fillRect(i * 24, 89, 24, 3)
  }
  const umbrellas = batches(
    group,
    new THREE.ConeGeometry(0.5, 1, 10, 1, true),
    new THREE.MeshLambertMaterial({ map: texture(fabric), side: THREE.DoubleSide }),
  )
  // Keep the centre of the deck and the steps free. The narrow strip
  // below the cottage walk has room for pairs of chairs without canopies.
  const lounges: [number, number, 'chair' | 'shade' | 'cabana'][] = [
    [498, 1142, 'chair'],
    [510, 1137, 'chair'],
    [522, 1132, 'chair'],
    [578, 1120, 'cabana'],
    [596, 1135, 'shade'],
    [608, 1155, 'cabana'],
    [611, 1177, 'shade'],
    [609, 1199, 'cabana'],
  ]
  occupied.addPath(deck)
  occupied.addPath(landing)
  lounges.forEach(([x, y, kind]) => {
    const a = kind === 'chair' ? 0.41 : Math.atan2(559 - x, 1181 - y)
    // Cobalt cabanas alternate with paired powder-blue loungers and
    // canvas parasols, all facing the centre of the pool.
    if (kind === 'cabana') {
      contact(x, y, 2.7, 2.21, a, paving)
      boxes.build(x, y, 0.19, 2.6, 0.38, 2.06, '#826542', a)
      boxes.build(x, y, 0.47, 2.55, 0.18, 2.03, '#a4ceeb', a)
      boxes.build(x, y, 2.21, 2.74, 0.14, 2.2, '#3269a4', a)
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          const u = x + (1.22 * side * Math.cos(a) + 0.94 * end * Math.sin(a)) / m
          const v = y + (0.94 * end * Math.cos(a) - 1.22 * side * Math.sin(a)) / m
          boxes.build(u, v, 1.18, 0.083, 2.1, 0.09, '#edead8', a)
          boxes.build(u, v, 1.68, 0.21, 1.03, 0.34, '#3975b4', a, 0.19 * end)
          boxes.build(u, v, 0.86, 0.2, 0.67, 0.29, '#2f6399', a, -0.25 * end)
        }
      }
      glow(x, y, 12, '#8ba5dc')
      return
    }
    if (kind === 'shade') {
      columns.build(x, y, 1.3, 0.091, 2.6, 0.091, '#816649')
      umbrellas.build(x, y, 2.31, 3.27, 0.57, 3.27, '#fff5e7', a)
      radial(paving, x, y, 9, '#172017be')
    }
    const spacing = kind === 'chair' ? 2.2 : 3.5
    for (const k of [-1, 1]) {
      const u = x + Math.cos(a) * spacing * k,
        v = y - Math.sin(a) * spacing * k
      contact(u, v, 0.9, 2.23, a, paving)
      boxes.build(u, v, 0.27, 0.84, 0.32, 2.16, '#493928', a)
      boxes.build(u, v, 0.49, 0.71, 0.12, 1.94, '#9ac6e8', a)
      boxes.build(
        u + Math.sin(a) * 2.34,
        v + Math.cos(a) * 2.34,
        0.577,
        0.73,
        0.04,
        0.48,
        '#29819b',
        a,
      )
      boxes.build(
        u + Math.sin(a) * 2.92,
        v + Math.cos(a) * 2.92,
        0.601,
        0.728,
        0.014,
        0.04,
        '#f8eee1',
        a,
      )
      boxes.build(
        u - 2.43 * Math.sin(a),
        v - 2.43 * Math.cos(a),
        0.67,
        0.72,
        0.15,
        0.79,
        '#a5d0ef',
        a,
        0.5,
      )
    }
    if (night) radial(paving, x, y, 15, '#93c9d965')
  })
  umbrellas.flush()
  const finish = texture(paving)
  const apronMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(apronBounds.width * m, apronBounds.height * m),
    new THREE.MeshLambertMaterial({
      map: finish,
      alphaTest: 0.48,
      emissiveMap: night ? finish : null,
      emissive: night ? '#ffe0be' : 0,
      emissiveIntensity: 0.24,
    }),
  )
  apronMesh.rotation.x = -pi / 2
  apronMesh.position.set(
    X(apronBounds.x + apronBounds.width / 2),
    0.019,
    Z(apronBounds.y + apronBounds.height / 2),
  )
  apronMesh.receiveShadow = true
  group.add(apronMesh)

  // Trees use interlocking leaf clusters at different inclinations, so the
  // silhouette holds up at low and high camera elevations without billboarding.
  const leaves = canvas(256, 256)
  for (let i = 0; i < 190; i++) {
    const a = rand() * pi * 2,
      r = Math.sqrt(rand()) * 101
    const x = 128 + Math.cos(a) * r,
      y = 128 + Math.sin(a) * r
    const v = between(75, 185) - 0.35 * (y - 128)
    const radius = between(9, 26)
    const color = (val: number) => 'rgb(' + val + ',' + val + ',' + val + ')'
    paint(leaves, circle(x, y, radius * 0.61), color(v))
    for (let j = 0; j < 55; j++) {
      const l = rand() * pi * 2
      const rr = radius * Math.sqrt(rand()),
        xx = x + Math.cos(l) * rr,
        yy = y + Math.sin(l) * rr
      leaves.fillStyle = color(v + between(-40, 55) - (yy - y) * 1.5)
      leaves.fillRect(xx, yy, between(1, 6), between(1, 5))
    }
  }
  const foliage = new THREE.MeshLambertMaterial({
    map: canopy,
    alphaTest: 0.38,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
  })
  const crowns = batches(group, canopyGeometry(), foliage)
  // Bougainvillea keeps its green foliage beneath the clusters of bracts.
  const flowers = canvas(256, 256)
  flowers.drawImage(leaves.canvas, 0, 0)
  flowers.globalCompositeOperation = 'source-atop'
  flowers.fillStyle = '#39563cbf'
  flowers.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 66; i++) {
    const x = rand() * 256,
      y = rand() * 256
    for (let j = 0; j < 23; j++) {
      const u = x + between(-17, 17),
        v = y + between(-13, 13)
      paint(
        flowers,
        circle(u, v, between(2.2, 6)),
        pick(['#bf6378', '#813944', '#d39391', '#aa536f']),
      )
      flowers.fillStyle = '#fdddb3'
      flowers.fillRect(u, v, 1.5, 1.7)
    }
  }
  const flowering = batches(
    group,
    new THREE.PlaneGeometry(),
    new THREE.MeshLambertMaterial({
      map: texture(flowers),
      alphaTest: 0.38,
      side: THREE.DoubleSide,
    }),
  )
  const green = ['#a3bec7', '#c7ccb8', '#aecdb8', '#87acbf', '#b7c9b6', '#d3d0c4']
  const bracts = ['#f7d6c9', '#eddde5', '#eee7da', '#e5c9bc']
  function bush(x: number, y: number, d: number, h: number, shade: string) {
    const a = rand() * pi
    if (bracts.includes(shade)) {
      for (let i = 0; i < 3; i++)
        flowering.build(x, y, h, d, d, 1, shade, a + (i * 2 * pi) / 3, -0.61)
      flowering.build(x, y, h + 0.19 * d, d, d, 1, shade, a, -pi * 0.5)
    } else {
      crowns.build(x, y, h, d, d * 0.97, d * 0.89, shade, a * 2, 0.19 * Math.cos(4 * a))
    }
    shadow(x, y, Math.max(3, d * 2.77))
  }
  function tree(x: number, y: number, h: number) {
    const d = h * between(0.71, 1.12)
    shadow(x, y, h * 0.77)
    columns.build(x, y, h * 0.33, h * 0.055, h * 0.66, h * 0.055, '#594129')
    const hue = pick(green)
    bush(x, y, d, h * 0.68, hue)
    bush(x + d * 0.68, y + d * 0.74, d * 0.62, h * 0.63, hue)
    bush(x - d * 0.78, y - d * 0.8, d * 0.54, h * 0.58, hue)
  }
  // Distinctive date palms: fine pinnate leaflets along a curved midrib.
  const bark = canvas(64, 256)
  const barkColor = bark.createLinearGradient(0, 0, 0, 256)
  barkColor.addColorStop(0, '#645230')
  barkColor.addColorStop(0.23, '#b3956d')
  barkColor.addColorStop(0.87, '#997753')
  barkColor.addColorStop(1, '#48301f')
  bark.fillStyle = barkColor
  bark.fillRect(0, 0, 64, 256)
  for (let j = 0; j < 256; j += 6) {
    const scar = new Path2D()
    scar.moveTo(0, j)
    for (let k = 0; k < 64; k += 4) scar.lineTo(k, j + between(-1, 1))
    scar.lineTo(64, j)
    line(bark, scar, 2, '#36200db0')
    bark.save()
    bark.translate(0, 1.5)
    line(bark, scar, 1.4, '#deb480a9')
    bark.restore()
  }
  // Reuse the bark texture for raking amber light. The highlights follow
  // each trunk's silhouette and retain the shadows between its growth rings.
  const barkMap = texture(bark)
  const trunks = batches(
    group,
    new THREE.CylinderGeometry(0.35, 0.5, 1, 9, 1, true),
    new THREE.MeshLambertMaterial({
      map: barkMap,
      emissiveMap: night ? barkMap : null,
      emissive: night ? 0xffc186 : 0,
      emissiveIntensity: 0.48,
    }),
  )
  const frond = canvas(96, 256)
  line(frond, edge([48, 0], [48, 256]), 3, '#c3c999')
  for (let j = 0; j < 110; j++) {
    const t = j / 110,
      w = Math.sin(pi * t) ** 0.72 * 43
    for (const sign of [1, -1]) {
      const v = between(142, 240)
      line(
        frond,
        edge([48, t * 251], [48 + sign * w * between(0.6, 1), t * 251 - w * between(0.27, 0.7)]),
        between(1.45, 3.15),
        'rgb(' + v + ',' + v + ',' + v + ')',
      )
    }
  }
  const leafShape = new THREE.PlaneGeometry(1, 1, 1, 5)
  const pos = leafShape.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5
    pos.setXYZ(i, pos.getX(i), Math.sin(t * 2.64) * 0.94 - t * t * 0.83, t)
  }
  leafShape.computeVertexNormals()
  const palms = batches(
    group,
    leafShape,
    new THREE.MeshLambertMaterial({ map: texture(frond), alphaTest: 0.18, side: THREE.DoubleSide }),
  )
  function palm(x: number, y: number, h: number) {
    // Include the full frond sweep, not just the narrow trunk at ground level.
    clearance.lineWidth = 30
    if (clearance.isPointInPath(occupied, x, y) || clearance.isPointInStroke(occupied, x, y)) return
    trunks.build(x, y, h * 0.5, 0.45, h, 0.45, '#fff8e3')
    columns.build(x, y, h - 0.37, 0.69, 1.02, 0.69, '#656438')
    shadow(x, y, 2.65)
    shadow(x, y, 11)
    const a = rand() * pi
    for (let i = 0; i < 15; i++) {
      const size = i > 9 ? between(1.1, 2.2) : between(2.5, 3.6)
      palms.build(
        x,
        y,
        h - 0.21,
        between(0.88, 1.46),
        between(1.22, 1.8),
        size,
        i > 9
          ? pick(['#a7c36a', '#9ab868', '#b0c67c'])
          : pick(['#6c8953', '#547344', '#759451', '#5f8053']),
        a + i * 2.4,
        i > 9 ? between(-0.87, -0.54) : between(0.025, 0.35),
      )
    }
    if (night) {
      const offset = 1.65
      const u = x + Math.sin(a) * offset,
        v = y + Math.cos(a) * offset
      glow(u, v, 12, '#e8b578', a, 0.76)
      halos.build(u, v, 0.16, 1.5, 1.5, 1, '#b7814c', 0, -pi * 0.5)
    }
  }
  for (const path of borders) {
    along(path, 24, (x, y, a, i) => {
      if (!clearOfWalk(x, y, 8)) return
      if (path === inner && x > 718 && y > 657 && y < 750) return
      if (i % 3 === 0) palm(x, y, between(4.5, 7.4))
      else tree(x, y, between(2.6, 4.8))
    })
    along(path, 8, (x, y) => {
      if (!clearOfWalk(x, y, 7)) return
      bush(
        x,
        y,
        between(1.55, 2.45),
        0.78,
        rand() < 0.28 ? pick([bracts[0], bracts[1], '#c6b57d']) : pick(green),
      )
    })
  }
  // Keep the rest of the estate's planting stable when the pool verge changes.
  s = 2909349631
  for (const [x, y] of [
    [630, 587],
    [715, 612],
    [774, 761],
    [728, 944],
    [666, 1000],
    [680, 280],
    [723, 350],
    [638, 428],
    [718, 1411],
    [667, 1053],
  ])
    if (clearOfWalk(x, y, 6)) palm(x, y, between(4.8, 7.2))
  // Keep the arrival planting independent of the seed for the rest of
  // the property. The low, clipped hedge faces the opening in the gate.
  const landscapeSeed = s
  function hedge(start: number, end: number, depth: number, height: number, width: number) {
    const [a, b] = lot(start, depth)
    const [u, v] = lot(end, depth)
    line(c, edge([a, b], [u, v]), width / m, '#354729')
    const count = Math.ceil((end - start) * m / 0.68)
    for (let i = 0; i <= count; i++) {
      const [x, y] = lot(start + (end - start) * i / count, depth)
      const top = height + between(-0.11, 0.11)
      crowns.build(x, y, top * 0.26, 1.65, top * 1.5, width, pick(green), lotYaw + between(-0.25, 0.25))
      crowns.build(x, y, top * 0.81, 1.5, top * 0.57, width, pick(green), lotYaw + between(-0.38, 0.38))
      shadow(x, y, width * 2.4)
    }
  }
  hedge(25, 88, -49, 2.23, 2.8)
  hedge(6, 116, -13, 1.94, 2.27)
  hedge(-37, 104, 40, 1.74, 2.2)
  // Slim upright trees behind the first hedge silhouette against the
  // reception rotunda. Keep the turning end free for the uphill lane.
  const cypress = new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.36, 0.08), new THREE.Vector2(0.39, 0.31),
    new THREE.Vector2(0.27, 0.66), new THREE.Vector2(0.13, 0.9), new THREE.Vector2(0, 1),
  ], 8)
  const spires = batches(group, cypress, solid)
  for (let i = 0; i < 13; i++) {
    const [x, y] = lot(23 + i * 5.25, -47)
    const h = between(4.2, 5.1)
    const shade = pick(['#8eaa9b', '#91a99b', '#859ca1'])
    columns.build(x, y, 1.13, 0.13, 2.36, 0.13, '#635645')
    spires.build(x, y, 1.04, 0.86, h - 0.5, 0.88, pick(['#243e28', '#344931', '#314437']), i)
    crowns.build(x, y, h * 0.55, 0.92, h * 0.59, 0.9, shade, i)
    crowns.build(x, y, h * 0.85, 0.49, h * 0.36, 0.48, shade, i)
  }
  spires.flush()
  // The narrow dark canopy is parallel to the charging bays in the aerial.
  const [cx, cy] = lot(41, -24)
  const canopyWidth = 36 * m
  contact(cx, cy, canopyWidth, 3.5, lotYaw)
  boxes.build(cx, cy, 2.77, canopyWidth, 0.17, 3.65, '#c4c5b8', lotYaw)
  for (let i = 0; i < 8; i++) {
    const [x, y] = lot(25.25 + i * 4.5, -24)
    boxes.build(x, y, 2.87, canopyWidth / 8 - 0.052, 0.06, 3.51, '#374d51', lotYaw)
  }
  for (const col of [25, 41, 57]) {
    const [x, y] = lot(col, -19)
    boxes.build(x, y, 1.35, 0.14, 2.76, 0.14, '#52605d', lotYaw)
    const [u, v] = lot(col, -20.4)
    boxes.build(u, v, 0.75, 0.5, 1.5, 0.36, '#eeeedd', lotYaw)
    boxes.build(u, v, 1.11, 0.39, 0.42, 0.39, '#234241', lotYaw)
  }
  // Dense foliage on the cut above the bend and either side of the
  // roadside approach. Keep the driveway and charging aisle open.
  for (const [x, y, h] of [
    [573, 202, 6.4], [581, 211, 6.6], [589, 198, 5.7], [597, 198, 4.9],
    [531, 257, 5.9], [539, 258, 5.4], [536, 268, 6.2], [531, 279, 5.5],
    [530, 289, 6.1], [527, 302, 5.4], [528, 311, 6.5], [538, 316, 5.8],
    [569, 197, 8.9], [583, 187, 8.1], [596, 179, 8.5], [554, 190, 4.9],
  ]) tree(x, y, h)
  along(approach.slice(1, 6), 7, (x, y) => {
    tree(x + 3, y - 4, between(4.3, 7.5))
  })
  along([[544, 333], [516, 394], [555, 411]], 5, (x, y) => {
    bush(x, y, between(2.7, 3.8), 1.05, pick(green))
  })
  s = landscapeSeed
  // Low planting down the centre of each parking island.
  for (const { at, start, end } of islands) {
    const count = Math.round((end - start) / 5)
    for (let j = 0; j <= count; j++) {
      const [x, y] = at(start + ((end - start) * j) / count, 0)
      bush(x, y, 1.3, 0.6, j % 6 === 0 ? bracts[0] : pick(green))
    }
  }
  const beds: XY[][] = [
    [
      [655, 530],
      [654, 514],
      [663, 486],
    ],
    [
      [678, 582],
      [656, 566],
      [651, 549],
    ],
    [
      [754, 592],
      [773, 590],
      [800, 580],
    ],
    [
      [831, 559],
      [841, 537],
      [842, 530],
    ],
    [
      [782, 444],
      [749, 437],
      [731, 432],
    ],
    [
      [674, 427],
      [663, 433],
      [645, 448],
      [630, 471],
    ],
    [
      [763, 626],
      [751, 641],
    ],
    [
      [809, 769],
      [833, 778],
      [837, 803],
    ],
    [
      [944, 640],
      [939, 608],
      [899, 588],
    ],
    [
      [565, 292],
      [580, 302],
      [602, 304],
    ],
  ]
  for (const bed of beds) {
    along(bed, 6, (x, y, a, i) => {
      if (!clearOfWalk(x, y, 7.8)) return
      contact(x, y, 2.2, 1.75, a)
      boxes.build(x, y, 0.19, 2.12, 0.38, 1.62, '#d9c4a0', a)
      boxes.build(x, y, 0.386, 1.89, 0.052, 1.59, '#503422', a)
      bush(x, y, 2.38, 0.96, i % 4 < 2 ? pick([bracts[2], bracts[3], '#c4ad77']) : pick(green))
      if (i % 7 === 0) lamp(x, y, 1.16)
      if (i % 6 === 1 && y < 1150) palm(x, y, between(3.8, 5.65))
      if (night && i % 3 === 0) glow(x, y, 16, '#cf9d68', a + pi / 2, 0.62)
    })
  }
  for (const [x, y] of [
    [646, 435],
    [623, 488],
    [613, 539],
    [772, 580],
    [924, 703],
    [828, 791],
    [805, 743],
    [887, 754],
    [837, 791],
    [773, 772],
  ]) {
    if (!clearOfWalk(x, y, 7)) continue
    lamp(x, y, 1.55)
    bush(x, y, 2.7, 0.73, '#a4b889')
  }
  // Start the hillside from its own seed, independent of the flower beds.
  s = 1627822286
  // A denser line on the hillside and spaced, smaller trees by the drive.
  // The path to the lawn stays open from the southern bend.
  const grove: XY[] = [
    [398, 1012],
    [402, 998],
    [408, 985],
    [413, 971],
    [423, 961],
    [429, 947],
    [438, 934],
    [447, 921],
    [456, 911],
    [467, 899],
    [477, 888],
    [492, 879],
  ]
  const verge: XY[] = [
    [490, 916],
    [495, 935],
    [492, 952],
    [485, 970],
    [478, 986],
    [465, 1000],
    [447, 1013],
  ]
  for (const [x, y] of grove) {
    tree(x, y, between(4.6, 6.3))
    bush(x - between(6, 11), y - between(4, 9), between(2.6, 4.1), 1.3, pick(green))
  }
  for (const [i, [x, y]] of verge.entries()) {
    tree(x, y, between(3.2, 4.3))
    if (i % 2 === 0) lamp(x - 3, y + 4, 0.76)
  }
  // Steeper tree-covered margins of the site.
  for (const [x, y, w, h, n] of [
    [471, 869, 85, 144, 96],
    [394, 984, 89, 47, 27],
    [453, 659, 68, 86, 31],
    [837, 239, 78, 148, 51],
    [1004, 680, 42, 236, 74],
    [841, 1283, 97, 204, 93],
    [315, 1360, 56, 116, 28],
    [613, 1534, 155, 60, 55],
    [252, 413, 49, 110, 18],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = rand() * pi * 2,
        r = Math.sqrt(rand()),
        u = x + w * r * Math.cos(a),
        v = y + h * r * Math.sin(a)
      if (Math.abs(u - (574 - v * 0.45)) > 73) {
        // Keep the full tree crown clear of the cottage enclosure and its
        // rear gates. At the south end, hold trees off the service roofs.
        if (!clearOfWalk(u, v, u < 600 && v > 900 ? 22 : 14)) continue
        clearance.lineWidth = 36
        if (clearance.isPointInPath(amangiri, u, v) || clearance.isPointInStroke(amangiri, u, v))
          continue
        tree(u, v, between(3.6, 10.2))
      }
    }
  }
  for (let i = 0; i < 105; i++) {
    const y = between(255, 1200)
    bush(574 - 0.45 * y, y, between(1.8, 2.5), 0.9, pick(green))
  }
  // Keep the green open. A thin line of planting follows its outer arc
  // and returns along the pool, clear of both approaches to the deck.
  const spaEdge = spaGarden.slice(5, 10)
  for (const bed of [spaEdge, ...spaPoolBeds]) {
    along(bed, 3.6, (x, y) => {
      const d = between(1.02, 1.43)
      bush(x, y, d, d * 0.38, pick(green))
    })
  }
  for (const [x, y] of [
    [603, 1065], [619, 1057], [608, 1094], [611, 1116],
    [626, 1140], [624, 1183], [617, 1210],
  ]) {
    tree(x, y, between(2.5, 3.6))
  }
  // Trees stop at the last Block A island. Both Block B lawns are open grass.
  for (const [x, y] of [
    [652, 1123], [651, 1138], [650, 1160],
  ]) {
    if (clearance.isPointInPath(blockALawns, x, y) && clearOfWalk(x, y, 5))
      tree(x, y, between(2.6, 3.6))
  }
  // A staggered, irregular canopy with a lower green layer in the gaps.
  // Seed this patch independently and leave the pool rim and road open.
  s = 11751248
  for (let v = 1178; v < 1345; v += 9) {
    for (let u = 412; u <= 537; u += 10) {
      const x = u + between(-4, 4), y = v + between(-4, 4)
      if (!clearance.isPointInPath(woodland, x, y) || !clearOfWalk(x, y, 8)) continue
      clearance.lineWidth = 12
      if (clearance.isPointInPath(footprint, x, y) || clearance.isPointInStroke(footprint, x, y)) continue
      clearance.lineWidth = 15
      const fringe = clearance.isPointInStroke(woodland, x, y)
      tree(x, y, fringe ? between(2.8, 4.3) : between(3.8, 7.2))
      bush(x + between(-4, 4), y + between(-4, 4), between(1.9, 3.6), 1.1, pick(green))
    }
  }
  // Keep perimeter planting at its original positions, independent of the
  // number of trees that fit behind the amphitheatre.
  s = 1686324556
  along(plantedEdge(gardenWall, 9), 9, (x, y) => {
    const u = x + between(-3, 3), v = y + between(-4, 4)
    if (!clearOfWalk(u, v, 13)) return
    tree(u, v, between(2.7, 4.9))
    bush(u - 2, v + 3, between(1.9, 3.2), 0.98, pick(green))
  })
  crowns.flush()
  flowering.flush()
  palms.flush()
  trunks.flush()
  for (const [x, y, r] of [
    [733, 526, 116],
    [854, 684, 107],
    [581, 1045, 85],
    [532, 1098, 56],
    [417, 1132, 58],
  ]) {
    if (night) radial(emission, x, y, r, '#efbb8543')
  }
  // Pools of light project out from the guest balconies onto the footpath.
  for (let i = 0; i < 13; i++) glow(668 - i * 5.4, 1010 + i * 32, 32, '#ecc194', -0.17, 0.79)
  for (let i = 0; i < 18; i++)
    glow(741 + 85 * Math.cos((i * pi) / 9), 529 + 85 * Math.sin((i * pi) / 9), 22)

  // Vary individual texels as well as the large colour patches. Anisotropic
  // mip filtering keeps the stonework quiet during a fly-by.
  const pixels = c.getImageData(0, 0, c.canvas.width, c.canvas.height)
  const data = pixels.data
  let grain = 32910
  for (let i = 0; i < data.length; i += 4) {
    grain = (Math.imul(1664525, grain) + 1013904223) | 0
    const delta = grain >> 27
    data[i] += delta
    data[i + 1] += delta
    data[i + 2] += delta
  }
  c.putImageData(pixels, 0, 0)
  if (night) {
    // Modulate the light by surface colour and contact shadows, retaining
    // grout, planting and paving details even near overlapping fixtures.
    emission.save()
    emission.globalCompositeOperation = 'multiply'
    emission.globalAlpha = 0.4
    emission.drawImage(c.canvas, 0, 0, W, H)
    emission.restore()
  }
  for (const ctx of night ? [c, emission] : [c]) {
    ctx.globalCompositeOperation = 'destination-in'
    for (const vertical of [true, false]) {
      const gradient = ctx.createLinearGradient(0, 0, vertical ? 0 : W, vertical ? H : 0)
      const f = 130 / (vertical ? H : W)
      gradient.addColorStop(0, '#0000')
      gradient.addColorStop(f, '#000')
      gradient.addColorStop(1 - f, '#000')
      gradient.addColorStop(1, '#0000')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, W, H)
    }
  }
  c.globalCompositeOperation = 'source-over'
  const ground = new THREE.Mesh(
    resortTerrain(),
    new THREE.MeshLambertMaterial({
      map: texture(c),
      aoMap: surfaceGrain(),
      aoMapIntensity: 0.74,
      emissive: night ? 0xfff3e1 : 0,
      emissiveMap: night ? texture(emission) : null,
      emissiveIntensity: 1.26,
      transparent: true,
      depthWrite: true,
      alphaTest: 0.002,
    }),
  )
  ground.receiveShadow = true
  ground.rotation.x = -pi / 2
  ground.position.set(0, 0, Z(H / 2))
  ground.renderOrder = -3
  group.add(ground)

  boxes.flush()
  columns.flush()
  lights.flush()
  halos.flush()
  const update = (elapsedSeconds: number) => {
    clock.value = elapsedSeconds
    for (const spray of sprays) spray.update(elapsedSeconds)
  }
  update(0)
  return { group, update }
}
