// Identical drawing code for the render worker and the DOM fallback.
export type Painter = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export function surface(width: number, height: number) {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height)
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  return el
}
