import { addMinutes, parseISO, isAfter, isBefore, format } from 'date-fns'
import { fromZonedTime, toZonedTime, format as formatTz } from 'date-fns-tz'
import {
  getEventTypeById,
  getAvailability,
  isDateBlocked,
  getBlockedTimes,
  getBookingsInRange,
} from './store'
import { getZohoBusyTimes } from './zoho'
import { getTokens } from './token-store'

// Availability windows are defined in this timezone
const AVAILABILITY_TZ = 'America/Los_Angeles'

export interface TimeSlot {
  start: string      // ISO8601 UTC
  end: string        // ISO8601 UTC
  startLocal: string // HH:MM in the user's requested timezone
}

export async function generateSlots(params: {
  eventTypeId: string
  date: string // YYYY-MM-DD
  timezone: string
  /** When rescheduling, the booking being moved must not block its own new slot. */
  ignoreBookingId?: string
}): Promise<TimeSlot[]> {
  const { eventTypeId, date, timezone } = params

  // 1. Load event type
  const eventType = await getEventTypeById(eventTypeId)
  if (!eventType) return []

  const { duration_minutes, buffer_before_minutes, buffer_after_minutes } = eventType

  // 2. Check if date is blocked
  const blocked = await isDateBlocked(date)
  if (blocked) return []

  // 3. Load availability for that day_of_week
  const availability = await getAvailability()
  // Parse date as local-naive to get day of week
  const [year, month, day] = date.split('-').map(Number)
  const dateLocal = new Date(year, month - 1, day)
  const dayOfWeek = dateLocal.getDay()

  const avail = availability.find((a) => a.day_of_week === dayOfWeek)
  if (!avail || !avail.is_active) return []

  // 4. Convert availability window from America/Los_Angeles to UTC
  const [startHour, startMin] = avail.start_time.split(':').map(Number)
  const [endHour, endMin] = avail.end_time.split(':').map(Number)

  // Build Date objects in the availability timezone
  const windowStartLocal = new Date(year, month - 1, day, startHour, startMin, 0)
  const windowEndLocal = new Date(year, month - 1, day, endHour, endMin, 0)

  // Convert to UTC
  const windowStartUTC = fromZonedTime(windowStartLocal, AVAILABILITY_TZ)
  const windowEndUTC = fromZonedTime(windowEndLocal, AVAILABILITY_TZ)

  // 5. Load confirmed bookings that overlap the day's window (with a margin for buffers)
  const confirmedBookings = (
    await getBookingsInRange(
      addMinutes(windowStartUTC, -(buffer_before_minutes + 60)).toISOString(),
      addMinutes(windowEndUTC, buffer_after_minutes + 60).toISOString()
    )
  ).filter((b) => b.id !== params.ignoreBookingId)

  // Busy windows from bookings (expand by buffer)
  const busyWindows: Array<{ start: Date; end: Date }> = confirmedBookings.map((b) => ({
    start: addMinutes(parseISO(b.start_time), -buffer_before_minutes),
    end: addMinutes(parseISO(b.end_time), buffer_after_minutes),
  }))

  // 5b. Raz's blocked times: one-off (by date) or weekly (by day of week), in LA time.
  //     No buffer is applied: a block means "not before this / not after this".
  const blockedTimes = await getBlockedTimes()
  for (const bt of blockedTimes) {
    const applies = bt.date ? bt.date === date : bt.day_of_week === dayOfWeek
    if (!applies) continue
    const [bh, bm] = bt.start_time.split(':').map(Number)
    const [eh, em] = bt.end_time.split(':').map(Number)
    busyWindows.push({
      start: fromZonedTime(new Date(year, month - 1, day, bh, bm, 0), AVAILABILITY_TZ),
      end: fromZonedTime(new Date(year, month - 1, day, eh, em, 0), AVAILABILITY_TZ),
    })
  }

  // 6. Try to load Zoho busy times
  try {
    const tokens = await getTokens()
    if (tokens?.calendar_id) {
      const zohoBusy = await getZohoBusyTimes(date, tokens.calendar_id)
      for (const busy of zohoBusy) {
        if (busy.start && busy.end) {
          busyWindows.push({
            start: addMinutes(parseISO(busy.start), -buffer_before_minutes),
            end: addMinutes(parseISO(busy.end), buffer_after_minutes),
          })
        }
      }
    }
  } catch (err) {
    console.error('[slots] Zoho busy times fetch failed (continuing):', err)
  }

  // 7. Generate candidate slots at duration_minutes intervals
  const slots: TimeSlot[] = []
  const now = new Date()
  let cursor = windowStartUTC

  while (isBefore(addMinutes(cursor, duration_minutes), windowEndUTC) ||
         addMinutes(cursor, duration_minutes).getTime() === windowEndUTC.getTime()) {
    const slotStart = cursor
    const slotEnd = addMinutes(cursor, duration_minutes)

    // 8. Check if slot overlaps any busy window
    // A slot is busy if: slot_start < busy_end && slot_end > busy_start
    const slotBusyStart = addMinutes(slotStart, -buffer_before_minutes)
    const slotBusyEnd = addMinutes(slotEnd, buffer_after_minutes)

    const overlaps = busyWindows.some(
      (bw) => isBefore(slotBusyStart, bw.end) && isAfter(slotBusyEnd, bw.start)
    )

    // 9. Filter out past slots if date is today
    const isPast = !isAfter(slotStart, now)

    if (!overlaps && !isPast) {
      // Convert start to the user's local timezone for display
      const startInUserTz = toZonedTime(slotStart, timezone)
      const startLocal = format(startInUserTz, 'HH:mm')

      slots.push({
        start: slotStart.toISOString(),
        end: slotEnd.toISOString(),
        startLocal,
      })
    }

    cursor = addMinutes(cursor, duration_minutes)
  }

  return slots
}

/**
 * Server-side check that a requested slot is one the app would actually offer:
 * inside working hours, not blocked, not already booked, not in the past.
 */
export async function isSlotAvailable(params: {
  eventTypeId: string
  start: string // ISO8601 UTC
  end: string   // ISO8601 UTC
  ignoreBookingId?: string
}): Promise<boolean> {
  const startDate = parseISO(params.start)
  if (isNaN(startDate.getTime()) || isNaN(parseISO(params.end).getTime())) return false
  // The slot's calendar date in the availability timezone
  const date = formatTz(toZonedTime(startDate, AVAILABILITY_TZ), 'yyyy-MM-dd', { timeZone: AVAILABILITY_TZ })
  const slots = await generateSlots({
    eventTypeId: params.eventTypeId,
    date,
    timezone: AVAILABILITY_TZ,
    ignoreBookingId: params.ignoreBookingId,
  })
  const startMs = startDate.getTime()
  const endMs = parseISO(params.end).getTime()
  return slots.some((s) => parseISO(s.start).getTime() === startMs && parseISO(s.end).getTime() === endMs)
}
