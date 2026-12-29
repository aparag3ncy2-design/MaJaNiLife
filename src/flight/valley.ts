import { surface as makeSurface, type Painter } from './paint'
import * as T from 'three'
import { meterPerPixel } from '../geo'
import { highwayHeight } from './arrival'
import { release, type Landscape, type LandscapeImage } from './landscape'
import type { SkyFactory } from './renderer'

// Add relief outside the measured property. These ridges are scenic, not an elevation survey.
const smooth = (t: number) =>
  Math.max(0, Math.min(1, t)) ** 2 * (3 - 2 * Math.max(0, Math.min(1, t)))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function hash(a: number, b: number) {
  let n = Math.imul(a, 58687) ^ Math.imul(b, 343291)
  n = Math.imul(n ^ (n >>> 13), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    fx = smooth(x - i),
    fy = smooth(y - j)
  return lerp(
    lerp(hash(i, j), hash(i + 1, j), fx),
    lerp(hash(i, j + 1), hash(i + 1, j + 1), fx),
    fy,
  )
}
export function altitude(x: number, z: number) {
  const r = Math.hypot(Math.max(Math.abs(x) - 147, 0), Math.max(Math.abs(z - 53) - 251, 0))
  // The entire feathered atlas, including its corners, must clear the mesh.
  // Leave a margin for traffic just beyond the edge and the grid spacing.
  const floor = -0.24 + highwayHeight(830 + z / meterPerPixel) * (1 - smooth((r - 55) / 100))
  if (r <= 55) return floor
  const gain = smooth((r - 55) / 90)
  const h =
    noise(9 + x / 380, z / 380) * 165 +
    noise(x / 125, z / 125) * 56 +
    noise(x / 45, z / 45) * 12 +
    noise(x / 14, z / 14) * 4
  return floor + gain * (h * (0.19 + smooth(r / 1040) * 0.94) - 8 - smooth(r / 1610) * 93)
}

// Clip the highway directly out of the same triangles as the hillside.
// An independently sampled strip can dip through ridges or span hollows.
function highwaySurface(ground: T.BufferGeometry) {
  const p = ground.attributes.position
  const faces = ground.index!.array
  const point = (i: number) => new T.Vector3().fromBufferAttribute(p, i)
  const centre = (x: number, z: number) => x + 119.281 + z * 0.45
  const offset = Float32Array.from({ length: p.count }, (_, i) => centre(p.getX(i), p.getZ(i)))
  const positions: number[] = [],
    coordinates: number[] = [],
    triangles: number[] = []
  function clip(polygon: T.Vector3[], side: number) {
    const result: T.Vector3[] = []
    if (polygon.length === 0) return result
    let a = polygon[polygon.length - 1]
    let da = 15.5 - centre(a.x, a.z) * side
    for (const b of polygon) {
      const db = 15.5 - centre(b.x, b.z) * side
      if (da < 0 !== db < 0) result.push(a.clone().lerp(b, da / (da - db)))
      if (db >= 0) result.push(b)
      a = b
      da = db
    }
    return result
  }
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2]
    if (Math.min(offset[a], offset[b], offset[c]) > 15.5) continue
    if (Math.max(offset[a], offset[b], offset[c]) < -15.5) continue
    const polygon = clip(clip([point(a), point(b), point(c)], -1), 1)
    const base = positions.length / 3
    for (const v of polygon) {
      positions.push(v.x, v.y + 0.15, v.z)
      coordinates.push(0.5 + centre(v.x, v.z) / 31, -(v.z + 233.67) / 6.442)
    }
    for (let j = 2; j < polygon.length; j++) triangles.push(base, base + j - 1, base + j)
  }
  const road = new T.BufferGeometry()
  road.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  road.setAttribute('uv', new T.Float32BufferAttribute(coordinates, 2))
  road.setIndex(triangles)
  road.computeVertexNormals()
  return road
}

