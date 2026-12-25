import { mapAnchor, mapLabel, type Place } from './places'
import './map-labels.css'

export function VenueIcon({ place, size }: { place: Place; size: number }) {
  return <place.symbol aria-hidden size={size} />
}
export function MapLabel({ place, shift = 0 }: { place: Place; shift?: number }) {
  const pin = mapAnchor(place)
  let variant = ''
  if (pin.id === 'parking') variant = ' parking-label'
  if (['gateCars', 'busParking', 'golfCarts'].includes(pin.id)) variant = ' vehicle-label'
  if (pin.id === 'reception' || pin.id === 'imperial') variant = ' arrival-label'
  return (
    <span className={'pin-label' + variant} style={{ transform: 'translateX(' + shift + 'px)' }}>
      <VenueIcon place={pin} size={16} />
      {mapLabel(place)}
    </span>
  )
}
export function WindRose() {
  return (
    <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden>
      <circle
        cx="24"
        cy="24"
        r="20"
        fill="none"
        stroke="currentColor"
        opacity=".56"
        strokeWidth="2"
        strokeDasharray=".8 4.436"
      />
      <text
        x="24"
        y="12"
        textAnchor="middle"
        fontFamily="var(--title)"
        fontWeight="500"
        fontSize="8"
        fill="currentColor"
      >
        N
      </text>
      <path d="M24 15 29 27 24 24.5 19 27Z" fill="currentColor" />
      <path d="M24 37 28 29 24 27 20 29Z" fill="currentColor" opacity=".5" />
    </svg>
  )
}
export function Locator() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
      <path
        d="M21 3 14 21l-2.6-8.4L3 10Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}
