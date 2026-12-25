import { startWorld, warmModules } from './start'

type Scene = Awaited<ReturnType<typeof startWorld>>
type Frame = ReturnType<Parameters<typeof startWorld>[4]>
export type RenderRequest =
  | { type: 'warm' }
  | { type: 'start'; canvas: OffscreenCanvas; night: boolean; frame: Frame }
  | { type: 'draw'; fast: boolean; constrained: boolean; frame: Frame }
export type RenderReply =
  | { type: 'ready'; backend: NonNullable<Scene>['backend'] }
  | { type: 'drawn' }
  | { type: 'failed' }

const send = (message: RenderReply) => self.postMessage(message)
const fail = () => send({ type: 'failed' })
let frame: Frame, scene: Scene
let stalls = 0
self.onmessage = async ({ data }: MessageEvent<RenderRequest>) => {
  if (data.type === 'warm') return warmModules()
  frame = data.frame
  if (data.type === 'start') {
    try {
      const request = new AbortController()
      scene = await startWorld(data.canvas, data.night, request.signal, fail, () => frame)
      if (scene) send({ type: 'ready', backend: scene.backend })
    } catch {
      fail()
    }
  } else if (scene) {
    const before = performance.now()
    scene.draw(data.fast, data.constrained || stalls >= 3)
    if (stalls < 3) stalls = performance.now() - before > 145 ? stalls + 1 : 0
    send({ type: 'drawn' })
  }
}
