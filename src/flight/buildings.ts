import { surface as makeSurface, type Painter } from './paint'
import * as T from 'three'
import type { Point } from '../geo'
import {
  advance,
  between,
  cottageBlocks,
  cottageOrigin,
  curves,
  direction,
  poolRim,
  row,
  type Court,
  type CourtSide,
} from './cottages'
import { basin, ribbon, flagstones } from './masonry'
import { entranceLevel, entranceYaw } from './arrival'
import { fieldstone, joinery, mineralWash, plungeWater, roofDeck } from './finishes'
import { outline } from './contours'
import { cottagePassages } from './cottagePassages'
import { passages as passagePlans } from './passagePlan'
import {
  columnInset, columnStations, doorStation, spaCanopy, spaCanopyHeight,
  spaCounter, spaGarden, spaOrigin, spaPoolBeds, spaRoof, spaRoofHeight, spaRoofMarks, spaSeam,
} from './pavilion'
import {
  gardenLevel, lawnDrop, lawnRadius, roundGarden, terrace, terraceFront,
  terraceHeight, upperWalk,
} from './registration'

// The building footprints use the same aerial reference as the guest map.
// Construction dimensions and building heights are estimates from photographs.
const metre = 0.271711,
  tau = Math.PI * 2
const { sin, cos, PI } = Math

function paint(width: number, height: number, draw: (ctx: Painter) => void) {
  const canvas = makeSurface(width, height)
  draw(canvas.getContext('2d')!)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.anisotropy = 4
  return tex
}

function buildMaterials(night: boolean, random: () => number) {
  // Fine grain is baked once. Texture mipmaps keep it calm at flyover distance.
  function grain(c: Painter, amount: number) {
    const { width, height } = c.canvas
    const pixels = c.getImageData(0, 0, width, height)
    const data = pixels.data
    for (let i = 0; i < data.length; i += 4) {
      const delta = (random() - 0.5) * amount
      data[i] += delta
      data[i + 1] += delta
      data[i + 2] += delta
    }
    c.putImageData(pixels, 0, 0)
  }

  const stucco = paint(256, 256, (c) => {
    c.fillStyle = '#fbfaf8'
    c.fillRect(0, 0, 256, 256)
    // Soft mineral blooms in the plaster, tiled across each edge.
    for (let i = 0; i < 100; i++) {
      const x = random() * 256,
        y = random() * 256,
        r = 4 + random() * 26
      for (const a of [-256, 0, 256])
        for (const b of [-256, 0, 256]) {
          const u = x + a,
            v = y + b
          if (u + r < 0 || v + r < 0 || u - r > 256 || v - r > 256) continue
          const g = c.createRadialGradient(u, v, 0, u, v, r)
          g.addColorStop(0, '#786e600b')
          g.addColorStop(1, '#786e6000')
          c.fillStyle = g
          c.fillRect(u - r, v - r, 2 * r, 2 * r)
        }
    }
    mineralWash(c, 0.031)
    grain(c, 14)
  })

  const deck = paint(288, 288, roofDeck)
  const limestone = paint(384, 384, (c) => {
    c.fillStyle = '#a8a097'
    c.fillRect(0, 0, 384, 384)
    for (let y = 0; y < 384; y += 48)
      for (let x = -(y % 96 ? 0 : 32); x < 384; x += 64) {
        const l = 86 + random() * 8
        c.fillStyle = 'hsl(38 15% ' + l + '%)'
        c.fillRect(x + 0.55, y + 0.55, 63, 47)
        c.fillStyle = '#f9f5e9'
        c.fillRect(x + 1, y + 1, 62, 0.9)
        c.fillStyle = '#73584212'
        c.fillRect(x + 1, y + 44, 62, 3)
      }
    mineralWash(c, 0.04)
    grain(c, 20)
  })

  const masonry = paint(512, 256, (c) => {
    fieldstone(c, random)
    mineralWash(c, 0.056)
    grain(c, 32)
  })
  const casements = paint(512, 256, (c) => {
    joinery(c, random, night)
    grain(c, 9)
  })
  const mosaic = paint(128, 256, (c) => plungeWater(c, random))
  // Four variations in one atlas. Silhouettes and changes to the position
  // of curtains keep adjacent rooms visually distinct, even from a distance.
  const glass = paint(1024, 256, (c) => {
    for (let bay = 0; bay < 4; bay++) {
      c.save()
      c.translate(256 * bay, 0)
      c.beginPath()
      c.rect(0, 0, 256, 256)
      c.clip()
      const g = c.createLinearGradient(0, -12 + bay * 6, 16 - 6 * bay, 256)
      // A dark room reflects the sky and the ridge instead of the interior.
      const lit = night && bay !== 3
      const shades = lit
        ? ['#503b30', '#d7af80', '#edd6b1', '#99744f', '#43342e']
        : night
          ? ['#151d24', '#38414b', '#505253', '#343536', '#17212a']
          : ['#202c36', '#748d9c', '#8d9da2', '#4d666d', '#243538']
      shades.forEach((v, i) => g.addColorStop([0, 0.32, 0.46, 0.61, 1][i], v))
      c.fillStyle = g
      c.fillRect(0, 0, 256, 256)

      if (lit) {
        // Downlights, a shaded bedside lamp, and the headboard edge.
        c.fillStyle = '#3f241e55'
        c.fillRect(20, 0, 215, 32)
        for (const x of [60, 180]) {
          const glow = c.createRadialGradient(x, 44, 0, x, 50, 81)
          glow.addColorStop(0, '#fff7e6')
          glow.addColorStop(1, '#efd8b500')
          c.fillStyle = glow
          c.fillRect(x - 85, 0, 170, 135)
        }
        c.fillStyle = '#68392e88'
        c.fillRect(27, 159, 156, 38)
        c.fillStyle = '#754938'
        c.fillRect(25, 196, 202, 60)
        c.fillStyle = '#e8d3ac'
        c.fillRect(24, 187, 154, 15)
        c.fillStyle = '#4f2d1d'
        c.fillRect(191, 139, 5, 50)
        c.fillStyle = '#fff1d5'
        c.fillRect(173, 123, 39, 30)
      } else {
        // Reflections of a distant ochre ridge and the tree line.
        for (let j = 0; j < 3; j++) {
          c.fillStyle = ['#5663679e', '#364540b4', '#1b2929bc'][j]
          c.beginPath()
          c.moveTo(0, 256)
          for (let x = 0; x <= 260; x += 4) {
            const u = x + bay * 256
            c.lineTo(
              x,
              118 + 19 * j + 15 * sin(u * 0.019 + j) + 6 * cos(u * 0.085) + j * random() * 6,
            )
          }
          c.lineTo(256, 256)
          c.fill()
        }
        c.fillStyle = night ? '#1d242899' : '#b2bdc31c'
        c.fillRect(0, 178, 256, 77)
      }
      c.fillStyle = lit ? '#f5e1c595' : night ? '#99988e34' : '#d1d4cf57'
      for (const side of [0, 1]) {
        const w = 17 + (side ? 3 - bay : bay) * (lit ? 15 : 28)
        for (let x = 0; x < w; x += 4) {
          c.globalAlpha = 0.61 + 0.37 * sin(x * 0.58)
          c.fillRect(side ? 256 - x - 4 : x, 0, 3.6, 256)
        }
      }
      c.globalAlpha = 1
      const edge = c.createLinearGradient(0, 0, 256, 0)
      edge.addColorStop(0, '#0a1218af')
      edge.addColorStop(0.13, '#12161700')
      edge.addColorStop(0.87, '#12161700')
      edge.addColorStop(1, '#0c14197a')
      c.fillStyle = edge
      c.fillRect(0, 0, 256, 256)
      const sky = c.createLinearGradient(0, 0, 16, 140)
      sky.addColorStop(0, lit ? '#33282555' : '#0b1a31ac')
      sky.addColorStop(0.39, '#15223900')
      sky.addColorStop(1, lit ? '#bcc3c800' : '#c4d9ee26')
      c.fillStyle = sky
      c.fillRect(0, 0, 256, 256)
      for (const x of [0, 64, 126, 191, 251]) {
        c.fillStyle = '#1a282e'
        c.fillRect(x, 0, 5, 256)
        c.fillStyle = '#a9a298'
        c.fillRect(x + 4, 0, 1, 256)
      }
      for (const y of [0, 45, 250]) {
        c.fillStyle = '#253739'
        c.fillRect(0, y, 256, 6)
        c.fillStyle = '#b6aa9a'
        c.fillRect(0, y, 256, 1)
      }
      c.restore()
    }
    grain(c, 5)
  })

  // The burgundy lettering wraps the two street-visible faces of the gatehouse.
  const sign = paint(512, 80, (c) => {
    c.fillStyle = '#faf9f5'
    c.fillRect(0, 0, 512, 80)
    c.fillStyle = '#63272b'
    c.font = 'bold 68px Arial, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText('RAMEE ROYAL', 256, 42, 488)
  })
  const panel = paint(144, 72, (c) => {
    const gradient = c.createLinearGradient(0, 0, 48, 72)
    gradient.addColorStop(0, '#26313b')
    gradient.addColorStop(0.5, '#495d6b')
    gradient.addColorStop(1, '#303b48')
    c.fillStyle = gradient
    c.fillRect(0, 0, 144, 72)
    c.fillStyle = '#becbd346'
    for (let x = 0; x < 144; x += 12) c.fillRect(x, 0, 0.74, 72)
    for (let y = 0; y < 72; y += 12) c.fillRect(0, y, 144, 0.74)
    c.strokeStyle = '#172631'
    c.lineWidth = 5
    c.strokeRect(0, 0, 144, 72)
    c.strokeStyle = '#abb5b8'
    c.lineWidth = 1.5
    c.strokeRect(1.8, 1.8, 140.4, 68.4)
  })
  const lamp = paint(96, 96, (c) => {
    const g = c.createRadialGradient(48, 48, 0, 48, 48, 48)
    g.addColorStop(0, '#fff4dd')
    g.addColorStop(0.15, '#f8d9a9ad')
    g.addColorStop(0.44, '#dbac743b')
    g.addColorStop(1, '#bc875e00')
    c.fillStyle = g
    c.fillRect(0, 0, 96, 96)
  })
  const ao = paint(128, 128, (c) => {
    const rg = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    rg.addColorStop(0, '#0b1321bc')
    rg.addColorStop(0.56, '#151a2386')
    rg.addColorStop(1, '#1b1b2300')
    c.fillStyle = rg
    c.fillRect(0, 0, 128, 128)
  })
  const turf = paint(128, 128, (c) => {
    c.fillStyle = '#e0e2cc'
    c.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 4800; i++) {
      c.fillStyle = i % 3 ? '#607b414a' : '#ffffd899'
      c.fillRect(random() * 128, random() * 128, 1, 1 + random() * 3)
    }
    mineralWash(c, 0.118)
    grain(c, 58)
  })
  return {
    turf: new T.MeshLambertMaterial({ vertexColors: true, map: turf }),
    joinery: new T.MeshLambertMaterial({
      map: casements,
      vertexColors: true,
      emissiveMap: casements,
      emissive: night ? 0xc0b198 : 0x262626,
    }),
    water: new T.MeshPhongMaterial({
      vertexColors: true,
      map: mosaic,
      emissiveMap: mosaic,
      emissive: night ? 0x47769c : 0x102534,
      specular: 0x92b8d2,
      shininess: 55,
    }),
    plaster: new T.MeshLambertMaterial({ vertexColors: true, map: stucco }),
    roof: new T.MeshLambertMaterial({ vertexColors: true, map: deck }),
    paving: new T.MeshPhongMaterial({
      vertexColors: true,
      map: limestone,
      specular: 0x171612,
      shininess: 14,
    }),
    sign: new T.MeshLambertMaterial({ map: sign }),
    stone: new T.MeshLambertMaterial({ vertexColors: true, map: masonry }),
    metal: new T.MeshPhongMaterial({ vertexColors: true, shininess: 32, specular: 0x2f302e }),
    solar: new T.MeshPhongMaterial({
      vertexColors: true,
      map: panel,
      shininess: 18,
      specular: 0x394044,
    }),
    pane: night
      ? new T.MeshBasicMaterial({ vertexColors: true, map: glass })
      : new T.MeshPhongMaterial({
          vertexColors: true,
          map: glass,
          specular: 0x616b6e,
          shininess: 48,
          emissive: 0x697074,
          emissiveMap: glass,
        }),
    light: new T.MeshBasicMaterial({ vertexColors: true }),
    glow: new T.MeshBasicMaterial({
      map: lamp,
      transparent: true,
      opacity: night ? 0.32 : 0.05,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
    shade: new T.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false }),
  }
}

type Surface = keyof ReturnType<typeof buildMaterials>
type Batch = { pos: number[]; norm: number[]; color: number[]; uv: number[]; index: number[] }

