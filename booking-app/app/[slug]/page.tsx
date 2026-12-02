'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { EventType } from '@/lib/types'
import SlotPicker, { TimeSlot, detectTimezone } from '@/components/SlotPicker'

function locationLabel(type: EventType['location_type']): string {
  switch (type) {
    case 'zoho_meeting': return 'Zoho Meeting'
    case 'google_meet': return 'Google Meet'
    case 'zoom': return 'Zoom'
    case 'phone': return 'Phone call'
    case 'in_person': return 'In person'
    default: return type
  }
}

export default function BookingPage() {
  const params = useParams()
  const router = useRouter()
  const slug = params.slug as string

  const [eventType, setEventType] = useState<EventType | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null)
  const [timezone, setTimezone] = useState<string>(detectTimezone)

  useEffect(() => {
    async function fetchEventType() {
      try {
        const etRes = await fetch(`/api/public/event-types?slug=${slug}`)
        if (!etRes.ok) {
          setNotFound(true)
          return
        }
        setEventType(await etRes.json())
      } catch {
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    }
    fetchEventType()
  }, [slug])

  const handleNext = () => {
    if (!selectedSlot || !eventType) return
    const qs = new URLSearchParams({ start: selectedSlot.start, end: selectedSlot.end, tz: timezone })
    router.push(`/${slug}/confirm?${qs.toString()}`)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-teal border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (notFound || !eventType) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center text-center px-6">
        <h1 className="font-syne text-3xl font-bold text-navy mb-3">Not Found</h1>
        <p className="text-muted mb-6">This booking type doesn&apos;t exist or is no longer active.</p>
        <a href="/" className="text-teal-dark hover:underline font-semibold">← Back to all sessions</a>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface">
      <div className="bg-navy py-4 px-6">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          <a href="/" className="font-syne text-lg font-bold tracking-widest text-teal uppercase">BuildArk</a>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-start gap-3 mb-8">
          <div className="w-3 h-3 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: eventType.color }} />
          <div>
            <h1 className="font-syne text-2xl md:text-3xl font-bold text-navy">{eventType.name}</h1>
            <div className="flex flex-wrap items-center gap-3 mt-1">
              <span className="flex items-center gap-1 text-sm text-muted">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {eventType.duration_minutes} min
              </span>
              <span className="text-muted text-sm">·</span>
              <span className="text-sm text-muted">{locationLabel(eventType.location_type)}</span>
            </div>
            <p className="text-muted text-sm mt-2 max-w-lg">{eventType.description}</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <SlotPicker
            eventType={eventType}
            timezone={timezone}
            onTimezoneChange={setTimezone}
            selectedSlot={selectedSlot}
            onSelectSlot={setSelectedSlot}
          />
          <div className="p-4 border-t border-gray-100 flex justify-end">
            <button
              onClick={handleNext}
              disabled={!selectedSlot}
              className="px-6 py-2.5 bg-amber text-navy font-syne font-bold rounded-lg hover:bg-amber-dark transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
            >
              Next
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-muted mt-4">
          <a href="/" className="hover:text-teal-dark transition-colors">← Back to all sessions</a>
        </p>
      </main>
    </div>
  )
}