function terrainTextures(photos: Landscape) {
  const textures = photos.map(() => new T.Texture<LandscapeImage>())
  const upgrades: Array<() => Promise<boolean>> = []
  const ready = Promise.all(
    photos.map(async (photo, i) => {
      const level = await photo
      if (!level) return false
      const tex = textures[i]
      let disposed = false
      tex.flipY = typeof document !== 'undefined'
      tex.image = level.image
      tex.needsUpdate = true
      tex.addEventListener('dispose', () => {
        disposed = true
        release(tex.image)
      })
      const original = level.original
      if (original)
        upgrades.push(async () => {
          const full = await original()
          if (disposed) {
            release(full)
            return false
          }
          release(tex.image)
          tex.image = full
          tex.needsUpdate = true
          return true
        })
      return true
    }),
  ).then((results) => results.every(Boolean))
  return { textures, ready, upgrades }
}

export function environment(
  scene: T.Scene,
  night: boolean,
  gpuSky: SkyFactory | undefined,
  photos: Landscape,
) {
  const {
    textures: [air, scrub, leaves],
    ready,
    upgrades,
  } = terrainTextures(photos)
  air.colorSpace = scrub.colorSpace = T.SRGBColorSpace
  air.wrapS = T.MirroredRepeatWrapping
  scrub.wrapS = scrub.wrapT = T.MirroredRepeatWrapping
  scrub.anisotropy = 4
  // A distant sky dome stays at infinity as the camera moves across the site.
  const sky = new T.Mesh(
    new T.SphereGeometry(5100, 48, 28),
    gpuSky?.(air, scene.fog!.color) ??
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: {
          skyMap: { value: air },
          dusk: { value: Number(night) },
          haze: { value: scene.fog!.color },
        },
        vertexShader: `
      varying vec3 dir;
      void main(){
        dir=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      }`,
        fragmentShader: `
      varying vec3 dir;
      uniform sampler2D skyMap;
      uniform float dusk;
      uniform vec3 haze;
      void main(){
        vec3 v=normalize(dir);
        vec2 uv=vec2(atan(v.x,v.z)/3.14159265+.70,0.123+asin(v.y)*1.93);
        vec3 sky=texture2D(skyMap,uv).rgb;
        float warmth=max(0.,1.-abs(v.y)*4.);
        vec3 twilight=sky*vec3(.19,.23,.38)*(.26+.74*warmth)+vec3(.005,.014,.03);
        float disk=distance(v,normalize(vec3(-300.,210.,82.)));
        sky=mix(sky,vec3(.43,.63,.86),.36);
        sky+=vec3(.6,.27,.082)*exp(-disk*18.)+vec3(.6,.33,.1)*exp(-disk*41.);
        sky=mix(sky,vec3(1.,.976,.83),1.-smoothstep(.020,.022,disk));
        twilight+=vec3(.12,.022,.009)*exp(-disk*11.);
        gl_FragColor=vec4(mix(haze,mix(sky,twilight,dusk),smoothstep(-.013,.038,v.y)),1.);
        #include <colorspace_fragment>
      }`,
      }),
  )
  sky.frustumCulled = false
  // Opaque hills and architecture can reject the sky shader entirely in
  // overhead views. The sky still renders before the transparent passes.
  sky.renderOrder = 2
  scene.add(sky)
  // Build the bent grid directly in its final buffers. Preserve PlaneGeometry's
  // float32 input coordinates and winding for the highway and tree roots.
  const segments = 176
  const stride = segments + 1
  const vertices = stride * stride
  const ground = new T.BufferGeometry()
  const p = new T.Float32BufferAttribute(vertices * 3, 3)
  const uv = new T.Float32BufferAttribute(vertices * 2, 2)
  const shades = new T.Float32BufferAttribute(vertices * 3, 3)
  const faces = new T.Uint16BufferAttribute(segments * segments * 6, 1)
  const axis = Array.from({ length: stride }, (_, i) => {
    const t = Math.fround(i * (2 / segments) - 1)
    return t * (360 + Math.pow(t, 4) * 2920)
  })
  let k = 0
  for (let row = 0; row < stride; row++) {
    const z = axis[row]
    for (let col = 0; col < stride; col++) {
      const x = axis[col]
      const i = row * stride + col
      p.setXYZ(i, x, altitude(x, z), z)
      uv.setXY(i, x / 248 + 0.074 * noise(x / 86, z / 97), z / 248 + 0.082 * noise(z / 79, x / 85))
      const patch = noise(x / 126, z / 106) * 0.48 + noise(x / 34, z / 34) * 0.26
      shades.setXYZ(i, 0.23 + patch, 0.36 + patch, 0.44 + patch)
      if (row === segments || col === segments) continue
      faces.array[k++] = i
      faces.array[k++] = i + stride
      faces.array[k++] = i + 1
      faces.array[k++] = i + stride
      faces.array[k++] = i + stride + 1
      faces.array[k++] = i + 1
    }
  }
  ground.setIndex(faces)
  ground.setAttribute('position', p)
  ground.setAttribute('normal', new T.Float32BufferAttribute(vertices * 3, 3))
  ground.setAttribute('uv', uv)
  ground.setAttribute('color', shades)
  ground.computeVertexNormals()
  const rock = new T.Mesh(ground, new T.MeshLambertMaterial({ map: scrub, vertexColors: true }))
  rock.receiveShadow = true
  scene.add(rock)
  // Extend the highway down the valley beyond the animated traffic.
  const strip = highwaySurface(ground)
  const asphalt = makeSurface(256, 64)
  const lines = asphalt.getContext('2d')!
  lines.fillStyle = '#494948'
  lines.fillRect(0, 0, 256, 64)
  lines.fillStyle = '#e0d9c7'
  for (const x of [14, 114, 139, 239]) lines.fillRect(x, 0, 3, 64)
  for (const x of [64, 190]) lines.fillRect(x, 0, 3, 34)
  lines.fillStyle = '#4e6026'
  lines.fillRect(117, 0, 22, 64)
  const lanes = new T.CanvasTexture(asphalt)
  lanes.wrapT = T.RepeatWrapping
  lanes.anisotropy = 4
  lanes.colorSpace = T.SRGBColorSpace
  scene.add(new T.Mesh(strip, new T.MeshLambertMaterial({ map: lanes })))

  // Build a continuous curved crown for each hillside tree.
  // This keeps a fine, irregular silhouette from the road and directly overhead.
  leaves.colorSpace = T.SRGBColorSpace
  const count = 5250
  const crown = canopyGeometry()
  const foliage = new T.MeshLambertMaterial({
    map: leaves,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: T.DoubleSide,
  })
  // Match roots to the rendered triangle, even on the coarse outer ridges.
  function cell(value: number) {
    let lo = 0,
      hi = stride - 1
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1
      if (p.getX(mid) < value) lo = mid
      else hi = mid
    }
    return lo
  }
  function surfaceHeight(x: number, z: number) {
    // The terrain has identical, increasing X and Z axes.
    const i = cell(x),
      j = cell(z),
      k = i + j * stride
    const u = (x - p.getX(i)) / (p.getX(i + 1) - p.getX(i)),
      v = (z - p.getX(j)) / (p.getX(j + 1) - p.getX(j))
    const b = p.getY(k + 1),
      c = p.getY(k + stride)
    return u + v < 1
      ? p.getY(k) * (1 - u - v) + b * u + c * v
      : p.getY(k + 1 + stride) * (u + v - 1) + b * (1 - v) + c * (1 - u)
  }
  // Cull off-screen patches independently when guests zoom in.
  type Tree = { x: number; z: number; a: number; j: number; h: number }
  const patches: Tree[][] = Array.from({ length: 9 }, () => [])
  const t = new T.Object3D()
  const tint = new T.Color()
  for (let i = 0, j = 0; i < count; j++) {
    const a = hash(2, j) * 6.28318
    const rad = 118 + hash(7, j) ** 1.9 * 486
    const x = rad * Math.cos(a),
      z = rad * Math.sin(a) * 1.36
    if ((Math.abs(x) < 103 && Math.abs(z) < 181) || Math.abs(x + 119 + z * 0.45) < 19) continue
    const col = x < -140 ? 0 : x < 140 ? 1 : 2
    const row = z < -190 ? 0 : z < 190 ? 1 : 2
    const h = (3.1 + hash(11, j) * 7.4) * (0.66 + noise(x / 68, z / 58) * 0.79)
    patches[row * 3 + col].push({ x, z, a, j, h })
    // Darken the uneven ground beneath each crown directly on the hill grid.
    // This works well beyond the bounds of the resort shadow camera.
    const sx = x + 0.72 * h,
      sz = z - 0.2 * h
    const ix = cell(sx),
      iz = cell(sz)
    for (let u = ix - 2; u <= ix + 3; ++u) {
      for (let v = iz - 2; v <= iz + 3; ++v) {
        const dx = (axis[u] - sx) / (1.22 * h),
          dz = (axis[v] - sz) / (0.88 * h)
        if (dx * dx + dz * dz >= 1) continue
        const shade = 1 - 0.82 * (1 - dx * dx - dz * dz)
        const k = u + v * stride
        shades.setXYZ(
          k,
          Math.max(0.066, shades.getX(k) * shade),
          Math.max(0.11, shades.getY(k) * shade),
          Math.max(0.17, shades.getZ(k) * shade),
        )
      }
    }
    i++
  }
  for (const patch of patches) {
    const trees = new T.InstancedMesh(crown, foliage, patch.length)
    patch.forEach(({ x, z, a, j, h }, i) => {
      const warm = hash(71, j)
      const light = 0.58 + hash(31, j) * 0.6
      tint.setRGB(
        (0.31 + 0.42 * warm) * light,
        (0.66 + 0.16 * warm) * light,
        (1.85 - 0.56 * warm) * light,
      )
      const base = surfaceHeight(x, z)
      const width = h * (1.24 + 0.52 * hash(j, 9))
      t.scale.set(width, h * 1.08, width * (0.73 + 0.28 * hash(j, 12)))
      t.position.set(x, base + h * 0.42, z)
      t.rotation.set((hash(82, j) - 0.5) * 0.52, j * 2.4 + a, hash(j, 23) * 0.38 - 0.19, 'YXZ')
      t.updateMatrix()
      trees.setMatrixAt(i, t.matrix)
      trees.setColorAt(i, tint)
    })
    scene.add(trees)
  }
  if (night) {
    const lights = []
    for (let i = 0; i < 1600; i++) {
      const a = hash(3, i) * Math.PI * 2,
        r = 420 + hash(25, i) ** 1.14 * 1210
      const x = r * Math.cos(a),
        z = r * Math.sin(a)
      if (noise(x / 147, z / 147) > 0.52) lights.push(x, altitude(x, z) + 5, z)
    }
    const dots = new T.BufferGeometry()
    dots.setAttribute('position', new T.Float32BufferAttribute(lights, 3))
    dots.setAttribute(
      'normal',
      new T.Float32BufferAttribute(new Float32Array(lights.length).fill(1), 3),
    )
    scene.add(
      new T.Points(
        dots,
        new T.PointsMaterial({ size: 1.8, color: 0xffab67, blending: T.AdditiveBlending }),
      ),
    )
  }
  // Within the seamless terrain atlas, stamp the same shadows under the
  // vegetation before any driveways, lawns or buildings are laid over it.
  function undergrowth(c: Painter) {
    const tile = makeSurface(64, 64)
    const ctx = tile.getContext('2d')!
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, '#070f1ce3')
    grad.addColorStop(0.46, '#0d1822b5')
    grad.addColorStop(1, '#0e192300')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 64, 64)
    c.save()
    c.translate(640, 830)
    c.scale(1 / meterPerPixel, 1 / meterPerPixel)
    for (const patch of patches)
      for (const { x, z, h } of patch) {
        if (Math.abs(x) > 196 || z < -247 || z > 350) continue
        c.drawImage(tile, x - h * 0.85, z - h * 1.19, h * 2.97, h * 1.99)
      }
    c.restore()
  }
  const birds = soaringBirds(scene)
  const mist = ridgeMist(scene, night)
  function updateValley(seconds: number, distance: number) {
    birds(seconds)
    mist(seconds, distance)
  }
  return { updateValley, leaves, ready, upgrades, undergrowth }
}

