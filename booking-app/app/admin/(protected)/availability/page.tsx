'use client'

import { useEffect, useState } from 'react'
import { Availability, BlockedDate, BlockedTime } from '@/lib/types'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function TimeInput({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  return (
    <input
      type="time"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
    />
  )
}

export default function AvailabilityPage() {
  const [availability, setAvailability] = useState<Availability[]>([])
  const [blockedDates, setBlockedDates] = useState<BlockedDate[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<number | null>(null)
  const [newBlockDate, setNewBlockDate] = useState('')
  const [newBlockReason, setNewBlockReason] = useState('')
  const [addingBlock, setAddingBlock] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)

  // Blocked time ranges
  const [blockedTimes, setBlockedTimes] = useState<BlockedTime[]>([])
  const [btMode, setBtMode] = useState<'date' | 'weekly'>('date')
  const [btDate, setBtDate] = useState('')
  const [btDow, setBtDow] = useState(1)
  const [btStart, setBtStart] = useState('12:00')
  const [btEnd, setBtEnd] = useState('13:00')
  const [btReason, setBtReason] = useState('')
  const [btError, setBtError] = useState('')
  const [addingBt, setAddingBt] = useState(false)
  const [removingBtId, setRemovingBtId] = useState<string | null>(null)

  useEffect(() => {
    fetchData()
  }, [])

  const fetchData = async () => {
    setLoading(true)
    try {
      const [availRes, blockedRes, btRes] = await Promise.all([
        fetch('/api/admin/availability'),
        fetch('/api/admin/blocked-dates'),
        fetch('/api/admin/blocked-times'),
      ])
      if (availRes.ok) setAvailability(await availRes.json())
      if (blockedRes.ok) setBlockedDates(await blockedRes.json())
      if (btRes.ok) setBlockedTimes(await btRes.json())
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  const saveAvailability = async (day_of_week: number, data: Partial<Availability>) => {
    setSaving(day_of_week)
    try {
      const res = await fetch('/api/admin/availability', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ day_of_week, ...data }),
      })
      if (res.ok) {
        const updated: Availability = await res.json()
        setAvailability((prev) => prev.map((a) => a.day_of_week === day_of_week ? updated : a))
      }
    } catch (err) {
      console.error(err)
    } finally {
      setSaving(null)
    }
  }

  const addBlockedDate = async () => {
    if (!newBlockDate) return
    setAddingBlock(true)
    try {
      const res = await fetch('/api/admin/blocked-dates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: newBlockDate, reason: newBlockReason || undefined }),
      })
      if (res.ok) {
        const bd: BlockedDate = await res.json()
        setBlockedDates((prev) => [...prev, bd].sort((a, b) => a.date.localeCompare(b.date)))
        setNewBlockDate('')
        setNewBlockReason('')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setAddingBlock(false)
    }
  }

  const removeBlockedDate = async (id: string) => {
    setRemovingId(id)
    try {
      const res = await fetch(`/api/admin/blocked-dates?id=${id}`, { method: 'DELETE' })
      if (res.ok) setBlockedDates((prev) => prev.filter((bd) => bd.id !== id))
    } catch (err) {
      console.error(err)
    } finally {
      setRemovingId(null)
    }
  }

  const addBlockedTime = async () => {
    setBtError('')
    if (btMode === 'date' && !btDate) { setBtError('Pick a date.'); return }
    if (btStart >= btEnd) { setBtError('End time must be after start time.'); return }
    setAddingBt(true)
    try {
      const res = await fetch('/api/admin/blocked-times', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(btMode === 'date' ? { date: btDate } : { day_of_week: btDow }),
          start_time: btStart,
          end_time: btEnd,
          reason: btReason || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setBtError(data.error ?? 'Could not add block.'); return }
      setBlockedTimes((prev) => [...prev, data as BlockedTime])
      setBtDate('')
      setBtReason('')
    } catch (err) {
      console.error(err)
      setBtError('Could not add block.')
    } finally {
      setAddingBt(false)
    }
  }

  const removeBlockedTime = async (id: string) => {
    setRemovingBtId(id)
    try {
      const res = await fetch(`/api/admin/blocked-times?id=${id}`, { method: 'DELETE' })
      if (res.ok) setBlockedTimes((prev) => prev.filter((bt) => bt.id !== id))
    } catch (err) {
      console.error(err)
    } finally {
      setRemovingBtId(null)
    }
  }

  const describeBlockedTime = (bt: BlockedTime): string => {
    const fmt = (t: string) => {
      const [h, m] = t.split(':').map(Number)
      const ampm = h >= 12 ? 'PM' : 'AM'
      const hh = h % 12 === 0 ? 12 : h % 12
      return `${hh}:${String(m).padStart(2, '0')} ${ampm}`
    }
    const when = bt.date
      ? new Date(bt.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
      : `Every ${DAY_NAMES[bt.day_of_week ?? 0]}`
    return `${when} · ${fmt(bt.start_time)}–${fmt(bt.end_time)}`
  }

  const getAvail = (dow: number): Availability => {
    return availability.find((a) => a.day_of_week === dow) ?? {
      id: '',
      day_of_week: dow,
      start_time: '09:00',
      end_time: '17:00',
      is_active: false,
    }
  }

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-teal border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="p-8 max-w-3xl">
      <div className="mb-8">
        <h1 className="font-syne text-2xl font-bold text-navy">Availability</h1>
        <p className="text-muted text-sm mt-1">Set your weekly hours, block whole dates, or block specific time ranges. All times are America/Los_Angeles (PST/PDT).</p>
        <p className="text-muted text-xs mt-2">Tip: anything already on your Zoho calendar also blocks those times automatically.</p>
      </div>

      {/* Weekly schedule */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden mb-8">
        <div className="px-6 py-4 border-b border-gray-100">
          <h2 className="font-syne font-bold text-navy">Weekly Hours</h2>
        </div>
        <div className="divide-y divide-gray-50">
          {[0, 1, 2, 3, 4, 5, 6].map((dow) => {
            const avail = getAvail(dow)
            return (
              <div key={dow} className="flex items-center gap-4 px-6 py-4">
                {/* Toggle */}
                <button
                  onClick={() => saveAvailability(dow, { is_active: !avail.is_active, start_time: avail.start_time, end_time: avail.end_time })}
                  disabled={saving === dow}
                  className={[
                    'relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0',
                    avail.is_active ? 'bg-teal' : 'bg-gray-300',
                    saving === dow ? 'opacity-50' : '',
                  ].join(' ')}
                >
                  <span className={[
                    'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
                    avail.is_active ? 'translate-x-6' : 'translate-x-1',
                  ].join(' ')} />
                </button>

                {/* Day name */}
                <span className={[
                  'w-28 text-sm font-medium',
                  avail.is_active ? 'text-navy' : 'text-muted',
                ].join(' ')}>
                  {DAY_NAMES[dow]}
                </span>

                {/* Time range */}
                {avail.is_active ? (
                  <div className="flex items-center gap-2">
                    <TimeInput
                      value={avail.start_time}
                      onChange={(v) => saveAvailability(dow, { ...avail, start_time: v })}
                    />
                    <span className="text-muted text-sm">to</span>
                    <TimeInput
                      value={avail.end_time}
                      onChange={(v) => saveAvailability(dow, { ...avail, end_time: v })}
                    />
                    {saving === dow && (
                      <div className="w-4 h-4 border-2 border-teal border-t-transparent rounded-full animate-spin" />
                    )}
                  </div>
                ) : (
                  <span className="text-muted text-sm">Unavailable</span>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Blocked dates */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100">
          <h2 className="font-syne font-bold text-navy">Blocked Dates</h2>
          <p className="text-muted text-xs mt-1">Block specific dates (holidays, vacations, etc.)</p>
        </div>

        {/* Add blocked date */}
        <div className="px-6 py-4 border-b border-gray-50">
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">Date</label>
              <input
                type="date"
                value={newBlockDate}
                onChange={(e) => setNewBlockDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
                className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
              />
            </div>
            <div className="flex-1 min-w-36">
              <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">Reason (optional)</label>
              <input
                type="text"
                value={newBlockReason}
                onChange={(e) => setNewBlockReason(e.target.value)}
                placeholder="e.g. Holiday"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
              />
            </div>
            <button
              onClick={addBlockedDate}
              disabled={!newBlockDate || addingBlock}
              className="px-4 py-2 bg-teal text-white font-semibold text-sm rounded-lg hover:bg-teal-dark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {addingBlock ? 'Adding...' : 'Block Date'}
            </button>
          </div>
        </div>

        {/* List of blocked dates */}
        <div className="divide-y divide-gray-50">
          {blockedDates.length === 0 ? (
            <p className="px-6 py-4 text-muted text-sm">No blocked dates.</p>
          ) : (
            blockedDates.map((bd) => (
              <div key={bd.id} className="flex items-center justify-between px-6 py-3">
                <div>
                  <span className="text-sm font-medium text-navy">
                    {new Date(bd.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                  </span>
                  {bd.reason && (
                    <span className="ml-2 text-xs text-muted">— {bd.reason}</span>
                  )}
                </div>
                <button
                  onClick={() => removeBlockedDate(bd.id)}
                  disabled={removingId === bd.id}
                  className="text-xs text-red-500 hover:text-red-700 font-semibold transition-colors disabled:opacity-50"
                >
                  {removingId === bd.id ? 'Removing...' : 'Remove'}
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Blocked time ranges */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden mt-8">
        <div className="px-6 py-4 border-b border-gray-100">
          <h2 className="font-syne font-bold text-navy">Blocked Times</h2>
          <p className="text-muted text-xs mt-1">Keep part of a day free: a one-off block on a date, or a weekly block like lunch every Tuesday.</p>
        </div>

        <div className="px-6 py-4 border-b border-gray-50">
          <div className="flex gap-2 mb-3">
            {(['date', 'weekly'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setBtMode(mode)}
                className={[
                  'px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors',
                  btMode === mode ? 'bg-navy text-white border-navy' : 'bg-white text-muted border-gray-200 hover:border-gray-300',
                ].join(' ')}
              >
                {mode === 'date' ? 'One date' : 'Every week'}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            {btMode === 'date' ? (
              <div>
                <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">Date</label>
                <input
                  type="date"
                  value={btDate}
                  onChange={(e) => setBtDate(e.target.value)}
                  min={new Date().toISOString().split('T')[0]}
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">Day</label>
                <select
                  value={btDow}
                  onChange={(e) => setBtDow(Number(e.target.value))}
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-navy bg-white focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
                >
                  {DAY_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">From</label>
              <TimeInput value={btStart} onChange={setBtStart} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">To</label>
              <TimeInput value={btEnd} onChange={setBtEnd} />
            </div>
            <div className="flex-1 min-w-36">
              <label className="block text-xs font-semibold text-muted uppercase tracking-wide mb-1">Reason (optional)</label>
              <input
                type="text"
                value={btReason}
                onChange={(e) => setBtReason(e.target.value)}
                placeholder="e.g. Lunch, site visit"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-teal/40 focus:border-teal"
              />
            </div>
            <button
              onClick={addBlockedTime}
              disabled={addingBt}
              className="px-4 py-2 bg-teal text-white font-semibold text-sm rounded-lg hover:bg-teal-dark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {addingBt ? 'Adding...' : 'Block Time'}
            </button>
          </div>
          {btError && <p className="text-xs text-red-600 mt-2">{btError}</p>}
        </div>

        <div className="divide-y divide-gray-50">
          {blockedTimes.length === 0 ? (
            <p className="px-6 py-4 text-muted text-sm">No blocked times.</p>
          ) : (
            blockedTimes.map((bt) => (
              <div key={bt.id} className="flex items-center justify-between px-6 py-3">
                <div>
                  <span className="text-sm font-medium text-navy">{describeBlockedTime(bt)}</span>
                  {bt.reason && <span className="ml-2 text-xs text-muted">— {bt.reason}</span>}
                  {!bt.date && <span className="ml-2 text-[10px] uppercase tracking-wide text-teal-dark bg-teal-light px-1.5 py-0.5 rounded">weekly</span>}
                </div>
                <button
                  onClick={() => removeBlockedTime(bt.id)}
                  disabled={removingBtId === bt.id}
                  className="text-xs text-red-500 hover:text-red-700 font-semibold transition-colors disabled:opacity-50"
                >
                  {removingBtId === bt.id ? 'Removing...' : 'Remove'}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
