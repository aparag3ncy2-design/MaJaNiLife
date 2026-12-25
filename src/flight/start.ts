import { chooseRenderer } from './renderer'
import type { Soil } from './soil'
import SoilWorker from './soil.worker?worker&inline'
import type { createWorld } from './engine'
import { landscape } from './landscape'

// Paint the large base while the browser loads Three and prepares the GPU.
// Use the same drawing routine on the main thread for older browsers or a CSP
// that blocks workers. Never leave the page waiting on a failed worker.
function prepareSoil(signal: AbortSignal) {
  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return
  return new Promise<Soil | undefined>((resolve) => {
    let worker: Worker
    try {
      worker = new SoilWorker()
    } catch {
      resolve(undefined)
      return
    }
    const abort = () => finish()
    const timeout = setTimeout(abort, 2200)
    function finish(soil?: Soil) {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      worker.terminate()
      resolve(soil)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = (e) => {
      e.preventDefault()
      finish()
    }
    worker.onmessageerror = abort
    worker.onmessage = ({ data }) => finish(data)
    worker.postMessage(null)
  })
}

// Resolve only the modules. No renderer, scene, soil or animation loop
// is created until the guest actually opens Explore.
export function warmModules() {
  void Promise.all([
    import('./engine'),
    chooseRenderer(undefined, new AbortController().signal),
  ]).catch(() => {
    // Retry normally when opening the map. Offline and fallback paths still apply.
  })
}

export async function startWorld(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  night: boolean,
  signal: AbortSignal,
  broken: () => void,
  current: Parameters<typeof createWorld>[4],
) {
  const soil = prepareSoil(signal)
  const photos = landscape(signal)
  try {
    const [{ createWorld }, createRenderer] = await Promise.all([
      import('./engine'),
      chooseRenderer(canvas, signal),
    ])
    signal.throwIfAborted()
    const options = {
      canvas,
      powerPreference: 'high-performance' as const,
      antialias: true,
      alpha: false,
    }
    const driver = await createRenderer(options, night, signal)
    return await createWorld(canvas, night, signal, broken, current, driver, soil, photos)
  } finally {
    // The worker may win the race with a failed load or a changed theme.
    soil?.then((base) => base?.image.close())
  }
}
