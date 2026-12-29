import { passageEast, passageWest } from './flight/passagePlan.ts'
import { lot, parkingPoints } from './parking.ts'
import { lawnRun, lawnStair } from './flight/aravali.ts'

// North-up working grid at zoom 19. NW pixel (369408*256, 225331*256).
// GPS fixes, model geometry and outdoor paths use this grid directly.
export type Point = [number, number]
export const meterPerPixel = 0.271711
export function grid(lat: number, lon: number): Point {
  const r = (lat * Math.PI) / 180
  return [
    (((lon + 180) / 360) * 524288 - 369408) * 256,
    (((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 524288 - 225331) * 256,
  ]
}
export const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
export const landmarks = {
  gate: [556, 235],
  parking: [536, 351],
  ...parkingPoints,
  lobby: [741, 529],
  checkin: [701, 450],
  dining: [782, 483],
  cafe: [696, 554],
  roof: [756, 554],
  hall: [854, 672],
  lawn: [695, 767],
  lawnNorth: [675, 604],
  lawnSouth: [675, 930],
  lawnWest: [598, 762],
  lawnEast: [805, 780],
  gardenEast: [811, 921],
  cottages: [481, 1067],
  villasEast: [566, 995],
  villasWest: [392, 1094],
  gardenWest: [469, 975],
  spa: [620, 990],
  pool: [550, 1175],
  poolDeck: [567, 1120],
  fountain: [522, 1328],
  amphitheatre: [474, 1336],
  necklace: [471, 1169],
  wing: [666, 1230],
  northWing: [695, 1097],
  endWing: [655, 1311],
  recreation: [673, 1251],
  emeraldHall: [652, 1384],
  entryWing: [624, 1094],
  bend: [405, 1291],
  service: [867, 1009],
} satisfies Record<string, Point>
export type Landmark = keyof typeof landmarks
export const position = (id: Landmark): Point => landmarks[id]

const perimeter: Point[] = [
  [490, 220],
  [583, 172],
  [745, 265],
  // Include the lobby and banquet gate returns, with a small GPS margin.
  [887, 453],
  [968, 616],
  [978, 733],
  [930, 854],
  [922, 969],
  [876, 1056],
  [822, 1442],
  [619, 1479],
  [376, 1381],
  [353, 1214],
  [242, 1110],
  [339, 957],
  [517, 875],
  [570, 539],
  [408, 492],
]
export function inside([x, y]: Point) {
  let inBoundary = false
  for (let i = 0, j = perimeter.length - 1; i < perimeter.length; j = i++) {
    const [x1, y1] = perimeter[i],
      [x2, y2] = perimeter[j]
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inBoundary = !inBoundary
  }
  return inBoundary
}

// Approximate outdoor paths traced between visible entrances. No indoor routing.
export const nodes: Record<string, Point> = {
  gate: [556, 235],
  gateBend: [567, 249],
  drive: [581, 244],
  approach: [611, 237],
  chargeTurn: lot(109, -39),
  driveBend: [643, 251],
  turn: lot(139, 14),
  parkingBend: [696, 313],
  parkingTurn: [712, 341],
  parking: [716, 386],
  parkingOne: landmarks.parkingOne,
  parkingTwo: landmarks.parkingTwo,
  parkingThree: landmarks.parkingThree,
  // The bus and car bays are outside the wall. Walk around the gate,
  // along the back of the stalls, away from highway traffic.
  apron: [541, 214],
  gateReturn: [519, 231],
  shoulder: [522, 287],
  gateCars: [515, 316],
  frontage: [511, 324],
  coachTurn: [525, 344],
  busParking: [512, 373],
  golfCarts: [610, 515],
  arrival: [717, 421],
  reception: landmarks.checkin,
  forecourt: [669, 470],
  west: [644, 509],
  receptionBend: [633, 536],
  terrace: [625, 561],
  // Follow the curved perimeter walk painted in flight/grounds.ts. Long
  // chords between entrances can cut across the lawn or flower beds.
  lawnEntry: [650, 575],
  fork: [692, 599],
  hallTurn: [721, 630],
  hallBend: [737, 666],
  hall: [747, 710],
  east: [753, 723],
  eastTurn: [776, 756],
  bend: [805, 792],
  corner: [812, 832],
  gardenTurn: [796, 871],
  gardenEast: [764, 904],
  southEast: [730, 940],
  lawnFootEast: [702, 956],
  south: [686, 957],
  lawnFootWest: [680, 955],
  southWest: [645, 925],
  lawn: [626, 906],
  // The lawn has four openings. The one by the spa has a stair on
  // either side of a curved ledge, with a shared approach from the road.
  lawnParking: [651, 610],
  lawnReception: [696, 644],
  lawnImperial: [722, 722],
  lawnStairWest: lawnStair(680, lawnRun),
  lawnStairEast: lawnStair(702, lawnRun),
  lawnSpaWest: lawnStair(680, 0),
  lawnSpaEast: lawnStair(702, 0),
  palmTurn: [611, 858],
  palm: [614, 814],
  palmWalk: [606, 788],
  westTurn: [588, 753],
  westBend: [578, 718],
  westWalk: [578, 683],
  northWest: [588, 647],
  terraceTurn: [612, 612],
  // The road from Aravali rounds the spa and joins the 1101 walk.
  cottageApproach: [611, 917],
  cottageEntry: [605, 936],
  cottageBend: [605, 956],
  cottageFront: [600.5, 980],
  cottageTurn: [594, 1016],
  cottage: [580, 1044],
  // The spa forecourt runs along the foot of the terrace.
  terraceFoot: [638, 1055],
  spaCanopy: [641, 1037],
  spa: [619.3, 1015.2],
  // The overhead view loses the path under the crowns. Keep its inferred
  // bends between the two visible borders and on the dry side of the deck.
  spaWalk: [620, 1068],
  spaTurn: [606, 1076],
  spaReturn: [598.5, 1094],
  pool: [590, 1117],
  poolWalk: [606, 1128],
  poolBend: [616, 1146],
  poolAccess: [621, 1167],
  cottageSouth: [558, 1086],
  deck: [481, 1131],
  westApproach: [455, 1137],
  car: [426, 1145],
  cottageFork: [377, 1141],
  // The west drive and the cottage forecourt share a level junction.
  path: [362, 1133],
  cottageWest: [349, 1128],
  cottageTip: [324, 1108],
  cottageRear: [320, 1091],
  forecourtWest: [401, 1146],
  laneJunction: [393, 1156],
  laneFoot: [377, 1151],
  laneStart: [345, 1138],
  laneBend: [318, 1124],
  laneWest: [305, 1106],
  laneTurn: [315, 1083],
  laneRear: [340, 1062],
  laneEast: [373, 1046],
  gardenWest: [425, 1036],
  // The two passages join the shared upper walk behind the cottages.
  westLanding: [444, 1070],
  upperWest: [441, 1044],
  westCourts: [412, 1049],
  middleWest: [473, 1043],
  middleEast: [495, 1027],
  eastCourts: [517, 996],
  upperBend: [467, 1025],
  upperEast: [491, 1003],
  eastBend: [505, 1007],
  eastLanding: [518, 1015],
  necklaceEntry: [471, 1147],
  necklace: landmarks.necklace,
  restTurn: [399, 1180],
  patioEntry: [416, 1155],
  woodlandPatio: [428, 1176],
  gardenLane: [411, 1236],
  westPool: [426, 1290],
  gardenCurve: [433, 1321],
  southBend: [439, 1344],
  southTurn: [449, 1358],
  southWalk: [466, 1369],
  seating: [510, 1391],
  outerSeats: [518, 1371],
  amphitheatre: [506, 1356],
  gardenCrossing: [521, 1354],
  santorini: [545, 1329],
  outerWalk: [551, 1410],
  end: [600, 1422],
  gardenEntry: [602, 1402],
  gardenWalk: [590, 1365],
  fountain: [579, 1330],
  blockB: [576, 1306],
  // The 12-foot road follows Santorini Garden. Separate paved approaches
  // curve around the fountain from the pool and garden sides of Block B.
  blockBPool: [584, 1281],
  blockBNorth: [591, 1286],
  blockBNorthBend: [602, 1287],
  blockBNorthTurn: [612, 1289],
  blockBNorthLanding: [622, 1295],
  blockBSouth: [593, 1328],
  blockBSouthBend: [604, 1328],
  blockBSouthTurn: [614, 1325],
  blockBSouthLanding: [624, 1318],
  blockBEntry: [634, 1308],
  fountainTurn: [600, 1252],
  deckBend: [629, 1202],
  poolGate: [634, 1168],
  // Stay on the pool side of the circular water features at both wings.
  poolVerge: [635, 1143],
  roomBend: [630, 1121],
  rooms: [624, 1094],
  roomTurn: [627, 1077],
  blockAWalk: [649, 1078],
  blockAEntry: [668, 1093],
  roomApproach: [649, 1061],
  arch: [667, 1030],
  spaBend: [679, 996],
  steps: [675, 965],
}
const walks = [
  'gate gateBend drive approach driveBend turn parkingBend parkingTurn parking arrival reception forecourt west receptionBend terrace lawnEntry',
  'approach chargeTurn parkingThree',
  'turn parkingTwo',
  'parkingBend parkingOne',
  'gate apron gateReturn shoulder gateCars frontage coachTurn busParking',
  'west golfCarts',
  'lawnEntry fork hallTurn hallBend hall east eastTurn bend corner gardenTurn gardenEast southEast lawnFootEast south lawnFootWest southWest lawn',
  'lawnEntry lawnParking',
  'hallTurn lawnReception',
  'hall lawnImperial',
  'lawnFootWest lawnStairWest lawnSpaWest',
  'lawnFootEast lawnStairEast lawnSpaEast',
  'lawn palmTurn palm palmWalk westTurn westBend westWalk northWest terraceTurn lawnEntry',
  'lawn cottageApproach cottageEntry cottageBend cottageFront cottageTurn cottage cottageSouth deck westApproach car cottageFork',
  'cottageFork path cottageWest cottageTip cottageRear laneRear',
  'laneWest cottageTip',
  'laneJunction laneFoot laneStart laneBend laneWest laneTurn laneRear laneEast gardenWest',
  'laneJunction restTurn gardenLane westPool gardenCurve southBend southTurn southWalk seating outerWalk end',
  'forecourtWest patioEntry woodlandPatio',
  'laneJunction forecourtWest car',
  'forecourtWest cottageFork',
  'deck necklaceEntry necklace',
  'westApproach necklaceEntry',
  'westLanding upperWest gardenWest upperBend upperEast eastBend eastLanding',
  'laneEast westCourts upperWest',
  'westLanding middleWest middleEast eastLanding eastCourts',
  'seating outerSeats amphitheatre gardenCrossing santorini fountain',
  'end gardenEntry gardenWalk fountain blockB blockBPool fountainTurn deckBend poolGate',
  'blockBPool blockBNorth blockBNorthBend blockBNorthTurn blockBNorthLanding blockBEntry',
  'fountain blockBSouth blockBSouthBend blockBSouthTurn blockBSouthLanding blockBEntry',
  'roomTurn blockAWalk blockAEntry',
  'poolGate poolVerge roomBend rooms roomTurn roomApproach arch spaBend steps south',
  'poolGate poolAccess poolBend poolWalk pool spaReturn spaTurn spaWalk terraceFoot',
  'roomTurn spaWalk',
  'roomTurn terraceFoot spaCanopy spa',
]
// Use the same bends and endpoints as the rendered steps, in both directions.
for (const [name, path, foot, head] of [
  ['eastStair', passageEast, 'cottage', 'eastLanding'],
  ['westStair', passageWest, 'westApproach', 'westLanding'],
] as const) {
  const steps = path.map((point, i) => {
    const id = name + i
    nodes[id] = point
    return id
  })
  walks.push([foot, ...steps, head].join(' '))
}
export const walkingEdges = walks.flatMap((walk) => {
  const keys = walk.split(' ')
  return keys.slice(1).map((key, i) => [keys[i], key])
})
// Directions to Aravali stop at the first reachable entrance. Conversely,
// routes from the venue can start at any opening. Never add a through-route
// over the event lawn to the graph used for GPS snapping.
export const lawnEntrances = ['lawnParking', 'lawnReception', 'lawnImperial', 'lawnSpaWest', 'lawnSpaEast']
export function route(start: string | Point, stop: string) {
  const coords = { ...nodes }
  const links = [...walkingEdges]
  if (typeof start !== 'string') {
    let nearest = Infinity
    let pair = walkingEdges[0]
    for (const edge of walkingEdges) {
      const p = coords[edge[0]],
        q = coords[edge[1]]
      const dx = q[0] - p[0],
        dy = q[1] - p[1]
      const t = Math.max(
        0,
        Math.min(1, ((start[0] - p[0]) * dx + (start[1] - p[1]) * dy) / (dx * dx + dy * dy)),
      )
      const snap: Point = [p[0] + dx * t, p[1] + dy * t]
      if (distance(snap, start) < nearest) {
        nearest = distance(snap, start)
        pair = edge
        coords.snap = snap
      }
    }
    links.push([pair[0], 'snap'], ['snap', pair[1]])
  }
  const origin = typeof start === 'string' ? start : 'snap'
  const origins = origin === 'aravali' ? lawnEntrances : [origin]
  const cost: Record<string, number> = Object.fromEntries(origins.map((name) => [name, 0]))
  const from: Record<string, string> = {}
  const queue = new Set(Object.keys(coords))
  while (queue.size) {
    const key = [...queue].reduce((a, b) => ((cost[a] ?? Infinity) < (cost[b] ?? Infinity) ? a : b))
    queue.delete(key)
    if (stop === 'aravali' && lawnEntrances.includes(key)) stop = key
    if (key === stop) break
    for (const [a, b] of links) {
      if (a !== key && b !== key) continue
      const next = key === a ? b : a
      const d = cost[key] + distance(coords[key], coords[next])
      if (d < (cost[next] ?? Infinity)) {
        cost[next] = d
        from[next] = key
      }
    }
  }
  const path: Point[] = []
  for (let k = stop; k; k = from[k]) path.unshift(coords[k])
  // A GPS fix can project exactly onto the first junction. Keep the named
  // point once so the first leg has a valid length and heading.
  if (origin === 'snap' && path.length > 1 && distance(path[0], path[1]) < 1e-8) path.shift()
  const gap = typeof start === 'string' ? 0 : distance(start, coords.snap) * meterPerPixel
  return { path, meters: Math.round(cost[stop] * meterPerPixel), gap }
}
