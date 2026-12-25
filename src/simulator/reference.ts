import type { Point } from '../geo'

// The comparison ring is only used during the local drift test. Reuse the
// marker projection, even on ticks when the filter rejects the noisy input.
let target: Point | undefined
let frame: { el: HTMLElement; x: number; y: number; project: (p: Point) => Point } | undefined

function draw() {
  if (!frame || !target) return
  const { el, x, y, project } = frame
  const [u, v] = project(target)
  el.style.setProperty('--test-point', 'translate(' + (u - x) + 'px,' + (v - y) + 'px)')
}

export function showTarget(point?: Point) {
  target = point
  if (!point) frame = undefined
  draw()
}

export function projectTarget(el: HTMLElement, x: number, y: number, project: (p: Point) => Point) {
  if (!target) return
  frame = { el, x, y, project }
  draw()
}
