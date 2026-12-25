export const teams = ['planner', 'hospitality', 'hotel', 'mart', 'transport', 'medical', 'delivery', 'eventOwner'] as const
export type Team = (typeof teams)[number]
export type Side = 'bride' | 'groom' | 'both'
export type Transfer = {
  time?: string
  pickup?: string
  driver?: string
  phone?: string
  vehicle?: string
}
export type Stay = {
  mobile?: string
  family?: string
  side?: Side
  intro?: string
  wing?: string
  roomPlaceId?: string
  checkout?: string
  wifi?: string
  arrival?: Transfer
  departure?: Transfer
  shareRoom?: boolean
  rsvp?: 'yes' | 'no' | 'maybe'
}
export const requestTypes = {
  buggy: 'transport',
  transfer: 'transport',
  housekeeping: 'hotel',
  towels: 'hotel',
  luggage: 'hotel',
  checkout: 'hotel',
  medical: 'medical',
  lost: 'hospitality',
  special: 'hospitality',
  room: 'hospitality',
} as const
export type RequestKind = keyof typeof requestTypes
export type RequestDetails = {
  kind: RequestKind
  note: string
  pickup?: string
  destination?: string
}
export type StayRequest = RequestDetails & {
  id: string
  guestId: string
  name: string
  room: string
  team: Team
  createdAt: number
  updatedAt?: number
  status: 'Received' | 'Confirmed' | 'Completed' | 'Cancelled'
  assignee?: string
  reply?: string
  transport?: Transfer
}
export type EventChange = {
  id: string
  timeLabel?: string
  venue?: string
  placeId?: string
  menu?: string
  dressCode?: string
  wardrobeUrl?: string
  endLabel?: string
}
export type Announcement = { id: string; message: string; createdAt: number }
export type Settings = {
  contacts?: Partial<Record<'hospitality' | 'reception' | 'transport' | 'medical', string>>
  martOpen?: string
  martClose?: string
  martPaused?: boolean
}
export type WeddingData = {
  settings?: Settings
  requests?: StayRequest[]
  updates?: EventChange[]
  announcements?: Announcement[]
}
export type WeddingCommand =
  | { action: 'rsvp'; rsvp: 'yes' | 'no' | 'maybe' }
  | { action: 'request'; requestId?: string; request: RequestDetails }
  | {
      action: 'updateRequest'
      id: string
      status: StayRequest['status']
      assignee?: string
      reply?: string
      transport?: Transfer
    }
  | { action: 'saveStay'; id: string; stay: Stay }
  | { action: 'saveEvent'; event: EventChange; message?: string }
  | { action: 'announce'; message: string; requestId: string; scheduledFor?: number }
  | { action: 'cancelAnnouncement'; id: string }
  | { action: 'settings'; settings: Settings }
  | { action: 'assign'; id: string; assignee: string }