// Low banks of mist over the outer ridges. The same noise tile is layered at
// different heights, so the wisps separate with perspective during a turn.
function ridgeMist(scene: T.Scene, night: boolean) {
  const size = 192
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size,
      y = (Math.floor(i / size) + 0.5) / size
    const edge = smooth(1 - 4 * ((x - 0.5) ** 2 + (y - 0.5) ** 2))
    const cloud =
      noise(2 + x * 5, 9 + y * 5) * 0.47 +
      noise(17 + x * 11, y * 12) * 0.28 +
      noise(x * 28, y * 28) * 0.15 +
      noise(x * 67, y * 58) * 0.1
    const b = Math.round(156 + 90 * cloud)
    pixels.set([b, b + 3, b + 8, Math.round(255 * edge * smooth((cloud - 0.3) * 2.8))], i * 4)
  }
  const map = new T.DataTexture(pixels, size, size)
  map.colorSpace = T.SRGBColorSpace
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = map.needsUpdate = true
  const material = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    fog: false,
    color: night ? 0x546681 : 0xf2f7ff,
  })
  // Leave the marked grounds and the approach to reception unobstructed.
  const drifts = [
    [79, -176, 58, 181, 154],
    [162, -125, 84, 154, 172],
    [33, -224, 72, 186, 181],
    [220, 12, 78, 260, 153],
    [46, 245, 56, 193, 110],
    [-144, 142, 56, 159, 98],
    [-180, 73, 82, 202, 105],
    [-217, -137, 70, 252, 137],
  ]
  const banks = new T.InstancedMesh(new T.PlaneGeometry(), material, 2 * drifts.length)
  banks.frustumCulled = false
  banks.renderOrder = 3
  scene.add(banks)
  const o = new T.Object3D()
  let last = -1
  return (elapsed: number, distance: number) => {
    // The most distant views fit whole routes. Don't cover the endpoints.
    const mist = smooth((distance - 125) / 137) * (1 - smooth((distance - 340) / 200))
    material.opacity = (night ? 0.17 : 0.34) * mist
    banks.visible = material.opacity > 0.008
    if (!banks.visible || last === elapsed) return
    last = elapsed
    drifts.forEach(([x, z, h, w, d], i) => {
      for (let j = 0; j < 2; j++) {
        const phase = i * 4.2 + j * 0.6 + elapsed * 0.025
        o.position.set(
          x + Math.sin(phase) * 20 + 7 * j,
          h + j * 12,
          z + Math.cos(phase) * 6 - j * 9,
        )
        const angle = i * 0.8 - j * 2.9
        o.rotation.set(-1.54 + Math.cos(angle) * (0.23 + j * 0.06), angle, 0, 'YXZ')
        o.scale.set(w - j * 44, d + j * 11, 1)
        o.updateMatrix()
        banks.setMatrixAt(i * 2 + j, o.matrix)
      }
    })
    banks.instanceMatrix.needsUpdate = true
  }
}

