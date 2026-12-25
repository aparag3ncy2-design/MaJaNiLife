import * as T from 'three'

// Local coordinates start at the water surface. A raised central spray is
// surrounded by eight lower jets. Their droplets follow gravity, then send
// smaller splashes and ripples out from each landing point.
export function fountainSpray(radius: number, night: boolean) {
  const group = new T.Group()
  group.name = 'Entrance fountain'
  const outerCount = 8, centreCount = 7
  const perJet = 23, perSplash = 10
  const water = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.79, depthWrite: false }),
    outerCount * (perJet + perSplash) + centreCount * perJet,
  )
  const rings = new T.InstancedMesh(
    new T.RingGeometry(0.94, 1, 28).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
    (outerCount + 1) * 2,
  )
  for (const mesh of [water, rings]) {
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), radius + 1)
    group.add(mesh)
  }

  const up = new T.Vector3(0, 1, 0)
  const position = new T.Vector3(), velocity = new T.Vector3(), scale = new T.Vector3()
  const orientation = new T.Quaternion(), matrix = new T.Matrix4()
  const tint = new T.Color(), white = new T.Color(0xffffff)
  // Stable variations give each filament its own width, trajectory and glints.
  const particles = Array.from({ length: water.count }, (_, i) => {
    const noise = Math.sin(i * 154.37 + 15)
    tint.set(night ? '#70ddff' : '#88d7f4').lerp(white, 0.5 + 0.45 * noise)
    water.setColorAt(i, tint)
    return { noise, cross: Math.cos(i * 87.13), size: 0.022 + 0.009 * noise }
  })
  const jets = Array.from({ length: centreCount + outerCount }, (_, i) => {
    const centre = i >= outerCount
    const angle = (2 * Math.PI * i) / (centre ? centreCount : outerCount)
    const reach = radius * (centre ? 0.14 : 0.71)
    const height = centre ? 1.98 + 0.28 * Math.cos(2.3 * i) : 0.97
    const duration = Math.sqrt((8 * height) / 9.81)
    return { x: Math.cos(angle) * reach, z: Math.sin(angle) * reach, height, duration, centre }
  })
  const glow = new T.Color(night ? '#75dfff' : '#b7efff')
  function ripple(j: number, x: number, z: number, t: number, reach: number) {
    const r = 0.08 + t * reach
    rings.setMatrixAt(j, matrix.makeScale(r, 1, r).setPosition(x, 0.015, z))
    rings.setColorAt(j, tint.copy(glow).multiplyScalar(0.65 * (1 - t)))
  }

  // Use the same clock as the swimming pool. No timers, additional frame
  // requests or per-frame objects, including on the offscreen renderer.
  function update(time: number) {
    let index = 0
    for (let i = 0; i < jets.length; i++) {
      const { x, z, height, duration, centre } = jets[i]
      const count = centre ? perJet : perJet + perSplash
      for (let k = 0; k < count; k++, index++) {
        const { noise, cross, size } = particles[index]
        const splash = k >= perJet
        const t = splash
          ? (time / 0.36 + (k - perJet) / perSplash + i * 0.38) % 1
          : (time / duration + k / perJet + i * 0.31) % 1
        const spread = splash ? 0.34 * t : (centre ? 0.2 : 0.09) * t * t
        const h = splash ? 0.14 + noise * 0.07 : height
        const d = splash ? 1 : t
        position.set(x * d + noise * spread, 4 * h * t * (1 - t), z * d + cross * spread)
        velocity.set(splash ? 0.34 * noise : x, 4 * h * (1 - 2 * t), splash ? 0.34 * cross : z)
        const length = splash ? size * 1.4 : size + velocity.length() / perJet * (1 - 0.76 * t)
        orientation.setFromUnitVectors(up, velocity.normalize())
        water.setMatrixAt(index, matrix.compose(position, orientation, scale.set(size, length, size)))
      }
      if (i <= outerCount) {
        const t = (time / 1.22 + i * 0.32) % 1
        ripple(i * 2, centre ? 0 : x, centre ? 0 : z, t, centre ? 1.4 : 0.68)
        ripple(i * 2 + 1, centre ? 0 : x, centre ? 0 : z, (t + 0.5) % 1, centre ? 1.4 : 0.68)
      }
    }
    water.instanceMatrix.needsUpdate = true
    rings.instanceMatrix.needsUpdate = true
    rings.instanceColor!.needsUpdate = true
  }
  return { group, update }
}
