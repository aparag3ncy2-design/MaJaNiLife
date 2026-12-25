import { type startWorld, warmModules } from './start'
import type { RenderRequest, RenderReply } from './world.worker'

export function supportsRenderWorker() {
  // WebKit can crash while the map worker tests paths and the UI paints
  // SVG strokes, including when leaving a loading map for MJ Mart. Use the
  // same 3D renderer on the main thread there. Soil can still load in parallel.
  if (navigator.vendor.startsWith('Apple')) return false
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function' &&
    typeof createImageBitmap === 'function'
  )
}

const createWorker = () =>
  new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' })
let standby: Worker | undefined
let started = false

export function warmMap() {
  if (started || document.hidden || !navigator.onLine) return
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }
  ).connection
  if (connection?.saveData || /2g|3g/.test(connection?.effectiveType ?? '')) return
  started = true
  if (!supportsRenderWorker()) return warmModules()
  try {
    const worker = createWorker()
    standby = worker
    function release() {
      if (standby !== worker) return
      standby = undefined
      worker.terminate()
    }
    worker.onerror = release
    worker.postMessage({ type: 'warm' } satisfies RenderRequest)
    window.setTimeout(release, 45000)
  } catch {
    // Worker restrictions are handled by the normal map start path.
  }
}

// Camera, labels and gestures stay in the document. The worker owns the
// canvas and all Three resources until the map closes or changes theme.
export function renderInWorker(
  canvas: HTMLCanvasElement,
  night: boolean,
  signal: AbortSignal,
  broken: () => void,
  current: Parameters<typeof startWorld>[4],
): ReturnType<typeof startWorld> {
  return new Promise((resolve) => {
    started = true
    const worker = standby ?? createWorker()
    standby = undefined
    function dispose() {
      worker.terminate()
      resolve(undefined)
    }
    function failed() {
      dispose()
      if (!signal.aborted) broken()
    }
    signal.addEventListener('abort', dispose, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      failed()
    }
    worker.onmessageerror = failed
    const frame = () => ({ ...current(), pixelRatio: devicePixelRatio })
    // Keep at most one frame in flight. If the GPU is behind, render the
    // latest camera when it catches up rather than replaying stale gestures.
    let busy = false
    let pending: (() => void) | undefined
    let queued: [boolean, boolean, (() => void) | undefined] | undefined
    function draw(fast = false, constrained = false, presented?: () => void) {
      if (busy) {
        queued = [fast, constrained, presented]
        return
      }
      pending = presented
      busy = true
      worker.postMessage({
        type: 'draw',
        frame: frame(),
        fast,
        constrained,
      } satisfies RenderRequest)
    }
    worker.onmessage = ({ data }: MessageEvent<RenderReply>) => {
      if (data.type === 'failed') return failed()
      if (data.type === 'ready') return resolve({ backend: data.backend, draw })
      busy = false
      pending?.()
      pending = undefined
      if (queued) {
        draw(...queued)
        queued = undefined
      }
    }
    const offscreen = canvas.transferControlToOffscreen()
    worker.postMessage(
      { type: 'start', canvas: offscreen, night, frame: frame() } satisfies RenderRequest,
      [offscreen],
    )
  })
}
