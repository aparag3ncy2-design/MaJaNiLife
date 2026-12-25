import * as THREE from 'three'
import { world } from './registration.ts'
import { flightDepth, lawnFlights, lawnRise, lawnRun, lawnStair } from './aravali.ts'

// Curved stone ledges with paired stair openings, per the resort plan.
// Assemble all of the faces in one draw and keep the curves concentric.
export function lawnSteps(map: THREE.Texture | null = null) {
  const positions: number[] = []
  const colors: number[] = []
  const uv: number[] = []
  const stone = new THREE.Color('#fff6ea')
  const tread = new THREE.Color('#fffcf2').multiplyScalar(1.55)
  const face = new THREE.Color('#b7a996')
  const box = new THREE.BoxGeometry(1, 1, 1, 8, 1, 5).toNonIndexed()
  const { position, normal } = box.attributes
  function slab(left: number, right: number, from: number, to: number, level: number, stair = false) {
    for (let i = 0; i < position.count; i++) {
      const d = from + (position.getZ(i) + 0.5) * (to - from)
      const taper = 7 * (1 - Math.sqrt(Math.max(0, 1 - (d / lawnRun) ** 2)))
      const l = left === 665 ? left + taper : left
      const r = right === 717 ? right - taper : right
      const x = l + (position.getX(i) + 0.5) * (r - l)
      const [u, v] = world(lawnStair(x, d))
      positions.push(u, position.getY(i) > 0 ? level : -0.04, v)
      uv.push((x - 665) / 24, d / 16 + position.getY(i) / 4)
      const color = normal.getY(i) > 0 ? (stair ? tread : stone) : face
      colors.push(color.r, color.g, color.b)
    }
  }
  const runs = [[676, 684], [698, 706]]
  for (const [index, start] of lawnFlights.entries()) {
    const h = lawnRise * (1 - index / 2)
    const end = start + flightDepth
    const ledge = index === 0 ? 0 : lawnFlights[0] + flightDepth
    for (const [left, right] of [[665, 676], [684, 698], [706, 717]]) {
      slab(left, right, ledge, end, h)
    }
    for (const [left, right] of runs) {
      slab(left, right, ledge, start, h)
      for (let i = 0; i < 5; i++) {
        const d = start + i * flightDepth / 5
        slab(left, right, d, d + flightDepth / 5, h - i * lawnRise / 10, true)
      }
    }
  }
  box.dispose()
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