// A few birds circle on a thermal, banking into the turn. One draw call for all wings.
function soaringBirds(scene: T.Scene) {
  const n = 4
  const shape = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array(n * 12 * 3), 3).setUsage(T.DynamicDrawUsage)
  const indices = []
  for (let i = 0; i < n; i++)
    for (const k of [0, 6]) {
      const start = i * 12 + k
      for (const v of [0, 1, 2, 2, 1, 3, 2, 3, 4, 0, 5, 1]) indices.push(start + v)
    }
  shape.setAttribute('position', points)
  shape.setAttribute('normal', new T.BufferAttribute(new Float32Array(points.count * 3).fill(1), 3))
  shape.setIndex(indices)
  const flock = new T.Mesh(shape, new T.MeshBasicMaterial({ color: 0x221b25, side: T.DoubleSide }))
  flock.frustumCulled = false
  scene.add(flock)
  return (seconds: number) => {
    for (let i = 0; i < n; i++) {
      const a = seconds * 0.107 + i * 0.115 - 0.5
      const c = Math.cos(a),
        s = Math.sin(a)
      const r = 82 + 8 * Math.sin(i * 5.17)
      const x = -7 + r * s,
        z = -66 + r * c,
        y = 58 + Math.sin(a * 2 + i) * 5
      const flap =
        0.43 * Math.sin(seconds * 14 + i) * smooth((Math.cos(seconds * 1.2 + i) - 0.36) * 1.7)
      const bank = 0.22 + 0.09 * Math.sin(a * 5 + i)
      let v = i * 12
      for (const side of [-1, 1]) {
        const vertex = (span: number, forward: number, height: number) => {
          points.setXYZ(
            v++,
            x + span * s * side + forward * c,
            y + height + bank * span * side,
            z + span * c * side - forward * s,
          )
        }
        vertex(0, 0.34, 0)
        vertex(0.12, -0.41, 0)
        vertex(0.56, 0.12, 0.16 + flap * 0.35)
        vertex(0.61, -0.15, 0.1 + flap * 0.35)
        vertex(1.13, -0.21, 0.02 + flap)
        vertex(0, -0.33, -0.1)
      }
    }
    points.needsUpdate = true
  }
}

