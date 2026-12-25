// Client and server both check the proposed order, with one line per product.
export function orderLimit(lines) {
  if (lines.some((line) => line.quantity > 2)) return '2 max per item'
  if (lines.reduce((total, line) => total + line.quantity, 0) > 8) return 'Cart full · 8 items max'
}
