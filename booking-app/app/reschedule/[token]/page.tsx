'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { toZonedTime } from 'date-fns-tz'
import { Booking, EventType } from '@/lib/types'
import SlotPicker, { TimeSlot, detectTimezone } from '@/components/SlotPicker'
import { buildGoogleCalendarUrl } from '@/lib/calendar-links'

function formatRange(start: string, end: string, tz: string): string {
  try {
    const s = toZonedTime(parseISO(start), tz)
    const e = toZonedTime(parseISO(end), tz)
    return `${format(s, 'EEEE, MMMM d, yyyy')} · ${format(s, 'h:mm a')}–${format(e, 'h:mm a')}`
  } catch {
    return start
  }
}

export default function ReschedulePage() {
  const params = useParams()
  const token = params.token as string

  const [booking, setBooking] = useState<Booking | null>(null)
  const [eventType, setEventType] = useState<EventType | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [timezone, setTimezone] = useState<string>(detectTimezone)
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<Booking | null>(null)

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await fetch(`/api/public/bookings/by-token/${token}`)
        if (!res.ok) {
          setNotFound(true)
          return
        }
        const b: Booking = await res.json()
        setBooking(b)
        if (b.timezone) setTimezone(b.timezone)
        const etRes = await fetch(`/api/public/event-types?id=${b.event_type_id}`)
        if (etRes.ok) setEventType(await etRes.json())
      } catch {
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [token])

  const handleReschedule = async () => {
    if (!booking || !selectedSlot) return
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`/api/bookings/${booking.id}/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          startTime: selectedSlot.start,
          endTime: selectedSlot.end,
          timezone,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Failed to reschedule. Please try again.')
        return
      }
      setDone(data.booking as Booking)
    } catch {
      setError('An unexpected error occurred. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const TopBar = (
    <div className="bg-navy py-4 px-6">
      <div className="max-w-4xl mx-auto">
        <a href="/" className="font-syne text-lg font-bold tracking-widest text-teal uppercase">BuildArk</a>
      </div>
    </div>
  )

  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-teal border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (notFound || !booking) {
    return (
      <div className="min-h-screen bg-surface">
        {TopBar}
        <main className="max-w-xl mx-auto px-4 py-12 text-center">
          <h1 className="font-syne text-3xl font-bold text-navy mb-3">Booking Not Found</h1>
          <p className="text-muted mb-8">This link is invalid or has expired.</p>
          <a href="/" className="text-teal-dark hover:underline font-semibold">← Book a new session</a>
        </main>
      </div>
    )
  }

  if (booking.status === 'cancelled') {
    return (
      <div className="min-h-screen bg-surface">
        {TopBar}
        <main className="max-w-xl mx-auto px-4 py-12 text-center">
          <h1 className="font-syne text-3xl font-bold text-navy mb-3">This booking was cancelled</h1>
          <p className="text-muted mb-8">A cancelled booking can&apos;t be moved, but you can book a new time.</p>
          <a href="/" className="inline-block px-8 py-3 bg-teal text-white font-syne font-bold rounded-lg hover:bg-teal-dark transition-colors">
            Book a new session
          </a>
        </main>
      </div>
    )
  }

  if (new Date(booking.end_time).getTime() < Date.now()) {
    return (
      <div className="min-h-screen bg-surface">
        {TopBar}
        <main className="max-w-xl mx-auto px-4 py-12 text-center">
          <h1 className="font-syne text-3xl font-bold text-navy mb-3">This booking already happened</h1>
          <p className="text-muted mb-8">Past bookings can&apos;t be rescheduled. Want to talk again?</p>
          <a href="/" className="inline-block px-8 py-3 bg-teal text-white font-syne font-bold rounded-lg hover:bg-teal-dark transition-colors">
            Book a new session
          </a>
        </main>
      </div>
    )
  }

  if (done) {
    return (
      <div className="min-h-screen bg-surface">
        {TopBar}
        <main className="max-w-xl mx-auto px-4 py-12 text-center">
          <div className="w-20 h-20 bg-teal-light rounded-full flex items-center justify-center mx-auto mb-6">
            <svg className="w-10 h-10 text-teal" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="font-syne text-3xl font-bold text-navy mb-3">Rescheduled!</h1>
          <p className="text-muted mb-8">Your new time is confirmed. An updated confirmation is on its way to your email.</p>
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 text-left mb-6">
            {eventType && (
              <div className="flex items-center gap-2 mb-3">
                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: eventType.color }} />
                <h2 className="font-syne font-bold text-navy">{eventType.name}</h2>
              </div>
            )}
            <p className="text-navy font-medium text-sm">{formatRange(done.start_time, done.end_time, done.timezone)}</p>
            <p className="text-muted text-xs mt-1">{done.timezone.replace(/_/g, ' ')}</p>
          </div>
          {done.meet_link && (
            <a
              href={done.meet_link}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 bg-teal text-white font-syne font-bold rounded-lg hover:bg-teal-dark transition-colors mb-3"
            >
              Join Zoho Meeting
            </a>
          )}
          {eventType && (
            <a
              href={buildGoogleCalendarUrl(done, eventType)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 bg-white border-2 border-gray-200 hover:border-teal text-navy font-semibold rounded-lg transition-colors mb-3"
            >
              Add new time to Google Calendar
            </a>
          )}
          <a href="/" className="block w-full py-3 bg-navy text-white font-syne font-bold rounded-lg hover:bg-navy/90 transition-colors">
            Back to Home
          </a>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface">
      {TopBar}
      <main className="max-w-4xl mx-auto px-4 py-8">
        <h1 className="font-syne text-2xl md:text-3xl font-bold text-navy mb-2">Reschedule your booking</h1>
        <p className="text-muted mb-6">Pick a new time below. Your current slot is released once the new one is confirmed.</p>

        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 mb-6">
          <p className="text-xs font-semibold text-muted uppercase tracking-wide mb-1">Currently booked</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {eventType && (
              <span className="flex items-center gap-2 font-syne font-bold text-navy">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: eventType.color }} />
                {eventType.name}
              </span>
            )}
            <span className="text-navy text-sm">{formatRange(booking.start_time, booking.end_time, timezone)}</span>
            <span className="text-muted text-xs">({timezone.replace(/_/g, ' ')})</span>
          </div>
        </div>

        {eventType ? (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <SlotPicker
              eventType={eventType}
              timezone={timezone}
              onTimezoneChange={setTimezone}
              selectedSlot={selectedSlot}
              onSelectSlot={setSelectedSlot}
              ignoreBookingId={booking.id}
              currentStart={booking.start_time}
            />
            {error && (
              <div className="mx-4 mb-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3">
                {error}
              </div>
            )}
            <div className="p-4 border-t border-gray-100 flex flex-col sm:flex-row sm:justify-between gap-3">
              <a
                href={`/cancel/${token}`}
                className="text-sm text-muted hover:text-red-500 transition-colors self-center"
              >
                Cancel this booking instead
              </a>
              <button
                onClick={handleReschedule}
                disabled={!selectedSlot || submitting}
                className="px-6 py-2.5 bg-amber text-navy font-syne font-bold rounded-lg hover:bg-amber-dark transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {submitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-navy border-t-transparent rounded-full animate-spin" />
                    Rescheduling...
                  </>
                ) : (
                  'Confirm new time'
                )}
              </button>
            </div>
          </div>
        ) : (
          <p className="text-muted text-sm">This session type is no longer available. Please <a href="/" className="text-teal-dark underline">book a new session</a>.</p>
        )}
      </main>
    </div>
  )
}