// Separate, outward-facing sprays of leaves give the crown volume even at
// low viewing angles. All five are a single instance and use one photograph.
export function canopyGeometry() {
  const positions: number[] = [],
    uv: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  const axis = new T.Vector3()
  const normal = new T.Vector3()
  const count = 7
  for (let i = 0; i < 5; i++) {
    const top = i === 4,
      yaw = i * 1.58,
      bend = top ? 1.41 : 0.51 + hash(i, 15) * 0.19
    const scale = top ? 0.415 : 0.33 + hash(i, 23) * 0.06
    const rotation = new T.Euler(-bend, yaw, (hash(i, 16) - 0.5) * 1.2, 'YXZ')
    const base = positions.length / 3
    for (let j = -1; j < count; j++) {
      const a = (j * 2 * Math.PI) / count
      const x = j < 0 ? 0 : Math.cos(a),
        y = j < 0 ? 0 : Math.sin(a)
      axis.set(x * scale, y * scale, j < 0 ? 0.09 : 0).applyEuler(rotation)
      axis.x += (top ? 0.041 : 0.233) * Math.sin(yaw)
      axis.y += top ? 0.29 : hash(i, 31) * 0.12 - 0.1
      axis.z += (top ? 0.043 : 0.233) * Math.cos(yaw)
      positions.push(axis.x, axis.y, axis.z)
      normal.copy(axis).normalize()
      normals.push(normal.x, normal.y, normal.z)
      uv.push(0.5 + x * 0.565, 0.5 + y * 0.565)
      if (j >= 0) indices.push(base, base + 1 + j, base + 1 + ((j + 1) % count))
    }
  }
  const surface = new T.BufferGeometry()
  surface.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  surface.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  surface.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  surface.setIndex(indices)
  return surface
}
