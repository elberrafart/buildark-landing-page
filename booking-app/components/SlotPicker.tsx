'use client'

import { useEffect, useState, useCallback } from 'react'
import { format, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, isToday, isBefore, startOfDay } from 'date-fns'
import { EventType, Availability, BlockedDate } from '@/lib/types'

export interface TimeSlot {
  start: string
  end: string
  startLocal: string
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Phoenix',
  'America/Anchorage',
  'Pacific/Honolulu',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
]

export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return 'America/Los_Angeles'
  }
}

interface SlotPickerProps {
  eventType: EventType
  timezone: string
  onTimezoneChange: (tz: string) => void
  selectedSlot: TimeSlot | null
  onSelectSlot: (slot: TimeSlot | null) => void
  /** When rescheduling, the booking being moved should not block its own slot. */
  ignoreBookingId?: string
  /** Highlight the slot the booker currently holds. */
  currentStart?: string
}

/**
 * Month calendar + time-slot list used by the booking page and the reschedule
 * page. Fetches availability, blocked dates and slots itself.
 */
export default function SlotPicker({
  eventType,
  timezone,
  onTimezoneChange,
  selectedSlot,
  onSelectSlot,
  ignoreBookingId,
  currentStart,
}: SlotPickerProps) {
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [availability, setAvailability] = useState<Availability[]>([])
  const [blockedDates, setBlockedDates] = useState<BlockedDate[]>([])
  const [slots, setSlots] = useState<TimeSlot[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)

  useEffect(() => {
    async function fetchPublicData() {
      try {
        const [availRes, blockedRes] = await Promise.all([
          fetch('/api/public/availability'),
          fetch('/api/public/blocked-dates'),
        ])
        if (availRes.ok) setAvailability(await availRes.json())
        if (blockedRes.ok) setBlockedDates(await blockedRes.json())
      } catch (err) {
        console.error('Failed to fetch public data:', err)
      }
    }
    fetchPublicData()
  }, [])

  const fetchSlots = useCallback(async () => {
    if (!selectedDate) return
    setSlotsLoading(true)
    onSelectSlot(null)
    try {
      const dateStr = format(selectedDate, 'yyyy-MM-dd')
      const qs = new URLSearchParams({ eventTypeId: eventType.id, date: dateStr, timezone })
      if (ignoreBookingId) qs.set('ignoreBookingId', ignoreBookingId)
      const res = await fetch(`/api/slots?${qs.toString()}`)
      if (res.ok) {
        const data = await res.json()
        setSlots(data.slots ?? [])
      } else {
        setSlots([])
      }
    } catch (err) {
      console.error('Failed to fetch slots:', err)
      setSlots([])
    } finally {
      setSlotsLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, eventType.id, timezone, ignoreBookingId])

  useEffect(() => {
    fetchSlots()
  }, [fetchSlots])

  const isDateDisabled = (date: Date): boolean => {
    if (isBefore(date, startOfDay(new Date()))) return true
    const dow = date.getDay()
    const avail = availability.find((a) => a.day_of_week === dow)
    if (!avail || !avail.is_active) return true
    const dateStr = format(date, 'yyyy-MM-dd')
    if (blockedDates.some((bd) => bd.date === dateStr)) return true
    return false
  }

  const monthDays = eachDayOfInterval({
    start: startOfMonth(currentMonth),
    end: endOfMonth(currentMonth),
  })
  const startPad = startOfMonth(currentMonth).getDay()
  const paddingDays = Array.from({ length: startPad })

  return (
    <div className="flex flex-col md:flex-row">
      {/* Left: Calendar */}
      <div className="md:w-[58%] p-6 md:p-8 border-b md:border-b-0 md:border-r border-gray-100">
        <div className="flex items-center justify-between mb-5">
          <button
            onClick={() => setCurrentMonth((m) => subMonths(m, 1))}
            disabled={isBefore(endOfMonth(subMonths(currentMonth, 1)), startOfDay(new Date()))}
            className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            aria-label="Previous month"
          >
            <svg className="w-5 h-5 text-navy" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h2 className="font-syne font-bold text-navy text-lg">{format(currentMonth, 'MMMM yyyy')}</h2>
          <button
            onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
            className="p-2 rounded-lg hover:bg-gray-100 transition-colors"
            aria-label="Next month"
          >
            <svg className="w-5 h-5 text-navy" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        <div className="grid grid-cols-7 mb-3">
          {DAYS.map((d) => (
            <div key={d} className="text-center text-[11px] font-semibold uppercase tracking-wider text-muted py-1">{d}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-y-2">
          {paddingDays.map((_, i) => <div key={`pad-${i}`} />)}
          {monthDays.map((day) => {
            const disabled = isDateDisabled(day)
            const selected = selectedDate ? isSameDay(day, selectedDate) : false
            const today = isToday(day)
            const inMonth = isSameMonth(day, currentMonth)
            return (
              <button
                key={day.toISOString()}
                disabled={disabled || !inMonth}
                onClick={() => {
                  setSelectedDate(day)
                  setSlots([])
                }}
                className={[
                  'w-10 h-10 mx-auto flex items-center justify-center rounded-full text-sm font-medium transition-all',
                  !inMonth ? 'opacity-0 pointer-events-none' : '',
                  disabled ? 'text-gray-300 cursor-not-allowed' : 'cursor-pointer',
                  selected
                    ? 'bg-teal text-white font-bold shadow-md'
                    : today && !disabled
                      ? 'bg-teal-light text-teal-dark font-bold'
                      : !disabled
                        ? 'text-navy hover:bg-teal-light hover:text-teal-dark'
                        : '',
                ].join(' ')}
              >
                {format(day, 'd')}
              </button>
            )
          })}
        </div>

        <div className="mt-8 pt-5 border-t border-gray-100">
          <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1.5">Timezone</label>
          <select
            value={timezone}
            onChange={(e) => onTimezoneChange(e.target.value)}
            className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 text-navy bg-white focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
            ))}
            {!TIMEZONES.includes(timezone) && (
              <option value={timezone}>{timezone.replace(/_/g, ' ')}</option>
            )}
          </select>
        </div>
      </div>

      {/* Right: Time slots */}
      <div className="md:w-[42%] p-6 md:p-8">
        {!selectedDate ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8">
            <svg className="w-12 h-12 text-gray-200 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-muted text-sm">Select a date to see available times</p>
          </div>
        ) : (
          <>
            <h3 className="font-syne font-bold text-navy text-lg mb-4">{format(selectedDate, 'EEEE, MMM d')}</h3>
            {slotsLoading ? (
              <div className="space-y-2">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="h-10 bg-gray-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : slots.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-muted text-sm">No available times on this day.</p>
                <p className="text-muted text-xs mt-1">Try selecting a different date.</p>
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto max-h-96 pr-1">
                {slots.map((slot) => {
                  const isCurrent = currentStart ? new Date(currentStart).getTime() === new Date(slot.start).getTime() : false
                  return (
                    <button
                      key={slot.start}
                      onClick={() => onSelectSlot(slot)}
                      disabled={isCurrent}
                      className={[
                        'w-full py-3 px-4 rounded-lg text-sm font-semibold border-2 transition-all text-center',
                        isCurrent
                          ? 'bg-gray-50 border-gray-200 text-muted cursor-not-allowed'
                          : selectedSlot?.start === slot.start
                            ? 'bg-teal border-teal text-white shadow-md'
                            : 'bg-white border-gray-200 text-navy hover:border-teal hover:text-teal-dark',
                      ].join(' ')}
                    >
                      {slot.startLocal}{isCurrent ? ' · current' : ''}
                    </button>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
