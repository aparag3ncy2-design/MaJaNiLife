import type { Point } from '../geo.ts'

// The two Apple Maps views are rotated about 18° from the north-up site
// grid. Register the trace to the bend at 1101 and the Block A fountain.
export const spaOrigin: Point = [620, 1002]
// Heights and openings remain estimates from the pool-facing photographs.
export const spaRoofHeight = 7.65
export const spaCanopyHeight = 4.47
export const doorStation = 2.33
export const columnStations = [2, 3.5, 5, 7, 9, 11, 13, 15]
export const columnInset = 0.54

// From the corner beside the cottage road, follow the shallow front arc,
// the angled east wall and the two small shoulders below the round end.
export const spaRoof: Point[] = [
  [602.7, 1013.4], [609, 1011.6], [617, 1011.25], [625.5, 1011.8],
  [633.2, 1006.6], [639.1, 1001], [641.1, 995.5], [643.5, 994.7],
  [644.4, 988.1], [643.5, 983.3], [640.5, 980.2], [633.8, 979],
  [637.2, 973.7], [641, 965.8], [642.2, 958.1], [635, 957.1],
  [629.4, 958.6], [627.4, 962.2], [627.7, 967.4], [624.3, 967.9],
  [623, 969.7], [623.2, 972.5], [618.8, 972.2], [616.7, 973.6],
  [613.5, 981.4], [607.8, 994], [604.6, 1004.3],
]

// Small dark squares visible on the white roof. Keep them flush as the
// views don't resolve their purpose or height.
export const spaRoofMarks: Point[] = [
  [608.2, 1004.7], [618.2, 1007], [624.6, 1007.6], [609.8, 996.6],
  [618.4, 995.6], [624.3, 1001], [628.4, 992.9], [635.6, 1000.6],
]

// The inner arc of the lower return runs over the edge of the green.
// The outer arc narrows at the seam before widening towards Block A.
export const spaCanopy: Point[] = [
  [602.7, 1013.4], [601.9, 1020.4], [606, 1019.3], [612, 1020.7],
  [618.6, 1026], [628, 1036.6], [632.2, 1044.1], [634, 1051.5],
  [643.3, 1046.2], [647.7, 1036.6], [647.4, 1027.1], [656.1, 1018.6],
  [663.7, 1008.5], [667, 1000.3], [665.2, 988.8], [659.6, 976.4],
  [657.5, 967.6], [655.6, 960.8], [649.7, 957.8], [642.5, 957.6],
  [635.2, 960.1], [631.5, 976], [631, 992], [617, 1007.2],
]

// A narrow cream joint follows the bow of the white facade and continues
// across the terracotta. It has nearly constant width all the way across.
export const spaSeam: Point[] = [
  [602.9, 1014.3], [611, 1012.5], [619, 1012.35], [624.4, 1012.9],
  [630.1, 1015.4], [636.2, 1019.9], [641.6, 1024.9], [645.2, 1030],
  [647.5, 1036.6],
]

// One uninterrupted green return below the spa. The west side follows
// the foot of the retaining wall to its rounded point above the kiosk.
export const spaGarden: Point[] = [
  [601.9, 1019.6], [599.7, 1030], [597, 1040], [593, 1050],
  [587.1, 1064.7], [590.3, 1067.9], [598.5, 1069.2], [609, 1064.4],
  [623, 1057.3], [632.9, 1051.2], [631.9, 1044.2], [628.3, 1036.4],
  [619.1, 1025.7], [612.2, 1020.2], [606.1, 1018.9],
]

// The two marked returns in the wider overhead view, registered to the
// Block A fountain. The back of the counter laps into the terrace wall.
export const spaCounter: Point[] = [
  [559, 1101], [564.2, 1102.6], [570.2, 1103.4], [577.4, 1102.6],
  [584, 1098.4], [588.9, 1090.6], [591.9, 1082.4], [596.6, 1071.4],
  [589.8, 1068.6], [582, 1065], [573, 1082], [565, 1095],
]

// Leave an opening in the planted edge for the existing Block B approach.
export const spaPoolBeds: Point[][] = [
  [[608.5, 1092.2], [607.8, 1103.9], [610, 1113.7], [614.4, 1121.9],
    [619.5, 1127.9], [624.5, 1136.7], [627.9, 1145.4], [629, 1155.4], [629, 1160]],
  [[626.1, 1176.7], [622, 1188.8], [618, 1209], [610, 1224]],
]
