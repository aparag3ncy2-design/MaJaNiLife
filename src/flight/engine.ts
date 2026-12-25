import * as T from 'three'
import { makeBuildings } from './buildings'
import { makeGrounds } from './grounds'
import type { Soil } from './soil'
import type { Driver } from './renderer'
import type { Landscape } from './landscape'
import { environment } from './valley'
import type { MapPose } from './navigation'
import type { Viewport } from './projection'

function clearScene(scene: T.Scene) {
  const materials = new Set<T.Material>(),
    textures = new Set<T.Texture>()
  scene.traverse((o) => {
    if (o instanceof T.DirectionalLight) o.shadow.dispose()
    if (
      o instanceof T.Mesh ||
      o instanceof T.Points ||
      o instanceof T.Sprite ||
      o instanceof T.Line
    ) {
      if (o instanceof T.InstancedMesh) o.dispose()
      o.geometry?.dispose()
      for (const material of Array.isArray(o.material) ? o.material : [o.material])
        materials.add(material)
    }
  })
  materials.forEach((material) => {
    for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value)
    if (material instanceof T.ShaderMaterial)
      for (const u of Object.values(material.uniforms))
        if (u.value instanceof T.Texture) textures.add(u.value)
    material.dispose()
  })
  textures.forEach((t) => t.dispose())
  scene.clear()
}

// All map interactions share one camera. DOM markers and GPS use its exact
// projection in CSS pixels, independently of the current GPU resolution.
export async function createWorld(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  night: boolean,
  signal: AbortSignal,
  broken: () => void,
  current: () => { pose: MapPose; view: Viewport; elapsed: number; pixelRatio?: number },
  driver: Driver,
  soil: Promise<Soil | undefined> | undefined,
  photos: Landscape,
) {
  const { renderer, gpuWater, gpuSky, backend } = driver
  if (signal.aborted) {
    renderer.dispose()
    return
  }
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(48, 1, 0.65, 6700)
  const device =
    'backend' in renderer && backend === 'webgpu'
      ? (renderer.backend as unknown as { device: GPUDevice }).device
      : undefined
  let disposed = false
  function cleanup() {
    if (disposed) return
    disposed = true
    clearScene(scene)
    renderer.dispose()
  }
  const lost = () => {
    if (!signal.aborted && !disposed) broken()
  }
  signal.addEventListener('abort', cleanup, { once: true })
  try {
    if ('onDeviceLost' in renderer) renderer.onDeviceLost = lost
    device?.addEventListener('uncapturederror', lost, { signal })
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault()
        lost()
      },
      { signal },
    )
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    // Low, warm side light, with a cooler sky in the shade. The sun direction
    // is shared with the valley shadows, sky and specular streak in the pool.
    const sun = new T.DirectionalLight(night ? 0x99b9eb : 0xffefd9, night ? 0.85 : 2.65)
    sun.position.set(-300, 210, 82)
    sun.castShadow = true
    // The light's shadow settings apply to both WebGL and WebGPU.
    sun.shadow.autoUpdate = false
    sun.shadow.needsUpdate = true
    Object.assign(sun.shadow.camera, {
      left: -191,
      right: 191,
      bottom: -136,
      top: 136,
      near: 100,
      far: 670,
    })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.bias = -0.00046
    sun.shadow.normalBias = 0.1
    sun.shadow.radius = 1.06
    sun.shadow.mapSize.set(2048, 2048)
    const ambient = new T.HemisphereLight(
      night ? 0x92afd9 : 0xbdd7ff,
      night ? 0x746868 : 0xbcae9c,
      night ? 0.83 : 1.04,
    )
    scene.add(sun, ambient)
    const haze = new T.Fog(night ? 0x1c2e46 : 0x9dacc2, 202, night ? 1650 : 1730)
    scene.fog = haze

    const { updateValley, leaves, ready, upgrades, undergrowth } = environment(
      scene,
      night,
      gpuSky,
      photos,
    )
    // Give pending taps a turn before each CPU-intensive step.
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (disposed) return
    const buildings = makeBuildings(night)
    const base = await soil
    if (disposed) return
    const grounds = makeGrounds(night, gpuWater, leaves, base, undergrowth)
    scene.add(grounds.group, buildings)
    if (!(await ready)) throw new Error('Landscape textures unavailable')
    if (disposed) return
    let width = 0,
      height = 0,
      density = 0,
      prevTime = -1
    function prepare(
      { pose: p, view: v, elapsed, pixelRatio = devicePixelRatio }: ReturnType<typeof current>,
      fast = false,
      constrained = false,
    ) {
      // Cap mobile fill rate while navigating, then resolve a finer still frame.
      const pixels = fast ? (constrained ? 255000 : 660000) : 1510000
      const d = Math.min(pixelRatio, fast ? 1.4 : 2.2, Math.sqrt(pixels / v.w / v.h))
      if (width !== v.w || height !== v.h || density !== d) {
        width = v.w
        height = v.h
        density = d
        renderer.setDrawingBufferSize(width, height, density)
      }
      camera.fov = v.fov
      camera.setViewOffset(v.w, v.h, -v.offsetX, -v.offsetY, v.w, v.h)
      const yaw = (p.yaw * Math.PI) / 180,
        pitch = (p.pitch * Math.PI) / 180
      const r = p.distance * Math.cos(pitch)
      camera.position.set(
        p.x + r * Math.sin(yaw),
        p.distance * Math.sin(pitch),
        p.z + r * Math.cos(yaw),
      )
      camera.lookAt(p.x, 0, p.z)
      // Keep the property readable when framing a long walk from the gate.
      haze.near = Math.max(202, p.distance - 110)
      // Keep the aerial exposure restrained, then open up the shadows
      // smoothly as guests approach covered walkways and individual rooms.
      if (!night) {
        const wide = T.MathUtils.smoothstep(p.distance, 65, 270)
        sun.intensity = 2.76 - 0.55 * wide
        ambient.intensity = 1.12 - 0.22 * wide
      }
      if (prevTime !== elapsed) {
        grounds.update(elapsed)
        prevTime = elapsed
      }
      updateValley(elapsed, p.distance)
    }
    function draw(fast = false, constrained = false, presented?: () => void) {
      if (disposed) return
      try {
        prepare(current(), fast, constrained)
        renderer.render(scene, camera)
        presented?.()
      } catch {
        lost()
      }
    }
    // The first render creates the required pipelines, including shadow passes.
    // Wait for its GPU work before revealing the canvas.
    draw()
    if (device) {
      await device.queue.onSubmittedWorkDone()
      if (disposed) return
      await new Promise<void>((done) => requestAnimationFrame(() => done()))
      if (disposed) return
      draw()
    }
    // Allow navigation immediately. A failed upgrade leaves the lightweight
    // level visible. Repaint even when reduced motion disables idle frames.
    let upgradeFrame = 0
    for (const upgrade of upgrades) {
      void upgrade()
        .then((changed) => {
          if (changed && !disposed) {
            sun.shadow.needsUpdate = true
            if (!upgradeFrame)
              upgradeFrame = requestAnimationFrame(() => {
                upgradeFrame = 0
                draw()
              })
          }
        })
        .catch(() => {})
    }
    return { draw, backend }
  } catch (error) {
    cleanup()
    throw error
  }
}
