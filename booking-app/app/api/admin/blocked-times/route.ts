import { NextRequest, NextResponse } from 'next/server'
import { verifySessionToken } from '@/lib/auth'
import { getBlockedTimes, addBlockedTime, removeBlockedTime } from '@/lib/store'

export const dynamic = 'force-dynamic'

function requireAdmin(request: NextRequest): boolean {
  const cookie = request.cookies.get('admin_session')
  if (!cookie?.value) return false
  return verifySessionToken(cookie.value)
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export async function GET(request: NextRequest) {
  if (!requireAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return NextResponse.json(await getBlockedTimes())
}

export async function POST(request: NextRequest) {
  if (!requireAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { date?: string; day_of_week?: number; start_time?: string; end_time?: string; reason?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { date, day_of_week, start_time, end_time, reason } = body

  const hasDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
  const hasDow = typeof day_of_week === 'number' && day_of_week >= 0 && day_of_week <= 6
  if (hasDate === hasDow) {
    return NextResponse.json({ error: 'Provide either date (YYYY-MM-DD) or day_of_week (0-6)' }, { status: 400 })
  }
  if (!start_time || !end_time || !TIME_RE.test(start_time) || !TIME_RE.test(end_time)) {
    return NextResponse.json({ error: 'start_time and end_time must be HH:MM' }, { status: 400 })
  }
  if (start_time >= end_time) {
    return NextResponse.json({ error: 'end_time must be after start_time' }, { status: 400 })
  }

  const created = await addBlockedTime({
    date: hasDate ? date : undefined,
    day_of_week: hasDow ? day_of_week : undefined,
    start_time,
    end_time,
    reason: reason?.trim() || undefined,
  })
  return NextResponse.json(created, { status: 201 })
}

export async function DELETE(request: NextRequest) {
  if (!requireAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Missing id query param' }, { status: 400 })
  const deleted = await removeBlockedTime(id)
  if (!deleted) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ success: true })
}
