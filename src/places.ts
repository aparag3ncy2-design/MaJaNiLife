import {
  Barbell,
  Butterfly,
  Car,
  Coffee,
  Confetti,
  Flower,
  ForkKnife,
  GameController,
  MusicNotes,
  Presentation,
  TreePalm,
  UsersThree,
  Wine,
  type Icon,
  landmarkIcons,
} from './icons'
import type { Landmark } from './geo'
import { buggy, bus, firstAid, parking, washroom } from './MapIcons'

export const categories = [
  'All',
  'Saved',
  'Dining',
  'Halls',
  'Gardens',
  'Leisure',
  'Stay',
  'Essentials',
] as const
export type Category = (typeof categories)[number]
export type Place = {
  id: string
  name: string
  category: Exclude<Category, 'All' | 'Saved'>
  symbol: Icon
  location: Landmark
  stop: string
  area: string
  about: string
  rank: number
}
const directory: Place[] = []
function add(
  id: string,
  name: string,
  category: Place['category'],
  symbol: Icon,
  location: Landmark,
  stop: string,
  area: string,
  about: string,
  rank = 3,
) {
  const place = { id, name, category, symbol, location, stop, area, about, rank }
  directory.push(place)
  return place
}
add(
  'reception',
  'Reception',
  'Essentials',
  landmarkIcons.reception,
  'lobby',
  'reception',
  'Main building',
  'Check in, arrange luggage assistance or ask the front desk about an event. Look for the circular building just beyond the car park.',
  0,
)
add(
  'pool',
  'Infinity Pool',
  'Leisure',
  landmarkIcons.pool,
  'pool',
  'pool',
  'Pool deck',
  'Follow the garden walk past the cottages to the curved outdoor swimming pool. Ask the team about pool access during private events.',
  0,
)
add(
  'lawn',
  'Aravali Lawn',
  'Gardens',
  landmarkIcons.lawn,
  'lawn',
  'aravali',
  'Central gardens',
  'Enter from the parking side, between Reception and Imperial Hall, opposite Imperial Hall or by the steps near Tamara Spa.',
  0,
)
add(
  'imperial',
  'Imperial Hall',
  'Halls',
  landmarkIcons.imperial,
  'hall',
  'hall',
  'Banquet block',
  'Follow the drive beside Aravali Lawn. Imperial Hall is on the ground floor of the banquet block.',
  0,
)
add(
  'cottages',
  'Cottages',
  'Stay',
  landmarkIcons.cottages,
  'cottages',
  'cottage',
  'Hillside cottages',
  'The cottages curve around the terrace between the pool and Amangiri Bagh.',
  0,
)
add(
  'rooms',
  'Rooms & Suites',
  'Stay',
  landmarkIcons.rooms,
  'wing',
  'rooms',
  'Guest wings',
  'Both guest wings face the pool. Choose Room Number on the map to find your entrance.',
  0,
)
add(
  'blockA',
  'Room Block A',
  'Stay',
  landmarkIcons.rooms,
  'northWing',
  'blockAEntry',
  'First fountain · Spa end',
  'Enter by the fountain nearest the spa. The entrance is in the middle of Block A.',
  1,
)
add(
  'blockB',
  'Room Block B',
  'Stay',
  landmarkIcons.rooms,
  'endWing',
  'blockBEntry',
  'Second fountain · Santorini Garden',
  'Enter at the second fountain, opposite Santorini Garden. Follow the signs inside Block B.',
  1,
)
add(
  'spa',
  'Tamara Spa',
  'Leisure',
  landmarkIcons.spa,
  'spa',
  'spa',
  'Poolside pavilion',
  'From the pool deck, look for the curved red canopy between the cottages and Room Block A.',
  1,
)
add(
  'garden',
  'Santorini Garden',
  'Gardens',
  landmarkIcons.garden,
  'fountain',
  'santorini',
  'South gardens',
  'South of the infinity pool, opposite Room Block B. Look for the stone circle beside the amphitheatre.',
  1,
)
add(
  'gate',
  'Main Gate',
  'Essentials',
  landmarkIcons.gate,
  'gate',
  'gate',
  'Highway entrance',
  'Look for the white Ramee Royal booth off Ahmedabad–Udaipur Road. Turn left just inside the gate and follow the uphill bend past parking to the round reception building.',
  1,
)
add(
  'tanatan',
  'Tanatan',
  'Dining',
  ForkKnife,
  'dining',
  'reception',
  'Reception block',
  'Contemporary Indian dining with a vegetarian menu. Head to the reception block and ask for the restaurant entrance.',
  2,
)
export const parkingOverview = add(
  'parking',
  'Parking',
  'Essentials',
  parking,
  'parking',
  'parking',
  'Main Gate · Gate 1',
  'Cars can park inside Gate 1. Bus bays and more car spaces are outside the gate.',
  0,
)
// Keep these as separate destinations, so search, saved places, walking
// routes and the parking selector all use the same entrance and label.
function parkingArea(id: Landmark, name: string, icon: Icon, area: string, about: string) {
  return add(id, name, 'Essentials', icon, id, id, area, about)
}
export const parkingOptions = [
  parkingArea(
    'parkingOne', 'Parking 1', Car, 'Cars · Reception side',
    'Follow the arrival drive to the last car park before reception. Look for the curved row of bays.',
  ),
  parkingArea(
    'parkingTwo', 'Parking 2', Car, 'Cars · Middle aisle',
    'Use the middle aisle between Parking 1 and Parking 3 inside Gate 1.',
  ),
  parkingArea(
    'parkingThree', 'Parking 3', Car, 'Cars · ChargeZone',
    'Follow the bend uphill from Gate 1 to the first parking row and the ChargeZone EV chargers.',
  ),
  parkingArea(
    'gateCars', 'Gate car parking', Car, '6 car bays · Outside Gate 1',
    'The six short car bays are on the highway side of the wall, between the gate and the bus bays.',
  ),
  parkingArea(
    'busParking', 'Bus parking', bus, '4 bus bays · Outside Gate 1',
    'Look for the four long coach bays on the highway side of the wall, just beyond the six car bays.',
  ),
  parkingArea(
    'golfCarts', 'Golf cart parking', buggy, '14 cart bays · Lobby drive',
    'The golf cart bays follow the curve of the lobby drive, past Parking 1.',
  ),
]
add(
  'pinewood',
  'Café Pinewood',
  'Dining',
  Coffee,
  'cafe',
  'reception',
  'Reception block',
  'A round-the-clock café for coffee, snacks and an informal catch-up in the main building.',
)
add(
  'radda',
  'R-ADDA',
  'Dining',
  MusicNotes,
  'roof',
  'reception',
  'Reception block',
  'The resort nightclub for music and dancing. Check with reception for tonight’s opening times and access.',
)
add(
  'amritam',
  'Amritam',
  'Dining',
  ForkKnife,
  'lobby',
  'reception',
  'First floor',
  'Breakfast is served on the first floor. Ask reception for the restaurant entrance.',
)
add(
  'majestic',
  'Majestic Restaurant',
  'Dining',
  ForkKnife,
  'hall',
  'hall',
  'Banquet block',
  'Enter the banquet block beside Aravali Lawn. Majestic Restaurant is on the first floor above Imperial Hall.',
)
add(
  'emerald',
  'Emerald Hall',
  'Halls',
  Confetti,
  'emeraldHall',
  'blockBEntry',
  'Room Block B · Ground floor',
  'Enter by the fountain opposite Santorini Garden. Follow the ground floor towards the far end of Block B for Emerald Hall.',
)
add(
  'pearl',
  'Pearl Ball Room',
  'Halls',
  Wine,
  'lobby',
  'reception',
  'Lobby block',
  'Enter the round reception building beyond the car park. Follow the signs inside the lobby for Pearl Ball Room.',
)
add(
  'oyster',
  'Oyster Board Room',
  'Halls',
  Presentation,
  'lobby',
  'reception',
  'Reception block',
  'A smaller boardroom for meetings. Check the conference room and floor at reception.',
)
add(
  'amangiri',
  'Amangiri Bagh',
  'Gardens',
  TreePalm,
  'gardenWest',
  'gardenWest',
  'Behind the cottages',
  'Take the steps between cottages 1103 and 1104 or 1107 and 1108 to the upper walk. The lane around the end of the cottages also leads to the garden.',
  2,
)
add(
  'butterfly',
  'Butterfly Garden',
  'Gardens',
  Butterfly,
  'gardenEast',
  'gardenEast',
  'Near Room Block A',
  'Follow the path along Aravali Lawn towards Room Block A. Butterfly Garden is across the path from the lawn.',
  2,
)
add(
  'necklace',
  'Necklace Garden',
  'Gardens',
  Flower,
  'necklace',
  'necklace',
  'Poolside cottage walk',
  'Follow the cottage walk beside the infinity pool. Three short steps lead down to the circular lawn.',
)
add(
  'amphitheatre',
  'Amphitheatre',
  'Leisure',
  MusicNotes,
  'amphitheatre',
  'amphitheatre',
  'Santorini Garden',
  'The pale curved seating is on the west side of Santorini Garden, facing the stone circle.',
)
add(
  'fitness',
  'Fitness Centre',
  'Leisure',
  Barbell,
  'recreation',
  'blockBEntry',
  'Room Block B · Ground floor',
  'Enter opposite Santorini Garden. The gym is beside the games area on the ground floor, towards Block A.',
)
add(
  'games',
  'Fun Zone',
  'Leisure',
  GameController,
  'recreation',
  'blockBEntry',
  'Room Block B · Ground floor',
  'Enter opposite Santorini Garden. The indoor kids’ play and games area is beside the gym on the ground floor, towards Block A.',
)
add(
  'support',
  'Guest Services',
  'Essentials',
  UsersThree,
  'lobby',
  'reception',
  'Reception block',
  'Contact reception for Wi-Fi, laundry, 24-hour room service, housekeeping, airport transfers, accessibility assistance and resort information.',
)
// Until the team supplies exact entrances, these routes end at reception.
// Keep the service searchable without putting a fictitious stop on the map.
const assistance: [string, string, Icon, string][] = [
  [
    'hospitality',
    'Hospitality desk',
    landmarkIcons.reception,
    'For room changes, arrivals and lost belongings, ask reception to connect you with wedding hospitality.',
  ],
  [
    'medical',
    'Medical help',
    firstAid,
    'Call reception for immediate assistance or contact the medical team through Get Help. This route leads to reception.',
  ],
  [
    'washrooms',
    'Washrooms',
    washroom,
    'Ask reception for the nearest toilets, including accessible restrooms. This route leads to reception.',
  ],
  [
    'buggy',
    'Buggy stops',
    buggy,
    'Choose a pickup point and destination in Request a buggy. Wait for the transport team to confirm your stop, or ask at reception.',
  ],
]
for (const [id, name, icon, about] of assistance)
  add(id, name, 'Essentials', icon, 'lobby', 'reception', 'Ask at reception', about)

export const places = directory
const reception = directory.find((p) => p.id === 'reception')!
const assisted = new Set(assistance.map(([id]) => id))
export const mapAnchor = (p: Place) => (assisted.has(p.id) ? reception : p)
export const mapButtonName = (p: Place) => (assisted.has(p.id) ? 'Reception for ' + p.name : p.name)
const shortLabels: Record<string, string> = {
  rooms: 'Rooms',
  parkingOne: 'P1',
  parkingTwo: 'P2',
  parkingThree: 'P3',
  gateCars: 'Gate cars',
  busParking: 'Buses',
  golfCarts: 'Golf carts',
}
export const mapLabel = (p: Place) => shortLabels[p.id] ?? mapAnchor(p).name
// One name per meeting point. The transport team confirms actual buggy access.
export const buggyPlaces = places.filter((p) => p.rank < 3 && p.id !== 'tanatan')
export const findPlace = (id: string) => places.find((p) => p.id === id)
export const desk = 'tel:+912942669001'
