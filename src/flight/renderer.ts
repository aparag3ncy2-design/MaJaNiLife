import type { Texture, Color, Material } from 'three'

export type SkyFactory = (panorama: Texture, haze: Color) => Material

// Keep the node renderer out of the map and off devices without a WebGPU adapter.
// Never switch context types on a canvas that has already acquired a GPU context.
export async function chooseRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas | undefined,
  signal: AbortSignal,
) {
  if (
    (!canvas || !('dataset' in canvas) || canvas.dataset.fallback !== 'true') &&
    navigator.gpu &&
    isSecureContext
  ) {
    const adapter = await navigator.gpu
      .requestAdapter({ powerPreference: 'high-performance' })
      .catch(() => null)
    const software =
      adapter?.info?.isFallbackAdapter ||
      /swiftshader|llvmpipe/i.test(adapter?.info?.architecture ?? '')
    if (adapter && !software && !signal.aborted) {
      const { createGPU } = await import('./webgpu')
      signal.throwIfAborted()
      return createGPU
    }
  }
  signal.throwIfAborted()
  const { createGL } = await import('./webgl')
  signal.throwIfAborted()
  if (canvas && 'dataset' in canvas) canvas.dataset.backend = 'webgl'
  return createGL
}

type Factory = Awaited<ReturnType<typeof chooseRenderer>>
export type Driver = Awaited<ReturnType<Factory>>
