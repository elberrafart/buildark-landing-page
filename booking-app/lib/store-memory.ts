/**
 * In-memory store, used only when DATABASE_URL is not set (local dev without a
 * database). Everything here is lost when the process restarts.
 * Initialized from JSON seed files in /data/.
 */

import { EventType, Availability, BlockedDate, BlockedTime, Booking } from './types'

// ---------------------------------------------------------------------------
// Initialize in-memory Maps from seed JSON files
// ---------------------------------------------------------------------------

function loadSeedData<T>(filename: string): T[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const data = require(`../data/${filename}`)
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

const eventTypesMap = new Map<string, EventType>(
  loadSeedData<EventType>('event-types.json').map((et) => [et.id, et])
)

const availabilityMap = new Map<number, Availability>(
  loadSeedData<Availability>('availability.json').map((a) => [a.day_of_week, a])
)

const blockedDatesMap = new Map<string, BlockedDate>(
  loadSeedData<BlockedDate>('blocked-dates.json').map((bd) => [bd.id, bd])
)

const bookingsMap = new Map<string, Booking>(
  loadSeedData<Booking>('bookings.json').map((b) => [b.id, b])
)

// ---------------------------------------------------------------------------
// Event Types
// ---------------------------------------------------------------------------

export async function getEventTypes(): Promise<EventType[]> {
  return Array.from(eventTypesMap.values())
}

export async function getEventTypeBySlug(slug: string): Promise<EventType | null> {
  for (const et of eventTypesMap.values()) {
    if (et.slug === slug) return et
  }
  return null
}

export async function getEventTypeById(id: string): Promise<EventType | null> {
  return eventTypesMap.get(id) ?? null
}

export async function createEventType(
  data: Omit<EventType, 'id' | 'created_at'>
): Promise<EventType> {
  const et: EventType = {
    ...data,
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  }
  eventTypesMap.set(et.id, et)
  return et
}

export async function updateEventType(
  id: string,
  data: Partial<EventType>
): Promise<EventType | null> {
  const existing = eventTypesMap.get(id)
  if (!existing) return null
  const updated: EventType = { ...existing, ...data, id }
  eventTypesMap.set(id, updated)
  return updated
}

export async function deleteEventType(id: string): Promise<boolean> {
  return eventTypesMap.delete(id)
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

export async function getAvailability(): Promise<Availability[]> {
  return Array.from(availabilityMap.values()).sort((a, b) => a.day_of_week - b.day_of_week)
}

export async function upsertAvailability(
  day_of_week: number,
  data: Partial<Availability>
): Promise<Availability> {
  const existing = availabilityMap.get(day_of_week)
  const updated: Availability = existing
    ? { ...existing, ...data, day_of_week }
    : {
        id: crypto.randomUUID(),
        day_of_week,
        start_time: '09:00',
        end_time: '17:00',
        is_active: false,
        ...data,
      }
  availabilityMap.set(day_of_week, updated)
  return updated
}

// ---------------------------------------------------------------------------
// Blocked Dates
// ---------------------------------------------------------------------------

export async function getBlockedDates(): Promise<BlockedDate[]> {
  return Array.from(blockedDatesMap.values()).sort((a, b) => a.date.localeCompare(b.date))
}

export async function addBlockedDate(date: string, reason?: string): Promise<BlockedDate> {
  const bd: BlockedDate = {
    id: crypto.randomUUID(),
    date,
    reason,
    created_at: new Date().toISOString(),
  }
  blockedDatesMap.set(bd.id, bd)
  return bd
}

export async function removeBlockedDate(id: string): Promise<boolean> {
  return blockedDatesMap.delete(id)
}

export async function isDateBlocked(date: string): Promise<boolean> {
  for (const bd of blockedDatesMap.values()) {
    if (bd.date === date) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Blocked Times
// ---------------------------------------------------------------------------

const blockedTimesMap = new Map<string, BlockedTime>()

export async function getBlockedTimes(): Promise<BlockedTime[]> {
  return Array.from(blockedTimesMap.values()).sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export async function addBlockedTime(
  data: Omit<BlockedTime, 'id' | 'created_at'>
): Promise<BlockedTime> {
  const bt: BlockedTime = { ...data, id: crypto.randomUUID(), created_at: new Date().toISOString() }
  blockedTimesMap.set(bt.id, bt)
  return bt
}

export async function removeBlockedTime(id: string): Promise<boolean> {
  return blockedTimesMap.delete(id)
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

export async function getBookings(status?: string): Promise<Booking[]> {
  const all = Array.from(bookingsMap.values())
  if (status) return all.filter((b) => b.status === status)
  return all
}

export async function getBookingById(id: string): Promise<Booking | null> {
  return bookingsMap.get(id) ?? null
}

export async function getBookingByToken(token: string): Promise<Booking | null> {
  for (const b of bookingsMap.values()) {
    if (b.cancellation_token === token) return b
  }
  return null
}

/** Confirmed bookings that overlap [start, end) (ISO8601 UTC). */
export async function getBookingsInRange(start: string, end: string): Promise<Booking[]> {
  const s = Date.parse(start)
  const e = Date.parse(end)
  return Array.from(bookingsMap.values()).filter(
    (b) => b.status === 'confirmed' && Date.parse(b.start_time) < e && Date.parse(b.end_time) > s
  )
}

export async function createBooking(
  data: Omit<Booking, 'id' | 'cancellation_token' | 'created_at'>
): Promise<Booking> {
  const booking: Booking = {
    ...data,
    id: crypto.randomUUID(),
    cancellation_token: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  }
  bookingsMap.set(booking.id, booking)
  return booking
}

export async function updateBooking(id: string, data: Partial<Booking>): Promise<Booking | null> {
  const existing = bookingsMap.get(id)
  if (!existing) return null
  const updated: Booking = { ...existing, ...data, id }
  bookingsMap.set(id, updated)
  return updated
}

export async function upsertPersonFromBooking(_booking: Booking): Promise<void> {
  // No CRM without a database.
}
