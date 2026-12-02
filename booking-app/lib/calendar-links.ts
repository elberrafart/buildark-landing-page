import { format, parseISO } from 'date-fns'
import { toZonedTime } from 'date-fns-tz'
import { Booking, EventType } from './types'

/**
 * "Add to Google Calendar" URL for a booking. Includes the Zoho Meeting join
 * link as the event location and in the description so it shows up in the
 * attendee's own calendar.
 */
export function buildGoogleCalendarUrl(booking: Booking, eventType: EventType): string {
  const startLocal = toZonedTime(parseISO(booking.start_time), booking.timezone)
  const endLocal = toZonedTime(parseISO(booking.end_time), booking.timezone)
  const fmt = (d: Date) => format(d, "yyyyMMdd'T'HHmmss")

  const details = [
    eventType.description,
    booking.meet_link ? `Join Zoho Meeting: ${booking.meet_link}` : '',
    booking.booker_notes ? `Notes: ${booking.booker_notes}` : '',
  ].filter(Boolean).join('\n\n')

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${eventType.name} with Raz (BuildArk)`,
    dates: `${fmt(startLocal)}/${fmt(endLocal)}`,
    details,
    ctz: booking.timezone,
  })
  if (booking.meet_link) params.set('location', booking.meet_link)

  return `https://calendar.google.com/calendar/render?${params.toString()}`
}
