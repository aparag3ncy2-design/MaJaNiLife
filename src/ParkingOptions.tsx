import { CaretRight } from './icons'
import { mapLabel, parkingOptions, parkingOverview, type Place } from './places'
import './parking.css'

export function ParkingOptions({
  place,
  select,
}: {
  place: Place
  select: (place: Place) => void
}) {
  if (place.id !== 'parking') {
    if (!parkingOptions.some(({ id }) => id === place.id)) return null
    return (
      <button className="parking-back" onClick={() => select(parkingOverview)}>
        <CaretRight size={15} aria-hidden /> All parking
      </button>
    )
  }
  return (
    <div className="parking-options" role="group" aria-label="Parking areas">
      {parkingOptions.map((option) => (
        <button
          key={option.id}
          aria-label={option.name}
          onClick={() => select(option)}
        >
          <option.symbol size={18} aria-hidden />
          {option.id.startsWith('parking') ? option.name : mapLabel(option)}
        </button>
      ))}
    </div>
  )
}
