import { CatmullRomCurve3, Vector3 } from 'three'
import type { Point } from '../geo.ts'

// The stone circle at (522, 1328) registers the satellite view to the site
// grid. Each pair runs from the grass to the back of the same seating bay.
// The road-side bend is flatter than the inside edge, especially in the south.
const spans: [Point, Point][] = [
  [[492.9, 1313.5], [476.4, 1313.2]],
  [[489.3, 1318.4], [472.6, 1319.3]],
  [[483.6, 1324.7], [470.1, 1324.8]],
  [[480.4, 1330.0], [468.1, 1332.3]],
  [[479.4, 1336.1], [466.8, 1341.3]],
  [[479.6, 1338.7], [466.6, 1343.7]],
  [[480.5, 1341.4], [467.4, 1346.5]],
  [[483.5, 1345.0], [470.3, 1348.8]],
  [[488.4, 1347.7], [476.5, 1351.8]],
  [[494.3, 1350.7], [483.5, 1355.3]],
  [[498.8, 1353.4], [490.6, 1358.1]],
  [[501.5, 1356.8], [494.9, 1361.4]],
]

// The ends turn back into the lawn. Keep the existing five rises where
// the tree cover hides the individual rows.
const north: Point[] = [
  [494.3, 1309.5], [491.9, 1307.1], [489.1, 1306.3],
  [486.3, 1306.0], [483.6, 1306.0], [481.3, 1306.2],
]
const south: Point[] = [
  [503.5, 1362.6], [503.2, 1364.2], [502.2, 1365.0],
  [500.8, 1365.0], [499.3, 1364.3], [498.1, 1363.7],
]

function smooth(points: Point[], subdivisions: number) {
  const curve = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y)))
  return curve.getPoints(subdivisions * (points.length - 1)).map((p): Point => [p.x, p.y])
}

export function seatingTiers() {
  const count = north.length - 1
  const edges = north.map((start, row) => {
    const t = row / count
    const points = spans.map(([[u, v], [a, b]]): Point => [u + (a - u) * t, v + (b - v) * t])
    return smooth([start, ...points, south[row]], 6)
  })
  // Each slab supports all the higher rows. Follow the same end contours
  // on every level so there are no overhanging corners.
  const segments = 4
  const top = smooth(north, segments)
  const bottom = smooth(south, segments)
  const back = edges[count].reverse()
  return edges.slice(0, count).map((front, i) => [
    ...front, ...bottom.slice(i * segments + 1, -1), ...back, ...top.slice(i * segments + 1, -1).reverse(),
  ])
}
