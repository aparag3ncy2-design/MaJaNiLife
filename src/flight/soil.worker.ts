import { W, H, atlasScale, paintSoil, type Soil } from './soil'

self.onmessage = () => {
  const scale = atlasScale()
  const canvas = new OffscreenCanvas(W * scale, H * scale)
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.scale(scale, scale)
  const seed = paintSoil(c)
  const image = canvas.transferToImageBitmap()
  self.postMessage({ seed, image } satisfies Soil, { transfer: [image] })
}
