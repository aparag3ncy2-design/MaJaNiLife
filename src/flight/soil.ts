// The same seed, scale and paint operations run on either canvas backend.
export const W = 1280,
  H = 2048
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Soil = { image: ImageBitmap; seed: number }

export function atlasScale() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return (memory && memory <= 4) || navigator.hardwareConcurrency <= 4 ? 1 : 1.5
}

export function radial(c: Context, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = g
  c.fillRect(x - r, y - r, 2 * r, 2 * r)
}

export function paintSoil(c: Context) {
  let s = 16337
  const rand = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296
  const between = (a: number, b: number) => a + rand() * (b - a)
  const pick = <T>(items: T[]) => items[Math.floor(rand() * items.length)]
  // Ground cover uses large patches, fine grain and a separate emissive map.
  c.fillStyle = '#566041'
  c.fillRect(0, 0, W, H)
  for (let i = 0; i < 800; i++)
    radial(
      c,
      rand() * W,
      rand() * H,
      between(13, 122),
      pick(['#243f34d0', '#798555a2', '#ae8f6692', '#3f5039cf']),
    )
  for (let i = 0; i < 12000; i++) {
    const x = rand() * W,
      y = rand() * H
    c.fillStyle = pick(['#cfb77f3a', '#4357374f', '#1a302048', '#91653a45'])
    c.fillRect(x, y, between(0.6, 3.5), between(0.6, 2.4))
  }
  return s
}
