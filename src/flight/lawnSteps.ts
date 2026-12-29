import * as THREE from 'three'
import { world } from './registration.ts'
import {
  flightDepth, lawnCenter, lawnFlights, lawnHalfWidth, lawnLanding,
  lawnLedge, lawnRise, lawnRun, lawnStair, lawnWing,
} from './aravali.ts'

// Curved stone ledges with paired stair openings, per the resort plan.
// Assemble all of the faces in one draw and keep the curves concentric.
export function lawnSteps(map: THREE.Texture | null = null) {
  const positions: number[] = []
  const colors: number[] = []
  const uv: number[] = []
  const stone = new THREE.Color('#fff6ea')
  const tread = new THREE.Color('#fffcf2').multiplyScalar(1.55)
  const seam = new THREE.Color('#d1c6b6')
  const face = new THREE.Color('#b7a996')
  const box = new THREE.BoxGeometry(1, 1, 1, 8, 1, 2).toNonIndexed()
  const wing = new THREE.BoxGeometry(1, 1, 1, 6, 1, 20).toNonIndexed()
  function slab(
    left: number, right: number, from: number, to: number, level: number,
    kind: 'ledge' | 'tread' | 'wing' = 'ledge',
  ) {
    const rounded = kind === 'wing'
    const { position, normal } = (rounded ? wing : box).attributes
    for (let i = 0; i < position.count; i++) {
      // Sample the round shoulders more densely near their ends.
      const t = position.getZ(i) + 0.5
      const d = from + (rounded ? (1 - Math.cos(t * Math.PI)) / 2 : t) * (to - from)
      const width = rounded ? lawnWing(d) : 0
      const l = left - (left < 0 ? width : 0)
      const r = right + (right > 0 ? width : 0)
      const x = lawnCenter + l + (position.getX(i) + 0.5) * (r - l)
      const [u, v] = world(lawnStair(x, d))
      positions.push(u, position.getY(i) > 0 ? level : -0.04, v)
      uv.push((x - lawnCenter) / 24, d / 16 + position.getY(i) / 4)
      // A contact shadow at the back of each tread keeps the two runs
      // legible even looking straight down, when the risers disappear.
      const top = kind === 'tread' ? (t === 0 ? seam : tread) : stone
      const color = normal.getY(i) > 0 ? top : face
      colors.push(color.r, color.g, color.b)
    }
  }
  const runs = [[-lawnHalfWidth, -lawnLedge], [lawnLedge, lawnHalfWidth]]
  // Only the lower ledge has wings. From above, the upper end remains
  // narrow and the two stair mouths open out around the central terrace.
  for (const edge of [-lawnHalfWidth, lawnHalfWidth]) {
    slab(edge, edge, lawnLanding, lawnRun, lawnRise / 2, 'wing')
  }
  for (const [index, start] of lawnFlights.entries()) {
    const h = lawnRise * (1 - index / 2)
    const end = start + flightDepth
    const ledge = index === 0 ? 0 : lawnLanding
    slab(-lawnLedge, lawnLedge, ledge, end, h)
    for (const [left, right] of runs) {
      slab(left, right, ledge, start, h)
      for (let i = 0; i < 5; i++) {
        const d = start + i * flightDepth / 5
        slab(left, right, d, d + flightDepth / 5, h - i * lawnRise / 10, 'tread')
      }
    }
  }
  box.dispose()
  wing.dispose()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map, vertexColors: true }))
  mesh.name = 'Aravali Lawn · spa entrance'
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
