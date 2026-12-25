// Labels float 16px above the point on the terrain. Try a small horizontal
// adjustment before dropping a lower-priority place, keeping the leader
// attached and clear of other labels as the camera rotates.
export type VisibleLabel = { x: number; y: number; center: number; r: number }
export function mapToolsBounds(frame: HTMLElement) {
  const tools = frame.parentElement?.querySelector<HTMLElement>('.map-tools')
  if (tools) return { left: tools.offsetLeft, bottom: tools.offsetTop + tools.offsetHeight }
}
export function labelCenter(
  x: number,
  y: number,
  r: number,
  width: number,
  shown: VisibleLabel[],
  user?: { x: number; y: number },
  tools?: ReturnType<typeof mapToolsBounds>,
  next?: { x: number; y: number; r: number },
) {
  // Use the same right edge when reserving space and placing the next label.
  const edge = (py: number) => (tools && py < tools.bottom + 52 ? tools.left - 7 : width - 8)
  const left = r + 8,
    right = edge(y) - r
  const clamp = (cx: number) => Math.max(left, Math.min(right, cx))
  if (user && Math.hypot(x - user.x, y - user.y) < 45) return null
  if (tools && y < tools.bottom + 24 && x >= tools.left - 24) return null
  if (right < left || (right < width - left && x - right > r - 10)) return null
  const fits = (cx: number) => {
    if (user && Math.abs(cx - user.x) < r + 24 && Math.abs(y - 30 - user.y) < 40) return false
    for (const t of shown) {
      const dy = y - t.y
      if (Math.abs(dy) > 56) continue
      if (Math.abs(dy) < 34 && Math.abs(cx - t.center) < t.r + r + 7) return false
      if (dy >= 0 && Math.abs(cx - t.x) < r + 10) return false
      if (dy <= 0 && Math.abs(x - t.center) < t.r + 10) return false
      if (Math.hypot(t.x - x, dy) < 44) return false
    }
    return true
  }
  const start = clamp(x)
  // Leave space for an adjacent landmark when two wide labels share a row.
  // Both leaders must stay inside their own labels, even while rotating.
  // Don't push Reception over the parking sign to reserve space for a
  // label that would be hidden under the map tools on a short phone.
  if (next && Math.abs(next.y - y) < 34 && next.x > x + 44 && next.x < width - 19) {
    const end = Math.min(edge(next.y) - next.r, next.x + next.r - 10)
    const shifted = Math.min(start, end - r - next.r - 8)
    if (shifted >= left && x - shifted <= r - 10 && fits(shifted)) return shifted
  }
  if (fits(start)) return start
  const d = r * 0.52
  if (fits(clamp(x + d))) return clamp(x + d)
  if (fits(clamp(x - d))) return clamp(x - d)
  // Blair's wider capitals sometimes need a little more room. Keep the
  // actual pin under the label, clear of its rounded corners.
  const maxShift = r - Math.min(10, r / 4)
  if (fits(clamp(x + maxShift))) return clamp(x + maxShift)
  if (fits(clamp(x - maxShift))) return clamp(x - maxShift)
  return null
}
