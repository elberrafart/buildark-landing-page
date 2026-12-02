import { NextRequest, NextResponse } from 'next/server'
import { getBookingById, updateBooking, getEventTypeById } from '@/lib/store'
import { createZohoEvent, deleteZohoEvent } from '@/lib/zoho'
import { getTokens } from '@/lib/token-store'
import { isSlotAvailable } from '@/lib/slots'
import { sendRescheduleEmails } from '@/lib/email'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const { id } = params

  let body: { token?: string; startTime?: string; endTime?: string; timezone?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { token, startTime, endTime, timezone } = body
  if (!token || !startTime || !endTime) {
    return NextResponse.json({ error: 'Missing token, startTime or endTime' }, { status: 400 })
  }

  const booking = await getBookingById(id)
  if (!booking) {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
  }
  if (booking.cancellation_token !== token) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 403 })
  }
  if (booking.status !== 'confirmed') {
    return NextResponse.json({ error: 'Only confirmed bookings can be rescheduled' }, { status: 400 })
  }
  if (new Date(booking.end_time).getTime() < Date.now()) {
    return NextResponse.json({ error: 'This booking has already happened' }, { status: 400 })
  }
  if (new Date(startTime).getTime() === new Date(booking.start_time).getTime()) {
    return NextResponse.json({ error: 'That is already your booked time' }, { status: 400 })
  }

  const eventType = await getEventTypeById(booking.event_type_id)
  if (!eventType) {
    return NextResponse.json({ error: 'Event type not found' }, { status: 404 })
  }

  const available = await isSlotAvailable({
    eventTypeId: eventType.id,
    start: startTime,
    end: endTime,
    ignoreBookingId: booking.id,
  })
  if (!available) {
    return NextResponse.json(
      { error: 'That time is no longer available. Please pick another slot.' },
      { status: 409 }
    )
  }

  const previousStart = booking.start_time
  let updated = await updateBooking(id, {
    start_time: startTime,
    end_time: endTime,
    timezone: timezone || booking.timezone,
    rescheduled_from: previousStart,
    rescheduled_at: new Date().toISOString(),
  })
  if (!updated) {
    return NextResponse.json({ error: 'Failed to update booking' }, { status: 500 })
  }

  // Move the calendar event: delete the old one, create a new one (with a fresh
  // Zoho Meeting link for the new time). Non-blocking.
  try {
    const tokens = await getTokens()
    if (tokens?.calendar_id) {
      if (booking.zoho_event_id) {
        await deleteZohoEvent(tokens.calendar_id, booking.zoho_event_id)
      }
      const description = [
        `Booking with ${updated.booker_name} (${updated.booker_email})`,
        updated.booker_notes ? `Notes: ${updated.booker_notes}` : '',
        'Rescheduled by the client.',
      ].filter(Boolean).join('\n')

      const { eventId, meetLink } = await createZohoEvent({
        calendarId: tokens.calendar_id,
        title: `${eventType.name} — ${updated.booker_name}`,
        start: startTime,
        end: endTime,
        description,
        attendeeEmail: updated.booker_email,
        attendeeName: updated.booker_name,
        timezone: updated.timezone,
      })
      const withEvent = await updateBooking(id, {
        zoho_event_id: eventId || undefined,
        meet_link: meetLink ?? updated.meet_link,
      })
      if (withEvent) updated = withEvent
    }
  } catch (err) {
    console.error('[api/reschedule] Zoho update failed (continuing):', err)
    // The old event is gone (or never existed); make sure we don't keep a stale id.
    const cleared = await updateBooking(id, { zoho_event_id: undefined })
    if (cleared) updated = cleared
  }

  try {
    await sendRescheduleEmails(updated, eventType, previousStart)
  } catch (err) {
    console.error('[api/reschedule] Emails failed (continuing):', err)
  }

  return NextResponse.json({ success: true, booking: updated })
}
