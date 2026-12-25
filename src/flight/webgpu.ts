import { BackSide, MeshBasicNodeMaterial, WebGPURenderer } from 'three/webgpu'
import type { Texture } from 'three'
import {
  abs,
  asin,
  atan,
  cameraPosition,
  clamp,
  cos,
  distance,
  dot,
  exp,
  float,
  fract,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import type { SkyFactory } from './renderer'
import type { WaterFactory } from './pool'

// Three Shading Language compiles these expressions to WGSL on the WebGPU backend.
// The view ray keeps the sun fixed on the horizon even during close-range orbits.
function sky(dusk: boolean): SkyFactory {
  return (panorama, haze) => {
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false })
    const v = normalize(positionWorld.sub(cameraPosition))
    const coord = vec2(atan(v.x, v.z).div(Math.PI).add(0.7), asin(v.y).mul(1.93).add(0.123))
    const col = texture(panorama, coord).rgb
    const warmth = max(0, float(1).sub(abs(v.y).mul(4)))
    const r = distance(v, normalize(vec3(-300, 210, 82)))
    const evening = col
      .mul(vec3(0.19, 0.23, 0.38))
      .mul(warmth.mul(0.74).add(0.26))
      .add(vec3(0.005, 0.014, 0.03))
      .add(vec3(0.12, 0.022, 0.009).mul(exp(r.mul(-11))))
    const daylight = mix(col, vec3(0.43, 0.63, 0.86), 0.36)
      .add(vec3(0.6, 0.27, 0.082).mul(exp(r.mul(-18))))
      .add(vec3(0.6, 0.33, 0.1).mul(exp(r.mul(-41))))
    const light = dusk ? evening : mix(vec3(1, 0.976, 0.83), daylight, smoothstep(0.02, 0.022, r))
    m.colorNode = mix(uniform(haze), light, smoothstep(-0.013, 0.038, v.y))
    // Retain a reference for explicit texture disposal when leaving the scene.
    m.map = panorama
    return m
  }
}

// Overlapping capillary waves, caustics and window reflections track both
// the view vector and the simulation clock, including when the tour slows down.
function water(dusk: boolean, bed: Texture) {
  const clock = uniform(0)
  const m = new MeshBasicNodeMaterial({ map: bed })
  const p = positionWorld.xz
  const eye = normalize(cameraPosition.sub(positionWorld))
  // Bend the ripple phase along the basin to avoid long, straight bands.
  const wind = cos(p.x.mul(0.68).sub(p.y.mul(0.91)).add(clock.mul(0.56)))
  const w1 = sin(p.x.mul(4.3).add(p.y.mul(3.2)).add(clock.mul(1.86)).add(wind.mul(2.2)))
  const w2 = cos(p.x.mul(2.1).sub(p.y.mul(5.1)).add(clock.mul(1.23)).add(w1.mul(0.83)))
  const w3 = sin(p.y.mul(9.7).add(p.x.mul(1.7)).sub(clock.mul(1.68)).add(w2))
  const w4 = cos(p.x.mul(7.8).add(p.y.mul(1.68)).sub(clock.mul(2.24)).sub(w1))
  const normal = normalize(vec3(w1.add(w2).add(w4).mul(0.031), 1, w2.sub(w1).add(w3).mul(0.029)))
  const ray = reflect(eye.negate(), normal)
  const fresnel = pow(float(1).sub(clamp(dot(eye, normal), 0, 1)), 3.4)
  const caustic = pow(max(0, float(1).sub(abs(w3.add(w4)))), 9)
  const tint = texture(bed, uv().add(normal.xz.mul(0.038))).rgb.mul(
    caustic.mul(0.31).add(w1.add(w2).mul(0.042)).add(1),
  )
  const d = float(10).sub(p.x).div(max(0.001, ray.x))
  const height = ray.y.mul(d)
  const along = p.y.add(ray.z.mul(d))
  const facade = smoothstep(0, 0.3, height)
    .mul(float(1).sub(smoothstep(14, 16, height)))
    .mul(smoothstep(39, 42, along))
    .mul(float(1).sub(smoothstep(161, 164, along)))
  const windows = fract(vec2(along.div(4.75), height.div(3.75)))
  const lamp = smoothstep(0.24, 0.33, windows.x)
    .mul(float(1).sub(smoothstep(0.61, 0.68, windows.x)))
    .mul(smoothstep(0.11, 0.21, windows.y))
    .mul(float(1).sub(smoothstep(0.69, 0.77, windows.y)))
  const wall = mix(vec3(0.16, 0.21, 0.27), vec3(1.6, 0.79, 0.24), lamp.mul(dusk ? 1 : 0.14))
  const horizon = mix(dusk ? vec3(0.032, 0.061, 0.12) : vec3(0.39, 0.61, 0.77), wall, facade)
  const spec = pow(max(dot(ray, normalize(vec3(-300, 210, 82))), 0), 280)
  m.colorNode = mix(tint, horizon, fresnel.mul(0.69).add(0.018)).add(
    spec.mul(vec3(1.8, 1.67, 1.51)).mul(dusk ? 0.06 : 1),
  )
  return { material: m, clock }
}

export async function createGPU(
  options: ConstructorParameters<typeof WebGPURenderer>[0],
  night: boolean,
  signal: AbortSignal,
) {
  const renderer = new WebGPURenderer(options)
  try {
    await renderer.init()
    signal.throwIfAborted()
    const backend = 'isWebGPUBackend' in renderer.backend ? ('webgpu' as const) : ('webgl' as const)
    const gpuWater: WaterFactory = (bed) => water(night, bed)
    return { renderer, backend, gpuWater, gpuSky: sky(night) }
  } catch (e) {
    if (renderer.initialized) renderer.dispose()
    throw e
  }
}