// Write static parts into one indexed buffer per finish. No per-frame building work.
export function makeBuildings(night: boolean): T.Group {
  let seed = 2084
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const mats = buildMaterials(night, random)
  const group = new T.Group()
  group.name = 'Resort architecture'
  const batches = new Map<Surface, Batch>()
  // Keep larger plaster and metal buffers in independently culled sections.
  const middle = new Map<Surface, Batch>()
  const south = new Map<Surface, Batch>()
  const boxShape = new T.BoxGeometry()
  const planeShape = new T.PlaneGeometry()
  const groundShape = new T.PlaneGeometry().rotateX(-PI / 2)
  const topiary = new T.SphereGeometry(1, 9, 4, 0, tau, 0, PI / 2)
  const hedge = topiary.attributes.position
  for (let i = 0; i < hedge.count; i++) {
    const x = hedge.getX(i),
      y = hedge.getY(i),
      z = hedge.getZ(i)
    const spread = 1 + 0.1 * sin(11 * x + 24 * y) * cos(16 * z)
    hedge.setXYZ(i, spread * x, spread * y, spread * z)
  }
  topiary.computeVertexNormals()
  const cupola = new T.SphereGeometry(1, 20, 8, 0, tau, 0, PI / 2)
  const tubes = new Map<string, T.CylinderGeometry>()
  function tube(n: number, start = 0, arc = tau) {
    const key = n + '_' + start + '_' + arc
    if (!tubes.has(key)) tubes.set(key, new T.CylinderGeometry(1, 1, 1, n, 1, false, start, arc))
    return tubes.get(key)!
  }
  const colors = new Map<string, T.Color>()
  let ox = 0,
    oz = 0,
    angle = 0
  // Nested frames let each facade face its actual compass direction.
  function frame(x: number, z: number, yaw: number, fn: () => void) {
    const tx = ox,
      tz = oz,
      ta = angle
    ox += x * cos(ta) + z * sin(ta)
    oz += z * cos(ta) - x * sin(ta)
    angle += yaw
    fn()
    ox = tx
    oz = tz
    angle = ta
  }
  function site(px: number, py: number, yaw: number, fn: () => void) {
    frame((px - 640) * metre, (py - 830) * metre, yaw, fn)
  }
  function piece(
    geo: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    hex: string,
    mat: Surface = 'plaster',
    u = 1,
    v = 1,
    uOffset = 0,
  ) {
    const region =
      mat === 'metal' && oz > 30
        ? south
        : mat !== 'plaster' || oz < 0
          ? batches
          : oz < 65
            ? middle
            : south
    let b = region.get(mat)
    if (!b) {
      b = { pos: [], norm: [], color: [], uv: [], index: [] }
      region.set(mat, b)
    }
    if (!colors.has(hex)) colors.set(hex, new T.Color(hex))
    const tint = colors.get(hex)!
    const { position, normal, uv } = geo.attributes
    const base = b.pos.length / 3
    const c = cos(angle),
      s = sin(angle)
    // Bake small differences between limewash batches and stone courses.
    const weathering =
      mat === 'plaster' || mat === 'paving' || mat === 'solar'
        ? 0.976 + 0.024 * sin((ox + x) * 3.1 + y * 1.7 + (oz + z) * 2.3)
        : 1
    for (let i = 0; i < position.count; i++) {
      const ax = x + w * position.getX(i),
        az = z + d * position.getZ(i)
      const nx = normal.getX(i) / w,
        nz = normal.getZ(i) / d,
        ny = normal.getY(i) / h
      const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
      b.pos.push(ox + ax * c + az * s, y + h * position.getY(i), oz + az * c - ax * s)
      b.norm.push((nx * c + nz * s) * inv, ny * inv, (nz * c - nx * s) * inv)
      const lid = (mat === 'plaster' || mat === 'paving') && ny > 0
      // Roof courses use world-scale dimensions, including on circular caps.
      const span = geo instanceof T.CylinderGeometry ? 2 : 1
      if (mat === 'roof') b.uv.push(ax / 9.6, -az / 9.6)
      else
        b.uv.push(
          uOffset + uv.getX(i) * (lid ? Math.max((span * w) / 4, 1) : u),
          uv.getY(i) * (lid ? Math.max((span * d) / 4, 1) : v),
        )
      let ao = weathering * (geo.attributes.occlusion?.getX(i) ?? 1)
      if (mat === 'plaster' || mat === 'stone') {
        if (ny < 0) ao *= 0.57
        else if (ny === 0 && position.getY(i) < 0) ao *= 0.7
      }
      if (geo === cupola) ao *= 0.68 + 0.32 * position.getY(i)
      if (geo === topiary) ao *= 0.39 + 0.57 * position.getY(i)
      // RGBA8 is a native vertex format on both WebGL and WebGPU.
      b.color.push(
        Math.round(tint.r * ao * 255),
        Math.round(tint.g * ao * 255),
        Math.round(tint.b * ao * 255),
        255,
      )
    }
    const idx = geo.index!
    for (let i = 0; i < idx.count; i++) b.index.push(base + idx.getX(i))
  }
  const lime = '#f8f6f1',
    cream = '#e8e1d5',
    roof = '#d2c9bc',
    blue = '#476370',
    wood = '#885c40',
    bronze = '#514033',
    ink = '#303f43'
  const rail = '#3b474c',
    cobalt = '#164ca7',
    indigo = '#172e5a',
    fixture = night ? '#f6e3c5' : '#b9ab93',
    cove = '#af997b'
  const surface = (g: T.BufferGeometry, y: number, tint = lime, finish: Surface = 'plaster') =>
    piece(g, 0, y, 0, 1, 1, 1, tint, finish)
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    a = lime,
    m: Surface = 'plaster',
  ) =>
    piece(
      boxShape,
      x,
      y,
      z,
      w,
      h,
      d,
      a,
      m,
      m === 'stone' ? Math.max(w, d) / 6 : Math.max(1, w / 5),
      m === 'stone' ? h / 3 : Math.max(1, h / 5),
    )
  const cyl = (
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    a = lime,
    n = 24,
    m: Surface = 'plaster',
  ) => piece(tube(n), x, y, z, r, h, r, a, m, m === 'stone' ? r : 2, h / 4)
  function wall(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    tint: string,
    m: Surface,
    repeat = 1,
  ) {
    piece(planeShape, x, y, z, w, h, 1, tint, m, repeat)
  }
  function glass(x: number, y: number, z: number, w: number, h: number, guestRoom = false) {
    // Keep common areas illuminated while some rooms reflect the night sky.
    const variation = Math.floor(random() * (night && !guestRoom ? 3 : 4))
    const exposure = random()
    const tint = night
      ? guestRoom && exposure < 0.35
        ? '#ae9e8f'
        : exposure < 0.72
          ? '#dbcbb7'
          : '#f6ecdf'
      : exposure < 0.28
        ? '#e8e2d6'
        : exposure < 0.62
          ? '#bfccd5'
          : '#92a9bb'
    piece(planeShape, x, y, z, w, h, 1, tint, 'pane', 0.246, 1, 0.002 + variation * 0.25)
  }
  function shadow(x: number, z: number, w: number, d: number, y = 0.18) {
    piece(groundShape, x, y, z, w, 1, d, '#ffffff', 'shade')
  }
  // Reuse one radial texture for soft contact along edges. A perpendicular
  // slice anchors the shaded side to the foot of the wall in every view.
  function contact(x: number, y: number, z: number, width: number, reach: number) {
    piece(groundShape, x, y, z + reach / 2, width, 1, reach, '#fff', 'shade', 0, 0.18, 0.5)
  }
  function parapetShadow(x: number, y: number, z: number, w: number, d: number) {
    for (const side of [-1, 1]) {
      frame(x, z + (side * d) / 2, side < 0 ? 0 : PI, () => contact(0, y, 0, w, 0.77))
      frame(x + (side * w) / 2, z, (-side * PI) / 2, () => contact(0, y, 0, d, 0.77))
    }
  }
  function curvedShadow(
    curve: ReturnType<typeof outline>,
    y: number,
    inset: number,
    outside = false,
  ) {
    const band = outside
      ? curve.strip(0, 0, 1.35 - inset, -inset)
      : curve.strip(0, 0, -inset, -inset - 0.74)
    const uv = band.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, i % 2 === Number(outside) ? 0.19 : 0)
    piece(band, 0, y, 0, 1, 1, 1, '#fff', 'shade')
  }
  function footing(r: number, y: number, reach: number, half = PI) {
    const n = Math.ceil((64 * half) / PI)
    const ring = new T.RingGeometry(r, r + reach, n, 1, -PI / 2 - half, 2 * half).rotateX(-PI / 2)
    const uv = ring.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, i <= n ? 0.24 : 0)
    piece(ring, 0, y, 0, 1, 1, 1, '#fff', 'shade')
  }
  function planter(x: number, y: number, z: number, r: number) {
    shadow(x, z, 3.73 * r, 3.73 * r, y + 0.015)
    cyl(x, y + 0.45 * r, z, r * 0.68, 0.9 * r, '#9f7056', 8)
    cyl(x, y + 0.93 * r, z, r * 0.77, 0.14 * r, '#cfb89d', 8)
    piece(topiary, x, y + 0.97 * r, z, r, r * 0.98, r, '#698a50', 'turf')
  }
  function roofUnit(x: number, y: number, z: number) {
    shadow(x, z, 3.9, 3.33, y + 0.024)
    for (const s of [-1, 1]) {
      box(x + s * 0.64, y + 0.055, z, 0.18, 0.11, 1.42, '#7a7772', 'metal')
      box(x + s * 0.91, y + 0.107, z - 0.21, 0.26, 0.072, 0.1, '#787372', 'metal')
      box(x + s * 0.99, y + 0.107, z - 0.57, 0.1, 0.072, 0.74, '#a79b89', 'metal')
      box(x + s * 0.99, y + 0.055, z - 0.91, 0.13, 0.11, 0.1, '#776c61', 'metal')
    }
    box(x, y + 0.405, z, 1.65, 0.63, 1.15, '#b8b8b1')
    box(x, y + 0.745, z, 1.7, 0.07, 1.18, '#f2f3eb')
    cyl(x, y + 0.79, z, 0.45, 0.03, '#3e484c', 14)
    for (let j = -3; j <= 3; j++) {
      box(x, y + 0.82, z + j * 0.092, Math.sqrt(0.91 - j * j * 0.036), 0.024, 0.032, '#a8a699')
      box(x, y + 0.36 + j * 0.073, z + 0.587, 1.37, 0.032, 0.03, '#576064')
    }
  }
  function balconyFurniture(floor: number, side: number) {
    const y = floor + 0.23
    // Woven seats and light contrasting cushions behind the iron railing.
    for (const j of [-1, 1]) {
      frame(j * 0.79, 6.05, -j * 0.64, () => {
        box(0, y + 0.18, 0, 0.54, 0.36, 0.48, bronze)
        box(0, y + 0.405, 0, 0.58, 0.09, 0.51, '#efcda4')
        box(0, y + 0.62, -0.24, 0.57, 0.58, 0.075, wood)
      })
    }
    cyl(0, y + 0.21, 6.23, 0.065, 0.43, bronze, 6)
    cyl(0, y + 0.44, 6.23, 0.31, 0.07, cream, 8)
    planter(side * 1.47, y, 6.43, 0.31)
    shadow(0, 6.21, 3.5, 1.76, y + 0.02)
  }
  function lamp(x: number, y: number, z: number, size = 1) {
    if (night) wall(x, y, z + 0.041, size, size, '#ffffff', 'glow')
    box(x, y, z, 0.16, 0.24, 0.08, fixture, 'light')
  }
  function post(x: number, z: number, top: number, r = 0.29, base = 0) {
    cyl(x, (top + base) / 2, z, r, top - base, lime, 10)
    cyl(x, top - 0.18, z, r * 1.35, 0.29, cream, 10)
    cyl(x, top - 0.395, z, r * 1.16, 0.069, '#a58152', 10, 'metal')
    cyl(x, base + 0.49, z, r * 1.15, 0.1, cream, 10)
    cyl(x, base + 0.2, z, r * 1.35, 0.36, cream, 10)
  }
  function dome(x: number, y: number, z: number, r: number) {
    cyl(x, y - 0.11, z, r * 1.16, 0.28, blue, 24)
    cyl(x, y + 0.095, z, r * 1.06, 0.19, cream, 24)
    cyl(x, y + 0.195, z, r * 1.04, 0.059, '#af9168', 24, 'metal')
    piece(cupola, x, y + 0.19, z, r, r * 0.84, r, '#2454a0', 'metal')
    cyl(x, y + r * 0.88 + 0.14, z, 0.095, 0.69, '#ba9c72', 8, 'metal')
    cyl(x, y + r * 0.88 + 0.5, z, 0.19, 0.14, '#d7bc90', 8, 'metal')
  }
  function rim(x: number, y: number, z: number, w: number, d: number, h = 0.62) {
    for (const side of [-1, 1]) {
      box(x, y + h / 2, z + (side * d) / 2, w + 0.18, h, 0.18)
      box(x + (side * w) / 2, y + h / 2, z, 0.19, h, d)
    }
  }
  function panels(x: number, y: number, z: number, w: number, d: number, n: number) {
    const gap = d / n
    for (let i = 0; i < n; i++) {
      const lz = z - d / 2 + gap * (i + 0.5)
      box(x, y + 0.17, lz, w, 0.34, gap * 0.75, '#535d60')
      piece(
        groundShape,
        x,
        y + 0.35,
        lz,
        w,
        1,
        gap * 0.75,
        '#ffffff',
        'solar',
        Math.max(1, Math.round(w / 2)),
        Math.max(1, Math.round((gap * 0.75) / 1.1)),
      )
    }
  }
  function arcBand(
    r: number,
    y: number,
    h: number,
    start: number,
    end: number,
    tint = lime,
    n = 24,
  ) {
    piece(tube(n, start, end - start), 0, y, 0, r, h, r, tint, tint === roof ? 'roof' : 'plaster')
    // Seal the two radial faces of partial cylinder sectors.
    for (const [a, sign] of [
      [start, -1],
      [end, 1],
    ]) {
      frame(0, 0, a + (sign * PI) / 2, () => wall((-sign * r) / 2, y, 0, r, h, tint, 'plaster'))
    }
  }
  function railLine(width: number, y: number, z: number, steps: number) {
    box(0, y + 0.05, z, width, 0.1, 0.11, rail)
    box(0, y + 1, z, width, 0.085, 0.11, rail)
    box(0, y + 0.8, z, width, 0.042, 0.063, rail)
    box(0, y + 1.063, z, width, 0.041, 0.115, '#a08866', 'metal')
    for (let i = 0; i <= steps; i++)
      box(width * (i / steps - 0.5), y + 0.51, z, 0.047, 0.98, 0.052, rail)
  }
  function canopy(w: number, z: number, h: number, d: number, base: number) {
    box(0, h, z, w, 0.38, d, cream)
    for (const side of [-1, 1]) {
      post(w * 0.39 * side, z + d * 0.38, h, 0.36, base)
      box(w * 0.5 * side, h + 0.33, z, 0.24, 0.36, d, lime)
    }
    for (let i = 0; i <= 10; i++) box(w * (i / 10 - 0.5), h + 0.28, z, 0.26, 0.29, d - 0.36, wood)
    for (let i = 0; i <= 8; i++) box(0, h + 0.34, z + d * (i / 8 - 0.5), w, 0.26, 0.24, wood)
    box(0, h + 0.15, z + d / 2 + 0.08, w + 0.26, 0.87, 0.21, lime)
    if (night) {
      wall(0, h - 0.13, z + d / 2 + 0.21, w, 0.088, cove, 'light')
      for (const side of [-1, 1]) {
        wall(w * 0.39 * side, h * 0.65, z + d * 0.38 + 0.4, 1.61, h * 0.8, '#fff', 'glow')
        piece(groundShape, w * 0.39 * side, base + 0.08, z + d * 0.38, 6, 1, 5, '#fff', 'glow')
      }
    }
    for (const s of [-1, 1]) {
      planter(s * (w * 0.5 - 0.65), base, z + d * 0.24, 0.56)
      shadow(s * w * 0.39, z + d * 0.38, 2.4, 2.4, base + 0.025)
    }
    for (let i = 0; i < 6; i++)
      box(
        0,
        (base * (1 - i / 6)) / 2,
        z + d / 2 + i * 0.36,
        w - 1.2,
        base * (1 - i / 6),
        0.37,
        i % 2 ? cream : roof,
      )
  }

  // Triple-height circular reception with two stepped wings and the coffered porte cochère.
  const fanlight = new T.CircleGeometry(1, 16, 0, PI)
  const archTrim = new T.RingGeometry(0.94, 1.04, 16, 1, 0, PI)
  const skyTrim = '#9fbecb'
  // Fanlights and powder-blue glazing bars from the reception and pool entrances.
  // Batch thin strips into the existing metal surface instead of modelling solid bars.
  const spokes = [-2, -1, 0, 1, 2].map((i) =>
    new T.PlaneGeometry(0.044, 0.78).translate(0, 0.61, 0).rotateZ((i * PI) / 6),
  )
  function archedGlass(base: number, z: number, width: number, height: number, entry = false) {
    const r = width / 2,
      spring = base + height - r,
      mid = (base + spring) / 2
    glass(0, mid, z, width, spring - base)
    piece(fanlight, 0, spring, z, r, r, 1, night ? cream : skyTrim, 'pane', 0.246, 1, 0.002)
    piece(archTrim, 0, spring, z + 0.025, r, r, 1, skyTrim, 'metal')
    piece(archTrim, 0, spring, z + 0.025, r * 0.54, r * 0.54, 1, skyTrim, 'metal')
    piece(archTrim, 0, spring, z + 0.025, r * 0.22, r * 0.22, 1, skyTrim, 'metal')
    for (const rib of spokes) piece(rib, 0, spring, z + 0.03, r, r, 1, skyTrim, 'metal')
    wall(0, spring, z + 0.04, width, 0.075, skyTrim, 'metal')
    for (let i = -2; i <= 2; i++)
      wall((i * r) / 2, mid, z + 0.03, 0.086, spring - base, skyTrim, 'metal')
    const rows = Math.max(2, Math.round((spring - base) / 0.72))
    for (let i = 1; i < rows; i++)
      wall(0, base + (i * (spring - base)) / rows, z + 0.035, width, 0.063, skyTrim, 'metal')
    if (entry)
      for (const side of [-1, 1])
        box(side * 0.11, base + 1.13, z + 0.09, 0.044, 0.76, 0.09, rail, 'metal')
  }
  site(745, 529, 0, () => {
    shadow(0, 0, 54, 54)
    footing(14.91, 0.045, 2.3)
    cyl(0, 4.4, 0, 14.45, 9.4, lime, 64)
    cyl(0, 0.55, 0, 15, 1.12, cream, 64)
    cyl(0, 9.16, 0, 14.8, 0.31, cream, 64)
    cyl(0, 5.44, 0, 14.72, 0.25, lime, 64)
    cyl(0, 9.8, 0, 13.6, 1.12, roof, 64)
    cyl(0, 10.5, 0, 13.91, 0.43, lime, 64)
    cyl(0, 10.75, 0, 12.75, 0.13, '#c5b7a5', 64, 'paving')
    // The enclosed western half has a continuous glazed front under a white overhang.
    const start = 0.24 - PI
    frame(0, 0, start + PI / 2, () => footing(10.42, 10.84, 1.66, PI / 2))
    arcBand(10.46, 12.28, 3.04, start, 0.24, '#a05841', 36)
    arcBand(10.97, 13.96, 0.39, start, 0.24, lime, 36)
    arcBand(10.51, 14.16, 0.09, start, 0.24, roof, 36)
    for (let i = 0; i < 18; i++)
      frame(0, 0, start + ((i + 0.5) * PI) / 18, () => {
        piece(
          planeShape,
          0,
          12.27,
          10.5,
          1.72,
          2.81,
          1,
          night ? cream : '#987364',
          'pane',
          0.246,
          1,
          0.002 + (i % 4) * 0.25,
        )
        box(-0.9, 12.27, 10.48, 0.15, 2.99, 0.21, '#b66846')
        if (night) wall(0, 13.65, 10.55, 1.84, 0.065, cove, 'light')
      })
    // The straight chord faces the open half of the roof. Recess the sliding
    // glazing between the terracotta end piers, just under the overhang.
    frame(0, 0, 0.24 + PI / 2, () => {
      contact(0, 10.83, 0, 20.9, 1.08)
      for (let j = -3; j <= 3; j++) {
        const x = j * 2.51
        piece(
          planeShape, x, 12.22, 0.03, 2.32, 2.73, 1,
          night ? cream : '#a49588', 'pane', 0.246, 1, 0.002 + ((j + 3) % 4) * 0.25,
        )
        box(x, 12.22, 0.068, 0.063, 2.73, 0.08, bronze, 'metal')
        box(x, 13.59, 0.07, 2.51, 0.12, 0.18, '#b66846')
        for (const side of [-1, 1])
          box(x + side * 1.18, 12.22, 0.06, 0.08, 2.81, 0.13, bronze, 'metal')
      }
    })
    // Centre both shades on their tables. The supports straddle the seats.
    for (let j = 0; j < 5; j++)
      frame(0, 0, 0.52 + j * 0.54, () => {
        if (j === 1 || j === 2) {
          for (const s of [-1, 1])
            for (const z of [5.21, 8.55]) box(s * 1.17, 12.01, z, 0.095, 2.4, 0.095, bronze)
          box(0, 13.21, 6.88, 2.56, 0.14, 3.66, '#749ab2')
        }
        shadow(0, 6.28, 4, 3.71, 10.84)
        cyl(0, 11.23, 6.28, 0.085, 0.78, bronze, 8)
        cyl(0, 11.68, 6.28, 0.89, 0.13, '#906f52', 12)
        for (const sign of [-1, 1]) {
          box(sign * 1.17, 11.1, 6.28, 0.55, 0.48, 0.56, wood)
          box(sign * 1.17, 11.37, 6.28, 0.57, 0.12, 0.59, cream)
          box(sign * 1.44, 11.54, 6.28, 0.08, 0.68, 0.6, bronze)
        }
        planter(1.72, 10.83, 10.54, 0.64)
        if (night) {
          cyl(0, 11.88, 6.28, 0.099, 0.29, fixture, 8, 'light')
          piece(groundShape, 0, 11.91, 6.28, 2, 1, 2, '#fff', 'glow')
        }
      })
    // Window rhythm wraps around the full-height lobby.
    for (let i = 0; i < 24; i++) {
      frame(0, 0, (tau * i) / 24, () => {
        if (i === 14) {
          archedGlass(1.12, 14.66, 3.24, 4.27, true)
          piece(planeShape, 0, 7.5, 14.48, 2.9, 2.62, 1, cream, 'pane', 0.246, 1, 0.002)
        } else if (i === 13 || i === 15) glass(0, 5.12, 14.76, 2.83, 7.78)
        else {
          if (i !== 6 && i !== 7) glass(0, 3.13, 14.48, 2.92, 3.94)
          glass(0, 7.28, 14.48, 2.9, 3.23)
        }
        if (i === 7) box(-1.75, 7.45, 14.39, 0.31, 4.12, 0.45)
        else box(-1.75, 5.04, 14.39, 0.31, 8.94, 0.45)
        if (night) {
          wall(0, 9.18, 14.84, 3.93, 0.12, cove, 'light')
          wall(-1.68, 7.2, 14.77, 0.91, 4.23, '#fff', 'glow')
        }
        if (i !== 7) lamp(-1.75, 4.25, 14.65, 1.65)
      })
    }
    for (const [theta, half, r, n] of [
      [-1.02, 0.79, 20.9, 11],
      [2.54, 0.56, 18.3, 7],
    ])
      frame(0, 0, theta, () => {
        footing(14.32, 5.91, 1.86, half)
        arcBand(r + 0.5, 2.63, 5.72, -half, half, cream)
        arcBand(r + 0.95, 5.54, 0.36, -half - 0.018, half + 0.018, lime)
        arcBand(r + 0.67, 5.79, 0.18, -half, half, lime)
        arcBand(r + 0.69, 0.44, 0.76, -half - 0.015, half + 0.015, cream)
        // Close each terrace rail at the drum, including the two short returns
        // beside the entrance. Keep the side canopy and its steps outside the arc.
        const inner = 14.48
        for (const s of [-1, 1])
          frame(0, 0, s * half, () => {
            frame(0, (inner + r + 0.64) / 2, PI / 2, () => railLine(r + 0.64 - inner, 5.89, 0, 11))
            // Finish the radial returns where the crescent abuts the lobby.
            frame(0, (inner + r + 0.5) / 2, (s * PI) / 2, () => {
              archedGlass(1, 0.042, 1.89, 4.04)
              box(0, 0.97, 0.11, 2.09, 0.13, 0.37, lime)
              box(0, 5.24, 0.042, r + 0.5 - inner, 0.12, 0.16, cream)
            })
          })
        for (let i = 0; i < n; i++) {
          frame(0, 0, -half + ((i + 0.5) * half * 2) / n, () => {
            archedGlass(1, r + 0.56, 2.42, 4.13)
            box(-1.37, 3.03, r + 0.61, 0.34, 4.81, 0.3)
            box(0, 0.96, r + 0.59, 2.64, 0.14, 0.38, lime)
            if (i % 2 === 0) planter(0, 5.91, r - 1.14, 0.63)
            railLine(2 * (r + 0.64) * Math.tan(half / n), 5.89, r + 0.64, 6)
            if (night) {
              wall(0, 5.4, r + 1, 3.1, 0.1, cove, 'light')
              wall(-1.42, 3.86, r + 0.97, 1.12, 3.28, '#fff', 'glow')
            }
            if (i % 2 === 1) {
              shadow(0, r - 2.53, 4.2, 3.24, 5.92)
              cyl(0, 6.31, r - 2.53, 0.64, 0.14, bronze, 10)
              cyl(0, 6.11, r - 2.53, 0.09, 0.48, rail, 8)
              for (const sign of [-1, 1]) {
                box(sign, 6.08, r - 2.53, 0.42, 0.46, 0.52, wood)
                box(sign * 1.19, 6.55, r - 2.53, 0.08, 0.69, 0.52, bronze)
              }
            }
          })
        }
      })
    // Terracotta pergola ribs follow the curved edge above the entrances.
    for (let i = 0; i < 64; i++) {
      frame(0, 0, (tau * i) / 64, () => {
        box(0, 11.05, 13.74, 1.38, 0.81, 0.22, lime)
        box(0, 9.34, 14.56, 0.24, 0.29, 2.1, '#b46140')
        box(0, 9.44, 15.61, 1.55, 0.32, 0.24, lime)
      })
    }
    frame(0, 0, (14 * tau) / 24, () => {
      // Dark risers and white treads climb between the two reflecting pools.
      const landing = 1.12
      box(0, landing / 2, 17.71, 9.7, landing, 8.8, cream, 'paving')
      for (let i = 0; i < 7; i++) {
        const h = landing * (1 - i / 7)
        const z = 22.26 + i * 0.32
        box(0, h / 2 - 0.04, z, 6.74, h, 0.33, '#373638')
        box(0, h - 0.031, z, 6.78, 0.063, 0.36, lime)
      }
      // Checkerboard of translucent and terracotta coffers under the eaves.
      const clay = '#b95f3f'
      box(0, 5.92, 18.71, 10.7, 0.28, 9.76, clay)
      for (let i = -4; i <= 4; i++) {
        box(i * 1.12, 5.91, 18.71, 0.21, 0.59, 9.84, clay)
        box(0, 5.91, 18.71 + i * 1.19, 10.44, 0.57, 0.19, clay)
        if (i === 4) continue
        for (let j = -4; j < 4; j++)
          if ((i + j) % 2 === 0)
            box((i + 0.5) * 1.12, 5.92, 18.71 + (j + 0.5) * 1.19, 0.92, 0.34, 1.01, lime)
      }
      box(0, 6.04, 23.58, 10.98, 0.94, 0.3, lime)
      box(0, 6.51, 23.53, 11.16, 0.14, 0.56, cream)
      box(0, 5.59, 23.53, 11.05, 0.14, 0.55, cream)
      contact(0, landing + 0.015, 14.61, 9.68, 1.42)
      for (const s of [-1, 1]) {
        post(s * 3.94, 21.42, 5.82, 0.36, landing)
        box(s * 4.86, 5.86, 18.71, 1, 0.68, 9.76, lime)
        lamp(s * 3.94, 5.27, 21.8, 1.8)
        const x = s * 6.42
        box(x, 0.55, 18.04, 3.25, 1.13, 8.12, '#313338')
        box(x, 1.12, 18.04, 3, 0.052, 7.78, '#487379', 'metal')
        for (const sign of [-1, 1]) {
          box(x + sign * 1.56, 1.17, 18.04, 0.16, 0.23, 8.12, cream)
          box(x, 1.17, 18.04 + sign * 3.98, 3.12, 0.23, 0.15, cream)
        }
        for (let j = -1; j <= 1; j++) {
          cyl(x, 1.29, 18.04 + j * 2.1, 0.14, 0.32, ink, 10)
          cyl(x, 1.47, 18.04 + j * 2.1, 0.16, 0.06, fixture, 10, 'metal')
        }
        frame(x, 22.04, 0, () => railLine(3.21, 1.29, 0, 10))
        frame(s * 8.03, 18.03, (s * PI) / 2, () => railLine(8.02, 1.29, 0, 26))
      }
    })
    frame(0, 0, 1.72, () => {
      box(0, 0.56, 17.49, 5.18, 1.12, 6.21, cream, 'paving')
      archedGlass(1.12, 14.81, 2.46, 3.38, true)
      canopy(5, 17.35, 4.9, 6.1, 1.12)
    })
  })

  // Banquet hall. A straight high roof meets a curved colonnade on the lawn side.
  const annexLevel = 6.15
  site(839, 678, 0.46, () => {
    shadow(0, 0, 60, 54)
    footing(21.02, 0.045, 2.5)
    cyl(0, 2.68, 0, 21.13, 5.87, lime, 48)
    cyl(0, 5.69, 0, 21.56, 0.38, cream, 48)
    cyl(0, 5.9, 0, 20.99, 0.12, roof, 48, 'paving')
    const portal = 22,
      landing = 0.8
    function steps(z: number, width: number) {
      const tread = 0.31
      for (let i = 0; i < 5; i++) {
        const h = landing * (1 - i / 5)
        box(0, h / 2 - 0.04, z + i * tread, width, h, 0.32, '#363638')
        box(0, h - 0.025, z + i * tread, width + 0.05, 0.05, 0.35, cream)
      }
    }
    for (let i = 0; i < 30; i++)
      frame(0, 0, (tau * i) / 30, () => {
        // The high rectangle and lower back-of-house strip interrupt the
        // drum. Avoid modelling windows through their shared walls.
        if (i >= 4 && i <= 11) return
        const offset = Math.abs(i - portal)
        // Two square stair towers frame the lower, curved garden entrance.
        if (offset === 3) {
          box(0, 4.92, 19.77, 4.96, 10.01, 5.04)
          box(0, 9.92, 19.77, 5.31, 0.22, 5.36, cream)
          box(0, 10.49, 18.88, 3.12, 0.94, 2.27)
          rim(0, 10.02, 19.77, 4.85, 4.94, 0.2)
          box(0, 10.98, 18.88, 3.32, 0.14, 2.47, cream)
          archedGlass(landing, 22.34, 2.31, 4.1, true)
          archedGlass(6.37, 22.34, 2.12, 2.97)
          box(0, 6.3, 22.36, 2.48, 0.14, 0.26, cream)
          const inward = Math.sign(portal - i)
          frame(2.48 * inward, 19.77, (inward * PI) / 2, () => {
            archedGlass(6.37, 0.045, 1.53, 2.97)
            box(0, 6.3, 0.066, 1.78, 0.14, 0.26, cream)
          })
          box(0, landing / 2, 22.82, 4.83, landing, 1.22, cream, 'paving')
          steps(23.58, 2.83)
          for (const side of [-1, 1]) lamp(side * 1.73, 2.83, 22.34, 1.38)
          return
        }
        if (i === portal) archedGlass(landing, 21.18, 3.3, 4.28, true)
        else if (offset === 2)
          for (const s of [-1, 1]) frame(s, 0, 0, () => archedGlass(0.55, 21.17, 1.5, 4.13))
        else glass(0, 2.72, 21.16, 3.66, 4.44)
        box(-2.04, 2.92, 21.12, 0.41, 5.76, 0.62)
        if (offset < 3) box(0, 5.99, 21.22, 4.52, 0.34, 0.24, cream)
        lamp(-2.05, 4.4, 21.48, 1.46)
        if (night) wall(0, 5.78, 21.59, 4.57, 0.09, cove, 'light')
      })
    // The raised hall roof sits behind the two garden towers. Its two
    // levels share a parapet and leave the lawn-facing terrace open.
    const hallX = 5.95,
      hallZ = -0.72,
      eaves = 9.86
    box(hallX, eaves / 2 - 0.05, hallZ, 27.2, eaves + 0.1, 29.15, lime)
    box(hallX, eaves + 0.1, hallZ, 27.66, 0.27, 29.62, cream)
    box(hallX, eaves + 0.3, hallZ, 26.9, 0.29, 28.94, lime, 'roof')
    box(hallX, eaves + 0.56, hallZ - 10.81, 26.9, 0.29, 7.26, lime, 'roof')
    box(hallX, eaves + 0.47, hallZ - 7.1, 26.9, 0.13, 0.25, '#a8a59c')
    parapetShadow(hallX, eaves + 0.47, hallZ + 3.645, 26.89, 21.63)
    parapetShadow(hallX, eaves + 0.73, hallZ - 10.81, 26.89, 7.25)
    rim(hallX, eaves + 0.19, hallZ, 27.4, 29.36)
    // Three short raised bays, then an open roof recess and the longer
    // end bay on the low strip along the rear drive.
    for (const [x, z, w, d] of [
      [21.68, -11.49, 2.72, 2.01],
      [22.02, -7.54, 3.26, 2.99],
      [22.13, -3.42, 3.47, 2.82],
      [22.48, 9.23, 4.05, 6.43],
    ]) {
      shadow(x, z, w + 2.7, d + 2.64, annexLevel + 0.028)
      box(x, annexLevel + 0.32, z, w, 0.64, d, roof)
      box(x, annexLevel + 0.67, z, w + 0.23, 0.14, d + 0.23, lime, 'roof')
    }
    // Close the two arcs against the tower sides and rectangular hall.
    // Individual straight caps left overlapping square ends at each bend.
    const radius = 21.05
    const towerAngle = Math.asin(2.46 / radius)
    for (const [start, end] of [
      [Math.acos((hallZ - 14.56) / radius), (tau * (portal - 3)) / 30 - towerAngle],
      [(tau * (portal + 3)) / 30 + towerAngle, tau + Math.acos((hallZ + 14.56) / radius)],
    ]) {
      const parapet = Array.from({ length: 25 }, (_, i): Point => {
        const a = start + ((end - start) * i) / 24
        return [radius * sin(a), radius * cos(a)]
      })
      surface(ribbon(parapet, 0.25, 5.82, 6.41), 0, cream)
      surface(ribbon(parapet, 0.34, 6.41, 6.49), 0)
    }
    for (const side of [-1, 1]) {
      frame(hallX, hallZ, side === 1 ? 0 : PI, () => {
        contact(-side * 3.83, 5.99, 14.54, 19.4, 1.42)
        for (let j = -4; j <= 4; j++) {
          const dx = j * 2.92
          box(dx, 7.96, 14.61, 2.64, 2.86, 0.15, cream)
          box(dx, 7.96, 14.71, 2.28, 2.58, 0.12, roof)
          box(dx, 7.96, 14.8, 1.77, 2.23, 0.09, lime)
          lamp(dx, 6.48, 14.93, 1.38)
          for (const sign of [-1, 1])
            box(dx + sign * 0.94, 7.96, 14.86, 0.041, 2.28, 0.055, '#ae8d62', 'metal')
          if (Math.abs(j) < 3) planter(dx, 5.99, 15.81, 0.43)
          if (night) wall(dx, 7.52, 14.96, 2.57, 3.47, '#fff', 'glow')
        }
        box(0, 9.63, 14.67, 27.41, 0.29, 0.54, lime)
        if (night) wall(0, 9.49, 14.96, 27.4, 0.1, cove, 'light')
      })
      frame(hallX, hallZ, (side * PI) / 2, () => {
        if (side < 0) contact(0, 5.99, 13.56, 29.11, 1.67)
        for (let j = -4; j <= 4; j++) {
          glass(j * 3.15, 7.92, 13.63, 2.49, 2.66)
          box(j * 3.15 + 1.44, 7.93, 13.64, 0.49, 3.86, 0.48)
          if (night) wall(j * 3.15, 9.58, 13.97, 3.17, 0.11, cove, 'light')
        }
      })
    }
    // The shallow crescent above the entry is inset from the outer parapet.
    frame(hallX - 13.59, hallZ, -PI / 2, () => {
      arcBand(7.68, 6.11, 0.36, -PI / 2, PI / 2, cream)
      arcBand(7.39, 6.31, 0.09, -PI / 2, PI / 2, roof)
    })
    frame(0, 0, (tau * portal) / 30, () => {
      // The portico is solid white. The open terracotta ribs sit one level above it.
      box(0, landing / 2, 21.96, 7.12, landing, 2.6, cream, 'paving')
      steps(23.41, 4.57)
      box(0, 5.41, 22.05, 7.48, 0.59, 3.47)
      box(0, 5.75, 22.05, 7.72, 0.12, 3.68, cream)
      box(0, 5.84, 22.05, 7.48, 0.13, 3.47, lime)
      for (const side of [-1, 1]) {
        for (const z of [21.37, 23.19]) post(side * 2.74, z, 5.15, 0.26, landing)
        box(side * 2.74, 0.49, 23.19, 0.86, 0.99, 0.86)
        box(side * 4.55, 0.39, 21.71, 2.3, 0.78, 2.75, '#343743')
        box(side * 4.55, 0.79, 21.71, 2.23, 0.04, 2.66, '#435e71', 'metal')
        frame(side * 4.55, 22.96, 0, () => railLine(2.31, 0.8, 0, 9))
      }
      if (night) wall(0, 5.16, 23.8, 7.46, 0.08, cove, 'light')
      const clay = '#ad4b32'
      const beam: Point[] = []
      for (let i = -7; i <= 7; i++) {
        const a = i * 0.06
        beam.push([20.2 * sin(a), 20.2 * cos(a)])
        frame(0, 0, a, () => {
          box(0, 7.14, 20.2, 0.24, 2.4, 0.36, clay)
        })
      }
      surface(ribbon(beam, 0.53, 8.25, 8.54), 0, clay)
      // The red colonnade starts behind a solid white parapet and returns
      // to the two stair towers via open blue rails.
      const lip = beam.slice(1, -1).map<Point>(([x, z]) => [x * 1.04, z * 1.04])
      surface(ribbon(lip, 0.32, 5.89, 6.64), 0)
      surface(ribbon(lip, 0.42, 6.64, 6.76), 0, cream)
      const returnAngle = tau / 10 - towerAngle - 0.36
      for (const s of [-1, 1])
        frame(0, 0, s * (0.36 + returnAngle / 2), () =>
          railLine(2 * radius * Math.tan(returnAngle / 2), 5.97, 20.95, 12),
        )

      // Ramp on the right rises along the facade to the side stair landing.
      const curve = (r: number): Point[] =>
        Array.from({ length: 17 }, (_, i) => {
          const a = 0.32 + ((tau / 10 - Math.asin(2.4 / 23) - 0.32) * i) / 16
          return [r * sin(a), r * cos(a)]
        })
      const rise = (t: number) => 0.06 + t * (landing - 0.06)
      surface(ribbon(curve(23), 1.53, -0.04, (t) => rise(t) - 0.09), 0, roof, 'stone')
      surface(ribbon(curve(23), 1.59, (t) => rise(t) - 0.09, rise), 0)
      for (const r of [22.3, 23.7]) {
        const line = curve(r)
        for (const h of [0.2, 0.96])
          surface(
            ribbon(line, 0.07, (t) => rise(t) + h - 0.06, (t) => rise(t) + h),
            0,
            indigo,
            'metal',
          )
        line.forEach(([x, z], i) =>
          box(x, rise(i / 16) + 0.47, z, 0.05, 0.96, 0.05, indigo, 'metal'),
        )
      }
    })
  })
  // Two distinct lower roofs flank the hall. Trace each perimeter once so
  // parapets, flashings and angled walls meet at exactly the same corners.
  site(865, 774, 0, () => {
    function serviceBlock(plan: Point[], level: number, street: number, shared: number) {
      const corners = plan.map<Point>(([u, v]) => [(u - 865) * metre, (v - 774) * metre])
      const loop = [...corners, corners[0]]
      surface(flagstones(corners), level, lime, 'roof')
      surface(ribbon(loop, 0.34, -0.12, level + 0.28), 0, cream)
      surface(ribbon(loop, 0.43, level + 0.28, level + 0.36), 0)
      surface(ribbon(loop, 0.53, level - 0.26, level - 0.08), 0)
      for (let i = 0; i < corners.length; i++) {
        if (i === shared) continue
        const a = loop[i],
          b = loop[i + 1]
        const span = Math.hypot(b[0] - a[0], b[1] - a[1])
        const count = span < 2.2 ? 0 : Math.round(span / 3.14)
        frame(...between(a, b, 0.5), direction(a, b), () => {
          contact(0, 0.045, 0.13, span, 1.12)
          box(0, 0.28, 0.14, span, 0.56, 0.14, roof, 'stone')
          frame(0, -0.12, PI, () => contact(0, level + 0.017, 0, span, 0.53))
          for (let j = 0; j < count; j++) {
            const x = span * ((j + 0.5) / count - 0.5)
            if (i === street && j === Math.floor(count / 2)) {
              box(x, 1.47, 0.24, 2.32, 2.94, 0.2, cream)
              box(x, 1.37, 0.35, 2.04, 2.74, 0.06, '#586d7a', 'metal')
              box(x, 1.37, 0.39, 0.05, 2.74, 0.04, rail, 'metal')
              box(x, 2.99, 0.49, 2.47, 0.13, 0.73, lime)
              lamp(x, 3.34, 0.24)
            } else {
              box(x, 3.56, 0.2, 1.13, 1.59, 0.14, '#36517a')
              glass(x, 3.56, 0.28, 1, 1.44)
              box(x, 2.75, 0.28, 1.29, 0.09, 0.34, lime)
            }
          }
        })
      }
    }
    // The strip along the rear drive steps down before the tapered wing.
    serviceBlock(
      [
        [882, 602], [919, 693], [929, 717], [950, 684],
        [905, 605], [902, 607], [896, 596],
      ],
      annexLevel,
      3,
      0,
    )
    serviceBlock([[849, 743], [857, 828], [874, 828], [932, 721]], 5.49, 2, 3)
    roofUnit(0.75, 5.49, -1.6)
    roofUnit(6.56, 5.49, -6.85)
  })
  // The stone fins kink at the middle balcony.
  const fin = new T.BoxGeometry(1, 1, 1, 1, 2, 1)
  const profile = fin.attributes.position
  for (let i = 0; i < profile.count; i++) {
    if (profile.getY(i) === 0) profile.setX(i, profile.getX(i) - 0.7)
  }
  fin.computeVertexNormals()
  // The rails hide both caps of each baluster. Share the corner vertices
  // to keep the metal mesh within the 16-bit index budget at four floors.
  const baluster = new T.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true, PI / 4)
  // Each pair of balconies shares a continuous wave, low at the stone fins.
  const wave = (x: number) => 0.11 * sin(PI * x)
  const handrails = [-1, 1].map((sign) => {
    const shape = new T.BoxGeometry(1, 0.054, 0.078, 6)
    const p = shape.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + sign * wave(p.getX(i)))
    shape.computeVertexNormals()
    return shape
  })
  const storey = 3.64
  function wing(x1: number, z1: number, x2: number, z2: number, north: boolean) {
    const length = Math.hypot(x2 - x1, z2 - z1) * metre
    const heading = Math.atan2(z1 - z2, x2 - x1)
    site((x1 + x2) / 2, (z1 + z2) / 2, heading, () => {
      const stairEdge = 3.76
      // Six rooms either side of each stair, on three guest floors. In B
      // these start one floor up, above the recreation rooms and Emerald Hall.
      const bays = 6
      const guestBase = north ? 0 : storey
      const levels = north ? 3 : 4
      const rooftop = 12.1 + guestBase
      // Each return ends against the flank of a turret. The shared centre turret
      // sits on the joint, while the outer two are inset from the end walls.
      const jointSide = north ? 1 : -1
      const bayWidth = (side: number) =>
        (length / 2 - stairEdge - (side === jointSide ? 1.53 : 2.83)) / bays
      // The solar banks on the garden half of B are two rooms deep.
      // The rear six bays line up with the front six, behind a short
      // stair return. Keep the pool-facing line and both entrances fixed.
      const rearEdge = 15.54
      const returnStart = 3.45
      const half = length / 2
      const returnWidth = half - returnStart
      const returnX = returnStart + returnWidth / 2
      const wallTop = rooftop - 0.48
      box(0, 5.74 + guestBase / 2, -0.77, length, 11.76 + guestBase, 11.74)
      box(0, 5.74 + guestBase / 2, 5.09, length, 11.76 + guestBase, 0.34, '#ded3bf')
      box(0, rooftop - 0.41, 0, length + 0.28, 0.31, 14.14)
      box(0, rooftop - 0.16, 0, length + 0.42, 0.21, 14.27)
      if (north) rim(0, rooftop - 0.08, 0, length, 13.9, 0.4)
      else {
        // Follow the two steps in the rear wall, including the shorter
        // projection directly behind the stair. No parapet across the seam.
        for (const [x, w, depth] of [
          [returnX, returnWidth, rearEdge],
          [0, returnStart * 2, 10.55],
        ]) {
          const z = -(6.64 + depth) / 2
          box(x, wallTop / 2 - 0.07, z, w, wallTop + 0.14, depth - 6.64)
          box(x, rooftop - 0.39, z, w + 0.3, 0.32, depth - 6.32, cream)
          box(x, rooftop - 0.16, z, w + 0.4, 0.21, depth - 6.21)
          box(x, rooftop - 0.06, -(6.72 + depth) / 2, w, 0.08, depth - 6.72, lime, 'roof')
          box(x, rooftop + 0.12, -depth, w + 0.2, 0.4, 0.18)
          contact(x, rooftop, -depth, w, 0.83)
          frame(x, -depth, PI, () => contact(0, 0.03, 0, w, 0.94))
        }
        box(0, rooftop + 0.12, 6.95, length + 0.18, 0.4, 0.18)
        box(-half, rooftop + 0.12, 0, 0.19, 0.4, 13.9)
        box(-half / 2 - returnStart / 2, rooftop + 0.12, -6.95, half - returnStart, 0.4, 0.18)
        box(-returnStart, rooftop + 0.12, -8.75, 0.19, 0.4, 3.68)
        box(returnStart, rooftop + 0.12, -13.04, 0.19, 0.4, 5.11)
        box(half, rooftop + 0.12, (6.95 - rearEdge) / 2, 0.19, 0.4, rearEdge + 6.95)
        // The offset stair bay has its own roof and narrow lights.
        box(0, rooftop + 0.37, -8.34, 5.12, 0.84, 3.87)
        box(0, rooftop + 0.81, -8.34, 5.4, 0.13, 4.09, roof, 'roof')
        frame(0, -10.55, PI, () => {
          archedGlass(0.16, 0.05, 1.89, 3.08, true)
          // Follow the bend in the service lane at the recessed doorway.
          surface(
            flagstones([[-1.14, 0.57], [1.14, 0.57], [1.14, 3.39], [-1.14, 4.97]]),
            0.025,
            '#c5baa8',
            'paving',
          )
          box(0, 0.08, 0.32, 2.44, 0.16, 0.75, cream, 'paving')
          for (let k = 1; k < levels; k++) {
            const y = storey * k + 2.03
            for (const side of [-1, 1]) glass(side * 0.78, y, 0.05, 1.25, 2.54)
            box(0, y - 1.32, 0.1, 3.17, 0.13, 0.32, cream)
          }
        })
        // Glaze the garden end of the return. The outer six room windows
        // use the same bay centres as the guest room locator.
        frame(half, -11.08, PI / 2, () => {
          for (const side of [-1, 1]) {
            box(side * 3.28, wallTop / 2, 0.05, 0.29, wallTop, 0.25, cream)
            for (let k = 0; k < levels; k++) {
              const y = k * storey + 2.19
              glass(side * 1.46, y, 0.04, 1.19, 1.98)
              box(side * 1.46, y - 1, 0.09, 1.55, 0.13, 0.3, cream)
            }
          }
        })
      }
      box(0, rooftop + 0.36, 6.95, length, 0.14, 0.26, '#21437a')
      const teeth = Math.round(length / 0.58)
      for (let i = 0; i < teeth; i++) {
        const x = length * ((i + 0.5) / teeth - 0.5)
        if (Math.abs(x) > 3.85 && Math.abs(x) < length / 2 - 2.71)
          box(x, rooftop + 0.23, 7.065, 0.13, 0.22, 0.079, '#21437a', 'metal')
      }
      box(0, rooftop - 0.06, 0, length - 0.17, 0.08, 13.44, lime, 'roof')
      parapetShadow(0, rooftop, 0, length - 0.19, 13.43)
      // The panels stop short of the stair roof and the three blue turrets.
      // A second row on the rear half of B leaves a central service aisle.
      frame(0, 0, PI / 2, () => {
        for (const side of [-1, 1]) {
          panels(-1.18, rooftop, side * 16.56, 10.2, 12.56, 2)
          panels(-2.71, rooftop, side * 7.19, 7.21, 5.94, 1)
          panels(-2.11, rooftop, side * 25.76, 8.4, 5.53, 1)
        }
        if (!north) panels(10.61, rooftop, 16.04, 8.01, 23.94, 4)
        box(3.13, rooftop + 0.38, 0, 5.16, 0.82, 5.4, lime)
        box(3.13, rooftop + 0.84, 0, 4.79, 0.12, 4.98, '#89aabc', 'metal')
        for (let i = -2; i <= 2; i++) box(3.13, rooftop + 0.94, i, 4.83, 0.089, 0.067, skyTrim)
      })
      for (const side of [-1, 1]) {
        roofUnit(side * 6.57, rooftop, -4.89)
        roofUnit(side * 25.53, rooftop, -4.88)
      }
      for (const side of [-1, 1]) {
        shadow((side * length) / 4, 0, length * 0.77, 25)
        for (let bay = 1; bay < bays; bay += 2)
          piece(
            fin,
            side * (stairEdge + bayWidth(side) * bay),
            5.89 + guestBase / 2,
            7.21,
            0.87,
            11.23 + guestBase,
            0.91,
            '#a48b70',
            'stone',
            0.3,
            levels,
          )
        // The taller wing carries the shared turret where the wings meet.
        const joint = side === jointSide
        if (joint && north) continue
        const end = side * (length * 0.5 - (joint ? 0 : 1.3))
        cyl(end, 6.25 + guestBase / 2, 6.3, 1.66, 12.66 + guestBase, lime, 20)
        dome(end, rooftop + 0.48, 6.3, 1.43)
        if (joint) continue
        frame(side * length * 0.5, 0, (side * PI) / 2, () => {
          for (const i of [-3, 0, 3]) {
            box(i, 5.99 + guestBase / 2, 0.03, 0.24, 11.4 + guestBase, 0.28, cream)
            for (let k = 0; k < levels; k++) {
              box(i + 1.26, 2.19 + storey * k, 0.12, 1.22, 2.04, 0.19, cream)
              glass(i + 1.26, 2.21 + storey * k, 0.25, 1.05, 1.86)
            }
          }
        })
      }
      for (let k = 0; k < levels; k++) {
        const floor = 0.42 + storey * k
        for (const side of [-1, 1]) {
          const step = bayWidth(side)
          const span = bays * step + 0.32
          const centre = side * (stairEdge - 0.16 + span / 2)
          if (!north && k === 0) {
            // A continuous shaded arcade below Block B. The gym and games
            // zone face the pool, with arched hall windows at the garden end.
            box(centre, 0.07, 6.62, span, 0.14, 2.8, cream, 'paving')
            contact(centre, 0.15, 5.26, span, 1.62)
            for (let j = 0; j < bays; j++)
              frame(side * (stairEdge + step * (j + 0.5)), 0, 0, () => {
                box(-side * step * 0.5, 1.94, 6.9, 0.46, 3.76, 0.58, lime)
                if (side === jointSide) {
                  glass(0, 1.71, 5.3, step - 0.44, 3.02)
                  wall(0, 1.71, 5.34, 0.084, 3.02, skyTrim, 'metal')
                  wall(0, 2.62, 5.34, step - 0.44, 0.075, skyTrim, 'metal')
                } else archedGlass(0.17, 5.3, step - 1.06, 3.17)
                lamp(0, 3.5, 5.4, 2.4)
              })
            continue
          }
          contact(centre, floor + 0.24, 5.25, span, 0.93)
          if (k === 0) contact(centre, 0.043, 7.84, span, 1.59)
          box(centre, floor - 0.08, 6.06, span, 0.51, 2.24, cream)
          box(centre, floor - 0.12, 6.95, span, 0.76, 0.52, lime)
          box(centre, floor + 0.19, 6.18, span, 0.08, 1.33, '#e1d9cc', 'paving')
          // White lintels and the deep roof fascia follow the row above each balcony.
          if (k === levels - 1) box(centre, rooftop - 0.72, 6.1, span, 0.77, 2.07, lime)
          for (let j = 0; j < bays; j++)
            frame(side * (stairEdge + step * (j + 0.5)), 0, 0, () => {
              box(-side * step * 0.5, floor + 1.85, 6.04, 0.34, 3.42, 2.16, lime)
              glass(0, floor + 1.57, 5.29, step - 1.19, 2.62, true)
              box(0, floor + 1.58, 5.35, 0.083, 2.68, 0.12, skyTrim)
              box(0, floor + 3.24, 6.04, step - 0.32, 0.21, 1.61, '#d6bd9f')
              if (k === 0) {
                // Pool-facing ground rooms lead out to walled patios. Each flight
                // meets its own clear landing instead of a suspended balcony rail.
                const trim = '#83b4cd'
                for (const s of [-1, 1])
                  wall(s * (step - 1.19) * 0.5, floor + 1.57, 5.32, 0.13, 2.65, trim, 'metal')
                wall(0, floor + 2.81, 5.32, step - 1.19, 0.16, trim, 'metal')
                wall(0, floor + 2.24, 5.32, step - 1.19, 0.08, trim, 'metal')
                // The ground-floor patios have a blue door beside a
                // multi-pane window, unlike the sliding glass above.
                const door = -side * (step - 2.19) / 2
                box(door, floor + 1.3, 5.33, 1, 2.16, 0.1, '#75a6bc')
                for (const y of [0.85, 1.83])
                  wall(door, floor + y, 5.39, 0.74, 0.83, trim, 'metal')
                box(door + side * 0.35, floor + 1.32, 5.42, 0.064, 0.21, 0.07, bronze)
                for (const y of [0.93, 1.63])
                  wall(side * 0.5, floor + y, 5.33, step - 2.19, 0.075, trim, 'metal')
                wall(side * 0.5, floor + 1.57, 5.33, 0.075, 2.65, trim, 'metal')
                const open = 1.18
                box(0, 0.32, 7.34, step, 0.65, 1.05, cream, 'paving')
                box(-side * step * 0.5, 0.82, 7.47, 0.27, 1.67, 1.26, lime)
                if (j === bays - 1) box(side * step * 0.5, 0.82, 7.47, 0.27, 1.67, 1.26, lime)
                for (const sign of [-1, 1]) {
                  const x = sign * (step + open) * 0.25
                  box(x, 0.73, 7.86, (step - open) / 2, 1.49, 0.26, lime)
                  box(x, 1.48, 7.86, (step - open) / 2, 0.076, 0.35, cream)
                }
                for (let i = 0; i < 3; i++) {
                  const h = 0.65 * ((3 - i) / 4)
                  box(0, h / 2, 8 + i * 0.29, open, h, 0.31, cream, 'paving')
                  wall(0, h - 0.1, 8.16 + i * 0.29, open, 0.12, indigo, 'metal')
                }
              } else {
                const sign = j % 2 ? side : -side
                const section = handrails[sign > 0 ? 1 : 0]
                box(0, floor + 0.33, 7.03, step, 0.062, 0.08, skyTrim, 'metal')
                for (const y of [1.05, 1.23])
                  piece(section, 0, floor + y, 7.03, step, 1, 1, skyTrim, 'metal')
                for (let bar = -5; bar <= 5; bar++) {
                  const x = bar / 12
                  const h = 1 + sign * wave(x)
                  piece(baluster, x * step, floor + 0.23 + h / 2, 7.03, 0.045, h, 0.06, skyTrim, 'metal')
                }
              }
              if ((j + k) % 3 !== 0) balconyFurniture(floor, side)
              else planter(-side * 1.28, floor + 0.24, 6.32, 0.47)
              if (night && (j + k) % 2 === 1)
                wall(0, floor + 0.48, 5.68, 2.65, 0.96, '#ffffff', 'glow')
              lamp(0, floor + 3.03, 5.4, 2.54)
              if (night) {
                // Downlights reflected on the deep balcony ceiling and side plaster.
                wall(0, floor + 3.09, 5.7, step - 0.34, 0.068, cove, 'light')
                wall(0, floor + 2.9, 6.92, step * 1.16, 2.4, '#fff', 'glow')
                box(0, floor + 3.102, 6.51, 0.47, 0.05, 0.29, '#ffe2ad', 'light')
                if (k === 0) {
                  lamp(1.36, 1.04, 8.03, 2.2)
                  piece(groundShape, 1.36, 0.138, 8.36, 4, 1, 4, '#fff', 'glow')
                }
              }
              const rearRoom = !north && side !== jointSide
              frame(0, rearRoom ? -rearEdge : -6.64, PI, () => {
                const w = step * (rearRoom ? 0.75 : 0.44)
                glass(0, floor + 1.82, 0.04, w, 1.98, rearRoom)
                box(0, floor + 0.84, 0.15, w + 0.31, 0.19, 0.36, cream)
                box(0, floor + 2.86, 0.12, w + 0.32, 0.11, 0.33)
                if (rearRoom) wall(0, floor + 1.82, 0.064, 0.095, 1.98, skyTrim, 'metal')
              })
            })
        }
      }
      if (night) wall(0, rooftop - 0.32, 7.12, length, 0.085, cove, 'light')
      // Faceted white stair bay with a double-height entrance and paired upper lights.
      const stairZ = 4.69
      frame(0, stairZ, PI / 8, () => {
        cyl(0, 6.72 + guestBase / 2, 0, 4.08, 13.61 + guestBase, lime, 8)
        cyl(0, rooftop + 1.36, 0, 4.14, 0.082, indigo, 8)
        cyl(0, rooftop + 1.45, 0, 4.19, 0.11, cream, 8)
      })
      function stairWindow(x: number, width: number) {
        const height = 4.12 + guestBase
        const centre = 9.87 + guestBase / 2
        glass(x, centre, 3.81, width, height)
        const divisions = north ? 4 : 8
        for (let i = 1; i < divisions; i++)
          wall(x, centre + height * (i / divisions - 0.5), 3.84, width, 0.07, skyTrim, 'metal')
      }
      frame(0, stairZ, 0, () => {
        archedGlass(0.49, 3.81, 2.52, 5.88, true)
        for (const s of [-1, 1]) stairWindow(s * 0.71, 1.16)
      })
      for (const side of [-1, 1]) {
        frame(0, stairZ, (side * PI) / 4, () => {
          archedGlass(0.49, 3.81, 1.57, 3.02, true)
          archedGlass(4.58, 3.81, 1.02, 2.19)
          stairWindow(0, 1.42)
          lamp(0, 3.92, 3.86, 1.56)
        })
      }
      const domeZ = north ? 2.52 : 4.04
      cyl(0, rooftop + 0.76, domeZ, 3.77, 1.59, lime, 32)
      dome(0, rooftop + 1.62, domeZ, 3.24)
      // Carry the entrance steps around the angled doors. Stop short of
      // the neighboring patio walls on both sides of the octagon.
      for (let i = 0; i < 4; i++) {
        const h = 0.49 * (1 - i / 4)
        const face = 4.18 + i * 0.31
        const corner = face * Math.tan(PI / 8)
        const side = stairZ + face * Math.SQRT2 - 3.53
        const step: Point[] = [
          [-3.53, 6.28], [-3.53, side], [-corner, stairZ + face],
          [corner, stairZ + face], [3.53, side], [3.53, 6.28],
        ]
        surface(flagstones(step), h, cream, 'paving')
        surface(ribbon(step, 0.065, h - 0.125, h - 0.026), 0, indigo, 'paving')
        surface(ribbon(step, 0.08, h - 0.026, h), 0, cream, 'paving')
      }
    })
  }
  wing(722, 993, 686, 1205, true)
  wing(686, 1205, 653, 1421, false)
  // The two panel buildings across the drive run at different angles.
  // Between them are lower, staggered utility roofs and a break in the row.
  function plantRoom(w: number, d: number, top: number, finish: string, levels = 1) {
    shadow(0, 0, w * 1.52, d * 1.4)
    box(0, (top - 0.28) / 2, 0, w, top - 0.12, d, cream)
    box(0, 0.22, 0, w + 0.1, 0.45, d + 0.11, '#b4a899')
    box(0, top - 0.13, 0, w + 0.38, 0.26, d + 0.41, finish, 'roof')
    parapetShadow(0, top + 0.02, 0, w - 0.18, d - 0.18)
    rim(0, top - 0.04, 0, w, d, 0.38)
    const count = Math.floor(d / 3.2)
    for (const side of [-1, 1]) {
      frame((side * w) / 2, 0, (side * PI) / 2, () => {
        for (let j = 0; j < count; j++) {
          const x = d * ((j + 0.5) / count - 0.5)
          if (side < 0 && j === 0) {
            box(x, 1.18, 0.06, 1.95, 2.36, 0.16, blue)
            box(x, 1.18, 0.16, 0.045, 2.36, 0.08, rail)
            box(x, 2.42, 0.35, 2.33, 0.15, 0.85)
          } else {
            glass(x, 1.97, 0.045, 1.63, 1.19)
            box(x, 1.31, 0.1, 1.85, 0.13, 0.3)
          }
          for (let level = 1; level < levels; level++) {
            const centre = level * storey + 1.74
            glass(x, centre, 0.045, 1.63, 1.77)
            box(x, centre - 0.94, 0.1, 1.85, 0.14, 0.3)
          }
        }
      })
    }
  }
  site(781, 1208, -0.26, () => {
    // Detached plant/panel block across the rear drive, floors 0–2.
    // Use the hotel's floor spacing while keeping its numbered bays separate.
    const levels = 3
    const top = levels * storey
    plantRoom(14.1, 24.3, top, lime, levels)
    panels(0, top + 0.01, -2.93, 12.87, 18.34, 3)
    panels(-3.88, top + 0.01, 8.72, 4.66, 4.93, 1)
    for (const x of [2.03, 4.38]) roofUnit(x, top, 10.14)
  })
  site(758, 1381, -0.088, () => {
    frame(0, -23.9, 0, () => plantRoom(11.08, 10.52, 4.68, '#87918a'))
    frame(1.08, -14.48, 0, () => plantRoom(8.38, 7.56, 3.69, '#adc1c3'))
    frame(-0.83, -5.62, 0, () => plantRoom(8.24, 6.58, 4.03, cream))
    frame(0, 9.15, 0, () => {
      plantRoom(11.68, 18.5, 4.36, lime)
      panels(0, 4.38, 0, 10.64, 17.71, 3)
    })
    frame(0.17, 24, 0, () => plantRoom(9.28, 9.58, 3.35, roof))
  })

  // Trace the four roof outlines separately. The first has an open light well,
  // the two middle blocks step around the pool and the north end tapers away.
  const base = terraceHeight
  const origin = cottageOrigin

  site(...origin, 0, () => {
    const walk = outline(terrace, origin)
    const wallEnd = (terraceFront.length - 1) * walk.steps
    // The drive and terrace meet flush up to the round poolside lawn.
    const wallStart = 4 * walk.steps
    const railStart = 6 * walk.steps
    function poolSide(geometry: T.BufferGeometry) {
      geometry.setIndex(new T.BufferAttribute(geometry.index!.array.slice(wallStart * 6, wallEnd * 6), 1))
      return geometry
    }
    surface(poolSide(walk.strip(-0.12, base)), 0, '#ebdfca', 'stone')
    // A continuous stone coping follows the retaining wall from the
    // circular lawn to the spa. Stop at both flush road junctions.
    surface(poolSide(walk.strip(base - 0.09, base + 0.074, 0.14)), 0, '#cec4b2', 'stone')
    surface(poolSide(walk.strip(base + 0.074, base + 0.074, 0.14, -0.14)), 0, '#f6efdc')
    surface(poolSide(walk.strip(base + 0.074, base, -0.14)), 0, '#d4c7b7')
    const lawn = {
      x: (roundGarden[0] - origin[0]) * metre,
      z: (roundGarden[1] - origin[1]) * metre,
      r: lawnRadius,
    }
    surface(walk.slab(lawn), base, '#dfd4c7', 'paving')

    const rear = upperWalk.map(([u, v]): Point =>
      [(u - origin[0]) * metre, (v - origin[1]) * metre],
    )
    surface(flagstones(rear, true), gardenLevel, '#f4e4ca', 'paving')
    surface(ribbon([...rear, rear[0]], 0.1, base - 0.01, gardenLevel - 0.002), 0, lime, 'stone')
    const passages = cottagePassages()
    surface(passages.steps, base, '#174db1')
    surface(passages.nosings, base, lime, 'paving')
    surface(passages.walls, base, '#f8f1e1')
    // Turn the stair cheeks along the open sides of the upper landings
    // until they meet a courtyard partition or the curved cottage wall.
    for (const { path, width, returns } of passagePlans) {
      const head = upperWalk.indexOf(path.at(-1)!)
      for (const side of [-1, 1]) {
        const a = rear[head], b = rear[head + side]
        const span = Math.hypot(b[0] - a[0], b[1] - a[1])
        const start = between(a, b, width(1) / 2 / span)
        const turn = returns[side < 0 ? 0 : 1]
        const points = [start, b]
        if (turn) points.push(between(b, rear[head + 2 * side], turn))
        surface(ribbon(points, 0.13, -0.06, 0.9), gardenLevel, '#f8f1e1')
      }
    }

    // The rail follows only the exposed edge. Both ends run out onto
    // the road where the bank reaches the same level as the paving.
    for (let i = railStart; i < wallEnd; i++) {
      const a = walk.station(i / walk.steps)
      const b = walk.station((i + 1) / walk.steps)
      const start: Point = [a.x, a.z], end: Point = [b.x, b.z]
      const width = Math.hypot(a.x - b.x, a.z - b.z)
      const [x, z] = between(start, end, 0.5)
      frame(x, z, direction(start, end), () => {
        for (const h of [0.19, 0.96])
          box(0, base + h, 0, width + 0.035, 0.048, 0.045, cobalt, 'metal')
        const bars = Math.ceil(width / 0.34)
        for (let k = 0; k < bars; k++)
          box(width * (k / bars - 0.5), base + 0.52, 0, 0.035, 0.89, 0.035, indigo, 'metal')
      })
    }
    for (const i of [railStart, wallEnd]) {
      const { x, z } = walk.station(i / walk.steps)
      box(x, base + 0.52, z, 0.084, 0.95, 0.084, cobalt, 'metal')
    }

    // Follow the marked curve all the way back to the spa green. Keep
    // the service hatch tight to the face so the forecourt stays open.
    const counter = outline(spaCounter, origin)
    surface(counter.strip(-0.06, 3.12), 0, lime, 'stone')
    surface(counter.strip(3.12, 3.29, 0.04), 0, cream)
    surface(counter.slab(), 3.29, '#cebea8', 'paving')
    surface(counter.strip(3.29, 3.41, 0.04), 0, '#a59b86', 'stone')
    surface(counter.strip(3.41, 3.41, 0.04, -0.15), 0, cream)
    surface(counter.strip(3.41, 3.29, -0.15), 0, '#a59b86', 'stone')
    const hatch = counter.station(4)
    frame(hatch.x, hatch.z, hatch.yaw, () => {
      box(0, 1.64, -0.23, 3.63, 1.57, 0.65, bronze, 'stone')
      box(0, 1.64, 0.11, 3.24, 1.32, 0.05, '#202632')
      box(0, 0.99, 0.16, 3.77, 0.115, 0.54, '#887259', 'stone')
      for (const side of [-1, 1]) {
        box(side * 1.65, 1.7, 0.13, 0.07, 1.44, 0.083, wood)
        lamp(side * 1.11, 2.266, 0.18, 0.95)
      }
      if (night) wall(0, 2.1, 0.19, 2.97, 0.57, '#ffcf88', 'glow')
      shadow(0, -1, 11, 5.6)
    })
    for (const station of [10.7, 11.4, 12.08, 13.34]) {
      const { x, z, yaw } = walk.station(station)
      frame(x, z, yaw, () => {
        box(0, 2.08, 0.084, 0.39, 0.56, 0.151, bronze, 'metal')
        lamp(0, 2.08, 0.183, night ? 2.7 : 1.15)
      })
    }
  })
  // The grass is three shallow steps below the walk. A low stone return
  // follows the rim behind the steps and the outer rail overlooks the pool.
  site(...roundGarden, 0, () => {
    const floor = base - lawnDrop
    const lawn = tube(48).clone()
    const p = lawn.attributes.position
    lawn.setAttribute('occlusion', new T.Float32BufferAttribute(
      Array.from({ length: p.count }, (_, i) => {
        const x = p.getX(i), z = p.getZ(i)
        return 1 - 0.36 * (x * x + z * z) + 0.12 * sin(3 * x + z)
      }), 1,
    ))
    piece(lawn, 0, floor - 0.04, 0, lawnRadius, 0.08, lawnRadius, '#89a855', 'turf', 3, 3)
    const rim = (a: number, b: number, count: number) =>
      Array.from({ length: count + 1 }, (_, i): Point => {
        const t = a + ((b - a) * i) / count
        return [lawnRadius * sin(t), -lawnRadius * cos(t)]
      })
    const edge = rim(0, tau, 48)
    surface(ribbon(edge, 0.36, floor - 0.08, base), 0, lime, 'stone')
    surface(ribbon(edge, 0.39, base - 0.035, base + 0.008), 0, cream)
    for (const side of [-1, 1]) {
      const arc = rim(side * 0.195, side * 1.35, 12)
      surface(ribbon(arc, 0.32, base, base + 0.44), 0, lime, 'stone')
      surface(ribbon(arc, 0.36, base + 0.44, base + 0.495), 0, cream)
      frame(...arc[0], 0, () => lamp(0, base + 0.26, 0.19, 1.1))
    }
    for (let i = 0; i < 3; i++) {
      const h = (1 - i / 3) * lawnDrop
      const z = -lawnRadius + 0.155 + i * 0.31
      box(0, floor + h / 2 - 0.025, z, 1.82, h, 0.31, lime, 'stone')
      box(0, floor + h - 0.014, z + 0.01, 1.84, 0.048, 0.33, lime, 'paving')
    }
  })

  const arch = new T.Shape()
  arch.moveTo(-0.6, 0)
  arch.lineTo(0.6, 0)
  arch.absarc(0, 1.22, 0.6, 0, PI, false)
  arch.closePath()
  const gateShape = new T.ShapeGeometry(arch, 8)
  const gateRim = new T.RingGeometry(0.568, 0.603, 16, 1, 0, PI)
  const blade = new T.BufferGeometry()
  blade.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [0, 0, 0, -0.115, 0.65, 0.22, 0, 0.64, 0.11, 0.115, 0.65, 0.22, 0, 1, 0.47],
      3,
    ),
  )
  blade.setAttribute(
    'uv',
    new T.Float32BufferAttribute([0.5, 0, 0, 0.6, 0.5, 0.6, 1, 0.6, 0.5, 1], 2),
  )
  blade.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 3, 4, 1, 2, 0, 2, 3, 0, 4, 2, 1, 4, 3, 2])
  // These folded leaves can be viewed from either side of the gate.
  blade.setAttribute(
    'normal',
    new T.Float32BufferAttribute(
      [0, 0.4, 1, -0.6, 0.65, 0.5, 0, 0.75, 0.5, 0.6, 0.65, 0.5, 0, 1, 0.1],
      3,
    ),
  )
  function foliage(x: number, y: number, z: number, r: number) {
    const greens = ['#51772c', '#849d31', '#3b6320', '#9fb23c', '#70942c']
    for (let i = 0; i < 19; i++) {
      const yaw = i * 2.4
      const width = (0.64 + 0.6 * (i % 3)) * r
      frame(x + 0.24 * r * sin(yaw), z + 0.24 * r * cos(yaw), yaw, () => {
        piece(
          blade,
          0,
          y,
          0,
          1.82 * r,
          (1.82 + sin(i * 14.3) * 0.84) * r,
          width * 1.32,
          greens[i % 5],
        )
      })
    }
  }

  function windowBay(h: number, w: number, level = base) {
    // Narrow blue casements are nearly flush with the white limewash.
    box(0, level + h, -0.075, w + 0.06, 1.43, 0.28, indigo)
    piece(planeShape, 0, level + h, 0.07, w, 1.37, 1, '#ffffff', 'joinery', 0.493, 1, 0.003)
    box(0, level + h - 0.726, 0.032, w + 0.11, 0.043, 0.158, cream)
  }

  // Three blue risers up from the walk. Measure wall heights from the
  // finished court so the heads of the gates stand above the stonework.
  const gateSteps = 3
  const patioHeight = gateSteps * 0.16
  const jambHeight = 1.61
  const dividerHeight = 1.96
  function gardenWall(base: number, path: Point[], height: (t: number) => number) {
    surface(
      ribbon(path, 0.28, -0.018, (t) => patioHeight + height(t)),
      base,
      lime,
      'stone',
    )
    surface(
      ribbon(
        path,
        0.31,
        (t) => patioHeight + height(t) - 0.042,
        (t) => patioHeight + height(t) + 0.018,
      ),
      base,
      cream,
    )
  }

  function plunge(c: Court, y: number, courtSide: CourtSide) {
    const rim = poolRim(c, courtSide)
    const water = basin(rim, c.at(0.249, 0.51), c.yaw)
    surface(water, y + 0.036, '#ffffff', 'water')
    surface(ribbon([...rim, rim[0]], 0.148, 0, 0.108), y, '#bf8065')
    // The smaller downstairs patios keep their tiled deck clear of furniture.
    if (courtSide === 'front') return
    const lawn: Point[] = []
    for (let j = 0; j <= 9; j++)
      lawn.push(c.at(0.607 + 0.046 * sin((j * PI) / 9), 0.14 + 0.076 * j))
    lawn.push(c.at(0.96, 0.87), c.at(0.96, 0.14))
    surface(flagstones(lawn), y + 0.022, '#719553', 'turf')
    // Low bench against the bedroom window leaves the strip by the door clear.
    const [u, v] = c.at(0.235, 0.089)
    frame(u, v, direction(c.facade(0.17), c.facade(0.3)), () => {
      shadow(0, 0, 1.14, 0.66, y + 0.013)
      box(0, y + 0.35, 0, 0.74, 0.055, 0.32, ink, 'metal')
      for (const end of [-1, 1]) {
        box(0.324 * end, y + 0.17, 0, 0.04, 0.34, 0.3, ink, 'metal')
        box(0.136 * end, y + 0.428, 0, 0.226, 0.107, 0.276, lime)
        box(0.136 * end, y + 0.428, 0, 0.052, 0.111, 0.281, '#50a2c3')
      }
    })
    const [x, z] = c.at(0.789, 0.5)
    frame(x, z, c.yaw, () => {
      shadow(0, 0, 1.64, 2.66, y + 0.03)
      cyl(0, y + 0.76, 0, 0.388, 0.046, '#fffbef', 14, 'metal')
      cyl(0, y + 0.385, 0, 0.034, 0.73, cream, 6, 'metal')
      cyl(0, y + 0.051, 0, 0.194, 0.046, cream, 8, 'metal')
      for (const side of [-1, 1])
        frame(0, side * 0.697, side > 0 ? PI - 0.2 : 0.2, () => {
          box(0, y + 0.448, 0, 0.46, 0.052, 0.446, lime, 'metal')
          for (const j of [-1, 1]) {
            box(j * 0.19, y + 0.462, -0.18, 0.027, 0.89, 0.032, lime, 'metal')
            box(j * 0.19, y + 0.224, 0.18, 0.027, 0.428, 0.032, lime, 'metal')
          }
          for (const h of [0.68, 0.77, 0.86])
            box(0, y + h, -0.19, 0.45, 0.064, 0.035, lime, 'metal')
        })
    })
  }

  function courtyard(c: Court, courtSide: CourtSide, first: boolean) {
    const gardenSide = courtSide === 'rear'
    const base = gardenSide ? gardenLevel : terraceHeight
    const y = base + patioHeight
    const { gate, yaw, width, rear, facade, front } = c
    // A continuous tiled floor follows the wall arc up to the threshold.
    const halfWall = (side: number) =>
      Array.from({ length: 8 }, (_, j) => {
        const t = j / 7
        return advance(gate, yaw, side * (0.6 + (width / 2 - 0.6) * t), 0.3 * sin(PI * t))
      })
    const boundary = [...rear, ...halfWall(1).reverse(), ...halfWall(-1)]
    surface(flagstones(boundary, true), y, '#e9cbaa', 'paving')
    // Each internal divider is built once. Its back edge bites into the plaster.
    for (const u of [0, 1]) {
      const a = facade(u),
        b = front(u)
      if (first || u === 1) {
        gardenWall(base, [between(a, b, -0.04), b], (t) => dividerHeight + 0.12 * (1 - t))
        // End the coping with a rounded joint. The half-walls on either
        // side turn at different angles, leaving open mitres otherwise.
        const height = patioHeight + dividerHeight
        cyl(b[0], base + height / 2, b[1], 0.153, height, lime, 10, 'stone')
        cyl(b[0], y + dividerHeight - 0.01, b[1], 0.168, 0.068, cream, 10)
      }
      const span = Math.hypot(a[0] - b[0], a[1] - b[1])
      frame(...between(a, b, 0.5), direction(a, b) + (u ? 0 : PI), () => {
        contact(0, y + 0.014, 0.12, span - 0.14, 0.56)
      })
    }
    // The entrance and adjacent casement follow their own wall normals.
    function onWall(u: number, fn: () => void) {
      const [x, z] = facade(u)
      frame(x, z, direction(facade(u - 0.067), facade(u + 0.067)), fn)
    }
    onWall(0.51, () => {
      box(0, y + 1.16, -0.08, 1.28, 2.34, 0.33, indigo)
      piece(
        planeShape,
        0,
        y + 1.125,
        0.092,
        1.137,
        2.25,
        1,
        night ? '#aa9d8d' : '#ffffff',
        'joinery',
        0.494,
        1,
        0.503,
      )
      box(0.416, y + 1, 0.103, 0.092, 0.256, 0.036, bronze, 'metal')
      box(0.355, y + 1.025, 0.156, 0.19, 0.038, 0.048, '#d8bc8e', 'metal')
      box(0, y + 0.036, 0.12, 1.35, 0.068, 0.38, '#b47e60')
    })
    onWall(0.51 - 1.48 / c.span, () => windowBay(1.84, 1.17, base))
    onWall(0.51 + 0.91 / c.span, () => lamp(0, base + 2.51, 0.036, 1.24))
    // Dry courts keep the continuous paving, without coping, water or
    // the poolside accessories used in the other garden-side courtyards.
    if (c.dryRoom === undefined) plunge(c, y, courtSide)
    const [dx, dz] = facade(0.51)
    const face = direction(facade(0.43), facade(0.58))
    frame(dx, dz, face, () => {
      shadow(0, 0.06, c.span, 1.94, y + 0.012)
      if (night) piece(groundShape, 0.6, y + 0.024, 0.33, 3.62, 1, 2.67, '#fff', 'glow')
    })
    for (const side of [-1, 1]) {
      const path = halfWall(side)
      gardenWall(base, path, (t) => jambHeight + (dividerHeight - jambHeight) * t * t * (3 - 2 * t))
      const [x, z] = path[2]
      const tangent = direction(path[1], path[3]) + (side < 0 ? PI : 0)
      frame(x, z, tangent, () => {
        lamp(0, y + 1.41, 0.165, 0.92)
        if (gardenSide)
          frame(0, -0.145, PI, () => {
            piece(gateShape, 0, y + 0.69, 0.008, 0.65, 0.526, 1, lime)
            piece(gateShape, 0, y + 0.735, 0.014, 0.49, 0.44, 1, '#ae9275')
            box(0, y + 0.725, 0.056, 0.72, 0.085, 0.29, lime)
            cyl(0, y + 0.873, 0.117, 0.105, 0.22, '#c79068', 8)
            foliage(0, y + 0.964, 0.121, 0.112)
          })
      })
    }
    frame(...gate, yaw, () => {
      if (night) {
        piece(groundShape, 0, base + 0.045, 1.05, 4.7, 1, 2.38, '#fff', 'glow')
        piece(groundShape, 0, y + 0.02, -0.22, 3.5, 1, 1.87, '#fff', 'glow')
      }
      const gateBlue = '#154ab4'
      for (const side of [-1, 1]) {
        // Jambs seat the arched blue gate in the curved stonework.
        const height = patioHeight + jambHeight
        box(side * 0.631, base + height / 2, 0, 0.098, height, 0.318, '#cfbca6', 'stone')
        box(side * 0.631, y + jambHeight - 0.01, 0, 0.147, 0.068, 0.355, cream)
      }
      piece(gateShape, 0, y, 0, 1, 1, 1, gateBlue)
      piece(gateRim, 0, y + 1.22, 0.012, 1, 1, 1, indigo, 'metal')
      frame(0, -0.05, PI, () => piece(gateShape, 0, y, 0, 1, 1, 1, gateBlue))
      for (let j = -4; j <= 4; j++) {
        const h = 1.168 + Math.sqrt(0.36 - (j * 0.131) ** 2)
        box(j * 0.131, y + h / 2, -0.024, 0.012, h, 0.069, '#103577')
      }
      for (const h of [0.28, 1.21]) {
        box(0, y + h, -0.025, 1.18, 0.056, 0.146, indigo, 'metal')
        for (const x of [-0.51, 0.51]) box(x, y + h, 0.056, 0.042, 0.041, 0.022, '#cead70', 'metal')
      }
      box(0, y + 1.46, 0.036, 0.109, 0.14, 0.075, ink, 'metal')
      // The first tread starts flush at the gate. Each pale lip projects
      // only down the flight, leaving the patio and tread surfaces disjoint.
      const going = 0.294
      const cap = 0.036
      for (let j = 0; j < gateSteps; j++) {
        const h = patioHeight * (1 - j / gateSteps) - cap
        const z = (j + 0.5) * going
        const w = 1.4 + 0.04 * j
        box(0, base + h / 2, z, w, h, going, gateBlue)
        box(0, base + h + cap / 2, z + 0.009, w + 0.04, cap, going + 0.018, lime, 'paving')
      }
      shadow(0, 0.71, 2.03, 1.02, base + 0.012)
      // Keep the narrow spa-side drive clear along the dry courts.
      if (gardenSide || c.dryRoom === undefined) {
        const x = 1.7
        shadow(x, 0.82, 1.68, 1.5, base + 0.017)
        cyl(x, base + 0.315, 0.85, 0.465, 0.63, lime, 14)
        cyl(x, base + 0.626, 0.85, 0.423, 0.025, bronze, 14)
        foliage(x, base + 0.626, 0.85, 0.536)
      }
      shadow(0, 0, width, 2.22, base + 0.018)
    })
  }

  cottageBlocks.forEach((spec, block) =>
    site(...origin, 0, () => {
      const { plan, balconies, windows, vents, well } = spec
      const curve = curves(spec)
      const along = (t: number, draw: () => void) => {
        const { x, z, yaw } = curve.station(t)
        frame(x, z, yaw, draw)
      }
      // The tapered spa end drops a storey. Read the top of the roof slab
      // independently from the upstand, the parapet and its thin stone cap.
      const roofLevel = block === 3 ? 8.42 : block === 2 ? 9.68 : 10.02
      // Flush, inset garden doors in the higher gallery. The garden is
      // level with this row of courts along the back of the buildings.
      const rearStart = spec.rear[0][0], rearEnd = spec.rear.at(-1)![0]
      const atRear = (t: number) => t >= rearStart - 0.1 && t <= rearEnd + 0.1
      const facade = (t: number) => atRear(t) ? -0.39 : 0.11
      const wave = (t: number) => 0.18 * sin(t * tau) + 0.09 * sin((t * tau * 3) / plan.length)
      const sill = (t: number) => 4.46 + wave(t) * 0.85
      const lintel = (t: number) => 6.29 + wave(t)
      const soffit = (t: number) => 3.29 + wave(t)
      const recess = (t: number) => {
        if (atRear(t)) return -0.39
        const bay = balconies.find(([a, b]) => a <= t && t <= b)
        return bay ? 0.084 - 1.614 * Math.min(1, (t - bay[0]) * 6, (bay[1] - t) * 6) : 0.084
      }
      const opening = well
        ? { x: (397 - origin[0]) * metre, z: (1109 - origin[1]) * metre, r: 1.91 }
        : undefined
      const lower = curve.strip(0, soffit, -0.39)
      const shade = Array.from({ length: lower.attributes.position.count }, (_, i) =>
        i % 2 ? 0.86 : 0.55,
      )
      lower.setAttribute('occlusion', new T.Float32BufferAttribute(shade, 1))
      surface(lower, base, '#e3ddce')
      curvedShadow(curve, base + 0.022, 0.395, true)
      surface(curve.strip(soffit, soffit, -0.39, 0.29), base, cream)
      surface(curve.strip(soffit, sill, 0.29, facade), base)
      surface(curve.strip(sill, sill, facade, recess), base, cream)
      // Recessed loggias are open to the sky only on one side. Bake their
      // depth shading into the same facade buffer, including on overcast faces.
      const loggia = curve.strip(sill, lintel, recess)
      const occlusion = Array.from({ length: (curve.count + 1) * 2 }, (_, i) => {
        const depth = 0.084 - recess((Math.floor(i / 2) % curve.count) / curve.steps)
        return 1 - depth * (i % 2 ? 0.45 : 0.31)
      })
      loggia.setAttribute('occlusion', new T.Float32BufferAttribute(occlusion, 1))
      surface(loggia, base)
      surface(curve.strip(lintel, lintel, recess, facade), base, cream)
      const roofY = base + roofLevel
      const overDoor = gardenLevel - base + 3.05
      surface(curve.strip(lintel, overDoor, facade, facade), base)
      surface(curve.strip(overDoor, overDoor, facade, 0.11), base, cream)
      surface(curve.strip(overDoor, roofLevel + 0.36, 0.11, 0), base)
      surface(curve.strip(0.36, 0.38, 0, 0.055), roofY, cream)
      surface(curve.strip(0.38, 0.46, 0.055), roofY)
      surface(curve.strip(0.46, 0.46, 0.055, -0.245), roofY)
      surface(curve.strip(0.46, 0, -0.245, -0.2), roofY, cream)
      surface(curve.slab(opening), roofY, '#f5ede1', 'roof')
      curvedShadow(curve, roofY + 0.022, 0.2)
      if (opening) {
        // Match the 24 segments of the circular roof cutout exactly. The
        // lightwell is open all the way down to the shaded terrace floor.
        const well = outline(
          Array.from({ length: 24 }, (_, j) => [
            origin[0] + (opening.x - opening.r * sin((j * PI) / 12)) / metre,
            origin[1] + (opening.z + opening.r * cos((j * PI) / 12)) / metre,
          ]),
          origin,
          1,
        )
        const shaft = well.strip(0, roofLevel + 0.29)
        const shade = Array.from({ length: shaft.attributes.position.count }, (_, i) =>
          i % 2 ? 0.68 : 0.064,
        )
        shaft.setAttribute('occlusion', new T.Float32BufferAttribute(shade, 1))
        surface(shaft, base, '#c9cbc0')
        surface(well.strip(0.29, 0.29, 0, -0.205), roofY)
        surface(well.strip(0.29, 0, -0.205), roofY, cream)
        shadow(opening.x, opening.z, 6.9, 6.9, base + 0.06)
        frame(opening.x, opening.z, 0, () => footing(opening.r + 0.2, roofY + 0.022, 0.75))
      }
      // Each bank of condensers follows its own section of the roof. Low
      // pads and the connecting service run sit inside the curved parapet.
      const banks = vents.length > 2 ? [vents.slice(0, 2), vents.slice(2)] : [vents]
      for (const bank of banks) {
        const a = bank[0],
          b = bank.at(-1)!
        const [x, z] = between(a, b, 0.5)
        const yaw = bank.length > 1 ? direction(a, b) : -0.42
        const span = Math.hypot(a[0] - b[0], a[1] - b[1]) * metre
        frame((x - origin[0]) * metre, (z - origin[1]) * metre, yaw, () => {
          box(0, roofY + 0.04, 0, span + 2.2, 0.08, 1.94, '#c6bda9', 'roof')
          if (span) box(0, roofY + 0.15, -0.83, span, 0.1, 0.135, '#888b85', 'metal')
          for (let i = 0; i < bank.length; i++)
            roofUnit(span * (i / Math.max(1, bank.length - 1) - 0.5), roofY + 0.08, 0)
        })
      }
      // Flat rectangular panes used to pass through the wall on the tighter
      // turns. Use the same back curve and wave as the balcony opening, with
      // one pane texture across its full width and jambs on both returns.
      const glazing = curve.strip(sill, lintel, (t) => recess(t) + 0.032)
      const { position, uv } = glazing.attributes
      const panes: number[] = []
      for (const [a, b] of balconies) {
        const first = Math.ceil((a + 1 / 6) * curve.steps)
        const last = Math.floor((b - 1 / 6) * curve.steps)
        const mid = Math.round((first + last) / 2)
        const offset = (block + Math.round(a)) % 4
        for (let j = first; j <= last; j++) {
          const i = j * 2
          const u = offset * 0.25 + 0.002 + (0.246 * (j - first)) / (last - first)
          uv.setXY(i, u, 0)
          uv.setXY(i + 1, u, 1)
          if (j < last) panes.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
          if (j === first || j === mid || j === last) {
            const lo = position.getY(i),
              hi = position.getY(i + 1)
            along(j / curve.steps, () =>
              box(0, base + (lo + hi) / 2, -1.475, 0.065, hi - lo, 0.1, indigo, 'metal'),
            )
          }
        }
        along(last / curve.steps, () => lamp(-0.08, base + 5.97, -1.38, 1.74))
        along((first + 1) / curve.steps, () => {
          const floor = base + sill((first + 1) / curve.steps)
          cyl(0, floor + 0.15, -0.46, 0.212, 0.33, cream, 10)
          foliage(0, floor + 0.29, -0.46, 0.228)
        })
      }
      glazing.setIndex(panes)
      surface(glazing, base, night ? '#e4cfaa' : '#aec0c8', 'pane')
      windows.forEach((t, i) =>
        along(t, () => {
          if (atRear(t) || atRear(t + plan.length)) return
          if (block !== 3)
            frame(0, 0.075, 0, () => windowBay(roofLevel - 1.72, i % 3 === 0 ? 1.1 : 1.47))
          if (t < rearStart - 0.3 && !balconies.some(([a, b]) => t > a - 0.28 && t < b + 0.28) && i % 2 === 0)
            frame(0, 0.092, 0, () => windowBay(5.31, 1.21))
        }),
      )
      for (const side of ['front', 'rear'] as const) {
        row(curve, spec[side]).forEach((c, i) => courtyard(c, side, i === 0))
      }
      // Small glazed drops in triangular groups on the flowing plaster bands.
      const dropShape = new T.Shape()
      dropShape.moveTo(0, -0.17)
      dropShape.bezierCurveTo(-0.044, -0.12, -0.192, 0.149, 0, 0.16)
      dropShape.bezierCurveTo(0.192, 0.149, 0.044, -0.12, 0, -0.17)
      const drop = new T.ShapeGeometry(dropShape, 5)
      for (const t of [balconies[0][0] - 0.25, ...balconies.map(([, b]) => b + 0.25)]) {
        for (const h of [4.17, 6.98]) {
          for (const j of [-1, 0, 1]) {
            const k = t + j * 0.096
            along(k, () => {
              const scale = j === 0 ? 1 : 0.55
              piece(
                drop,
                0,
                base + h - (j ? 0.235 : 0),
                h < 5 ? 0.215 : 0.112,
                scale,
                scale,
                1,
                cobalt,
                'metal',
              )
            })
          }
        }
      }
    }),
  )

  // The spa faces the lower walk. Its canopy curls around a single green
  // return extending to the bend below the cottage road.
  site(...spaOrigin, 0, () => {
    const garden = outline(spaGarden, spaOrigin)
    surface(garden.slab(), 0.034, '#617f4e', 'turf')
    surface(garden.strip(-0.04, 0.071, 0.14), 0, '#b0a68b', 'stone')
    surface(garden.strip(0.071, 0.071, 0.14, 0), 0, '#ede2c8')
    for (const bed of spaPoolBeds) {
      const curve = new T.CatmullRomCurve3(bed.map(([x, y]) =>
        new T.Vector3((x - spaOrigin[0]) * metre, 0, (y - spaOrigin[1]) * metre),
      ))
      const edge = curve.getPoints((bed.length - 1) * 6).map(({ x, z }): Point => [x, z])
      surface(ribbon(edge, 1.5, -0.04, 0.09), 0, '#d4c8b1', 'stone')
      surface(ribbon(edge, 1.24, 0.09, 0.11), 0, '#384e32', 'turf')
    }

    const pavilion = outline(spaRoof, spaOrigin)
    const canopy = outline(spaCanopy, spaOrigin)
    const top = spaRoofHeight
    const eave = spaCanopyHeight
    const soffitHeight = eave - 0.32
    surface(canopy.slab(), 0.016, '#e2d8ca', 'paving')
    shadow(0, 0, 24, 35, 0.036)
    surface(pavilion.strip(-0.1, top), 0, '#ffffff')
    surface(pavilion.strip(0, 0.34, 0.06), 0, roof, 'stone')
    surface(pavilion.slab(), top - 0.17, '#fffef6')
    for (const [u, v] of spaRoofMarks)
      box((u - spaOrigin[0]) * metre, top - 0.172, (v - spaOrigin[1]) * metre,
        0.34, 0.036, 0.34, '#726f66', 'metal')
    curvedShadow(pavilion, top - 0.15, 0.22)
    surface(pavilion.strip(top, top, 0.055, -0.22), 0)
    surface(pavilion.strip(top - 0.09, top, 0.055), 0)
    surface(pavilion.strip(top, top - 0.17, -0.22), 0)

    // Two tall windows face the pool and a smaller one turns towards Block A.
    for (const [t, width, height] of [[1.5, 0.56, 1.7], [1.83, 0.56, 1.7], [4.5, 0.43, 1.1]]) {
      const { x, z, yaw } = pavilion.station(t)
      const y = (eave + top) / 2
      frame(x, z, yaw, () => {
        box(0, y, 0, width + 0.09, height + 0.09, 0.11, '#203049', 'metal')
        piece(planeShape, 0, y, 0.058, width, height, 1,
          night ? '#b29270' : '#35465b', 'pane', 0.12, 1, 0.05)
        box(0, y - height / 2, 0.05, width + 0.14, 0.055, 0.16, lime)
      })
    }

    // Set narrow glazing spans into the rounded wall. Keep the doorway
    // level, and omit the bay entirely where the wall faces the terrace.
    for (const [t, width] of [
      [1, 1.92], [doorStation, 2.64], [3.67, 1.68], [4.5, 1.45],
      [5.33, 1.26], [7.67, 1.33], [9.17, 1.06], [12, 1.29], [13, 1.04],
    ]) {
      const { x, z, yaw } = pavilion.station(t)
      const door = t === doorStation
      frame(x, z, yaw, () => {
        const base = door ? 0.02 : 0.51
        const h = 3.56 - base
        const y = base + h / 2
        box(0, y, 0.035, width + 0.15, h + 0.09, 0.24, indigo, 'metal')
        glass(0, y, 0.163, width, h)
        for (const s of [-1, 0, 1]) {
          box(s * width * 0.5, y, 0.18, 0.059, h, 0.061, skyTrim, 'metal')
          if (door && s) box(s * 0.12, 1.21, 0.25, 0.042, 0.73, 0.07, cove, 'metal')
        }
        box(0, 2.79, 0.18, width, 0.073, 0.06, skyTrim, 'metal')
        if (!door) box(0, base, 0.144, width + 0.25, 0.11, 0.28, lime)
      })
    }

    // A closed soffit, narrow shadow line and pale cap trace the overhang.
    // Reverse the slab winding so the underside is visible at walking height.
    const soffit = canopy.slab()
    const faces = soffit.index!.array
    for (let i = 0; i < faces.length; i += 3) {
      const first = faces[i]
      faces[i] = faces[i + 2]
      faces[i + 2] = first
    }
    soffit.computeVertexNormals()
    surface(soffit, soffitHeight, '#f5e8d8')
    surface(canopy.strip(soffitHeight, eave), 0, '#b57f61')
    surface(canopy.strip(soffitHeight + 0.04, soffitHeight + 0.09, 0.025), 0, '#8a513c', 'metal')
    surface(canopy.strip(eave - 0.055, eave + 0.01, 0.036), 0, '#e6c1a1')
    surface(canopy.slab(), eave, '#d7a582')
    const joint = new T.CatmullRomCurve3(spaSeam.map(([u, v]) =>
      new T.Vector3((u - spaOrigin[0]) * metre, 0, (v - spaOrigin[1]) * metre)))
    surface(ribbon(joint.getPoints(40).map(({ x, z }) => [x, z]), 0.23, eave - 0.01, eave + 0.02), 0, '#ffefd3')
    for (const t of columnStations) {
      const { x, z, yaw } = canopy.station(t)
      frame(x, z, yaw, () => {
        post(0, -columnInset, soffitHeight, 0.16)
        cyl(0, soffitHeight - 0.035, -1.09, 0.13, 0.09, fixture, 10, 'light')
        if (night) piece(groundShape, 0, 0.05, -1.09, 4.2, 1, 4.2, '#ffead2', 'glow')
      })
    }
  })

  // Level 0 at the highway. Positive Z faces the street, with the security
  // booth on the left of the inbound lane. Scale inferred from the street views.
  site(556, 235, entranceYaw, () => {
    const y = entranceLevel
    const iron = '#323a37'
    const cap = new T.ConeGeometry(1, 1, 6)
    function lantern(x: number, h: number, z: number) {
      cyl(x, h, z, 0.092, 0.22, night ? fixture : '#deddd2', 6, 'light')
      cyl(x, h - 0.115, z, 0.1, 0.035, iron, 6, 'metal')
      piece(cap, x, h + 0.16, z, 0.14, 0.12, 0.14, iron, 'metal')
      for (const s of [-1, 1])
        box(x + s * 0.078, h, z + 0.046, 0.017, 0.225, 0.017, iron, 'metal')
      if (night) wall(x, h, z + 0.11, 1.45, 1.45, lime, 'glow')
    }

    frame(-5.15, 0.6, 0, () => {
      box(0, y + 1.68, 0, 3.44, 3.56, 3.2)
      box(0, y + 3.47, 0, 3.48, 0.05, 3.24)
      box(0, y + 3.5, 0, 3.15, 0.025, 2.91, roof, 'roof')
      wall(0, y + 3.19, 1.606, 3.43, 0.53, lime, 'sign')
      box(0, y + 1.31, 1.61, 1.36, 0.96, 0.05, ink, 'metal')
      glass(0, y + 1.31, 1.642, 1.25, 0.86)
      box(0, y + 0.82, 1.68, 1.44, 0.08, 0.21, cream)
      box(1.32, y + 1.33, 1.62, 0.53, 0.22, 0.036, indigo, 'metal')
      box(-0.26, y + 2.53, 1.69, 0.065, 0.065, 0.2, iron, 'metal')
      lantern(-0.26, y + 2.38, 1.78)
      frame(0, 0, PI / 2, () => {
        wall(0, y + 3.19, 1.726, 3.18, 0.53, lime, 'sign')
        box(-0.61, y + 1.05, 1.77, 1.14, 2.1, 0.13, cream)
        box(-0.61, y + 1.02, 1.84, 0.98, 2.04, 0.04, lime)
        box(-0.25, y + 0.96, 1.89, 0.04, 0.21, 0.06, iron, 'metal')
        box(-0.61, y + 2.53, 1.81, 0.065, 0.065, 0.2, iron, 'metal')
        lantern(-0.61, y + 2.38, 1.9)
      })
      parapetShadow(0, y + 0.02, 0, 3.44, 3.2)
    })
    box(5.14, y + 0.67, 0, 3.48, 1.54, 0.53, '#cfc6b4', 'stone')
    box(5.14, y + 1.53, 0, 3.52, 0.21, 0.58)
    box(6.66, y + 0.67, 1.72, 0.4, 1.54, 2.92, '#cfc6b4', 'stone')
    box(6.66, y + 1.53, 1.73, 0.44, 0.21, 2.91)
    box(-6.77, y + 0.79, 4.15, 0.19, 1.68, 3.91)
    box(-6.77, y + 0.88, 6.09, 0.32, 1.84, 0.35)

    // Retracted iron leaves and the separate striped boom behind the opening.
    for (const [a, b, bars] of [[-3.45, -2.64, 5], [1.59, 3.44, 12]]) {
      for (const h of [0.1, 1.39, 1.55])
        box((a + b) / 2, y + h, 0, b - a, 0.046, 0.052, iron, 'metal')
      for (let i = 0; i <= bars; i++) {
        const w = i === 0 || i === bars ? 0.053 : 0.027
        box(a + ((b - a) * i) / bars, y + 0.83, 0, w, 1.49, w, iron, 'metal')
      }
    }
    box(-2.43, y + 0.47, -0.33, 0.3, 0.94, 0.34, '#e4ba61', 'metal')
    box(-2.43, y + 0.06, -0.33, 0.34, 0.13, 0.37, iron, 'metal')
    box(-2.43, y + 0.96, -0.33, 0.32, 0.08, 0.35, lime, 'metal')
    box(-0.61, y + 0.9, -0.13, 3.76, 0.096, 0.07, lime, 'metal')
    for (let i = 0; i < 8; i++)
      box(-2.12 + i * 0.46, y + 0.9, -0.13, 0.21, 0.066, 0.075, '#b03e38', 'metal')

    // A pleated, split fan at the end of a narrow stem. Bake both faces into
    // the same shadow-casting batch as the garden gate leaves.
    const fan = new T.BufferGeometry()
    const pos = [-0.014, 0, 0, 0.014, 0, 0, -0.018, 0.52, 0.31, 0.018, 0.52, 0.31]
    const shade = [0.18, 0.18, 0.32, 0.32]
    const indices = [0, 1, 2, 1, 3, 2]
    for (let i = -8; i <= 8; i++) {
      const n = shade.length
      for (const a of [-1, 0, 1]) {
        const r = a === 0 ? 0.56 + 0.045 * sin(i * 7) : 0.34
        const theta = (i + a * 0.5) * 0.137
        pos.push(sin(theta) * r, 0.52 + cos(theta) * r, 0.31 + r * 0.36 + (a ? 0 : 0.08))
        shade.push(a ? 0.47 : 1)
      }
      const base = i < 0 ? 2 : 3
      indices.push(base, n + 1, n, base, n + 2, n + 1)
    }
    fan.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    const uv = shade.flatMap((_, i) => [pos[3 * i], pos[3 * i + 1]])
    fan.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    fan.setAttribute('occlusion', new T.Float32BufferAttribute(shade, 1))
    fan.setIndex(indices)
    fan.computeVertexNormals()
    fan.setIndex(indices.concat([...indices].reverse()))

    function borderGrass(x: number, z: number, height: number) {
      for (let i = 0; i < 13; i++) {
        const yaw = 2.4 * i + (x + z) * 9
        frame(x + sin(yaw) * 0.14, z, yaw, () =>
          piece(blade, 0, y + 0.13, 0, 0.23, height * (1 + sin(yaw) * 0.3), 0.42,
            i % 2 ? '#a6b465' : '#75883e', 'turf'),
        )
      }
    }
    const hook = new T.TorusGeometry(0.11, 0.018, 4, 8, PI)
    for (const side of [-1, 1]) {
      const rear = side < 0 ? 2.2 : 0.27
      const curb: Point[] = [[3.43 * side, rear]]
      for (let j = 0; j <= 8; j++) {
        const a = j * PI / 16
        curb.push([side * (4.18 - 0.75 * cos(a)), 5.5 + 0.75 * sin(a)])
      }
      curb.push([6.58 * side, 6.25], [6.73 * side, 6.19], [6.8 * side, 6.05], [6.8 * side, rear])
      surface(flagstones(curb), y + 0.15, '#57533d', 'turf')
      surface(ribbon(curb, 0.18, -0.05, 0.21), y, cream, 'paving')
      for (const x of [4.83, 6.03])
        box(x * side, y + 0.11, 6.34, 0.085, 0.08, 0.025, night ? fixture : iron, 'light')
      for (let z = 4.88; z > rear; z -= 1.4)
        box(3.34 * side, y + 0.11, z, 0.025, 0.08, 0.085, night ? fixture : iron, 'light')

      // Silver fan palms massed toward the street, a low fringe by the drive.
      const palms = [
        [5.73, 5.05, side < 0 ? 2.6 : 1.86],
        [4.68, 5.35, 1.47],
        [5.03, 3.87, 1.93],
        [6.1, 3.32, 1.52],
      ]
      for (const [x, z, scale] of palms) {
        shadow(side * x, z, 2.5, 2.6, y + 0.16)
        for (let i = 0; i < 14; i++) {
          const angle = 2.4 * i + x * side
          const h = scale * (0.48 + i * 0.038 + 0.05 * sin(x + i))
          const w = scale * (1.03 - i * 0.052)
          frame(side * x, z, angle, () =>
            piece(fan, 0, y + 0.14, 0, scale * 0.68, h, w, i % 2 ? '#c4b792' : '#a7b4a6'),
          )
        }
      }
      for (let z = rear + 0.16; z < 5.69; z += 0.16)
        borderGrass(3.87 * side + cos(z * 19) * 0.08, z, 0.38)
      for (let x = 4.26; x < 6.54; x += 0.18)
        borderGrass(x * side, 5.82 + 0.08 * sin(x * 13), 0.17)
      if (side > 0) {
        for (const [x, z, r] of [[5.95, 1.05, 0.97], [5, 1.26, 0.78], [5.67, 2.2, 0.86]])
          piece(topiary, x, y + 0.15, z, r * 0.93, r, r, '#52733e', 'turf')
      }
      const pole = side * 3.96
      cyl(pole, y + 1.24, 5.61, 0.038, 2.2, iron, 8, 'metal')
      cyl(pole, y + 0.27, 5.61, 0.092, 0.26, iron, 8, 'metal')
      piece(hook, pole - side * 0.11, y + 2.33, 5.61, 1, 1, 1, iron, 'metal')
      lantern(pole - side * 0.22, y + 2.11, 5.61)
    }
  })

  for (const [name, b] of [...batches, ...middle, ...south]) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute(b.norm, 3))
    geo.setAttribute('color', new T.Uint8BufferAttribute(b.color, 4, true))
    geo.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
    geo.setIndex(b.index)
    const mesh = new T.Mesh(geo, mats[name])
    mesh.name = 'Buildings • ' + name
    mesh.castShadow = mesh.receiveShadow = [
      'plaster',
      'stone',
      'metal',
      'solar',
      'paving',
      'roof',
    ].includes(name)
    if ((name === 'pane' && !night) || name === 'joinery' || name === 'water' || name === 'turf')
      mesh.receiveShadow = true
    if (name === 'glow') mesh.renderOrder = 2
    if (name === 'shade') mesh.renderOrder = -1
    group.add(mesh)
  }
  for (const k of Object.keys(mats) as Surface[]) {
    if (!batches.has(k) && !middle.has(k) && !south.has(k)) {
      mats[k].map?.dispose()
      mats[k].dispose()
    }
  }
  return group
}
