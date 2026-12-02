/**
 * Postgres (Neon) store. Used whenever DATABASE_URL is set.
 * Tables are created on first use (see lib/db.ts) and seeded from /data/*.json
 * when empty, so an existing deployment keeps its event types and hours.
 */

import { sql, ensureSchema } from './db'
import { EventType, Availability, BlockedDate, BlockedTime, Booking } from './types'

let seeded: Promise<void> | null = null

function loadSeedData<T>(filename: string): T[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const data = require(`../data/${filename}`)
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

async function ready(): Promise<void> {
  await ensureSchema()
  if (!seeded) {
    seeded = (async () => {
      const q = sql()
      const [{ n: etCount }] = await q`select count(*)::int as n from booking_event_types`
      if (etCount === 0) {
        for (const et of loadSeedData<EventType>('event-types.json')) {
          await q`insert into booking_event_types
            (id, slug, name, description, duration_minutes, buffer_before_minutes, buffer_after_minutes, color, is_active, location_type, location_details, created_at)
            values (${et.id}, ${et.slug}, ${et.name}, ${et.description ?? ''}, ${et.duration_minutes}, ${et.buffer_before_minutes ?? 0}, ${et.buffer_after_minutes ?? 0}, ${et.color ?? '#00B4D8'}, ${et.is_active ?? true}, ${et.location_type ?? 'zoho_meeting'}, ${et.location_details ?? null}, ${et.created_at ?? new Date().toISOString()})
            on conflict (id) do nothing`
        }
      }
      const [{ n: avCount }] = await q`select count(*)::int as n from booking_availability`
      if (avCount === 0) {
        for (const a of loadSeedData<Availability>('availability.json')) {
          await q`insert into booking_availability (day_of_week, id, start_time, end_time, is_active)
            values (${a.day_of_week}, ${a.id}, ${a.start_time}, ${a.end_time}, ${a.is_active})
            on conflict (day_of_week) do nothing`
        }
      }
    })().catch((err) => {
      seeded = null
      throw err
    })
  }
  await seeded
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(String(v))).toISOString()
const isoOrUndef = (v: unknown): string | undefined => (v == null ? undefined : iso(v))

function toEventType(r: Row): EventType {
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    description: String(r.description ?? ''),
    duration_minutes: Number(r.duration_minutes),
    buffer_before_minutes: Number(r.buffer_before_minutes),
    buffer_after_minutes: Number(r.buffer_after_minutes),
    color: String(r.color),
    is_active: Boolean(r.is_active),
    location_type: r.location_type as EventType['location_type'],
    location_details: (r.location_details as string | null) ?? undefined,
    created_at: iso(r.created_at),
  }
}

function toAvailability(r: Row): Availability {
  return {
    id: String(r.id),
    day_of_week: Number(r.day_of_week),
    start_time: String(r.start_time),
    end_time: String(r.end_time),
    is_active: Boolean(r.is_active),
  }
}

function toBlockedDate(r: Row): BlockedDate {
  return {
    id: String(r.id),
    date: String(r.date),
    reason: (r.reason as string | null) ?? undefined,
    created_at: iso(r.created_at),
  }
}

function toBlockedTime(r: Row): BlockedTime {
  return {
    id: String(r.id),
    date: (r.date as string | null) ?? undefined,
    day_of_week: r.day_of_week == null ? undefined : Number(r.day_of_week),
    start_time: String(r.start_time),
    end_time: String(r.end_time),
    reason: (r.reason as string | null) ?? undefined,
    created_at: iso(r.created_at),
  }
}

function toBooking(r: Row): Booking {
  return {
    id: String(r.id),
    event_type_id: String(r.event_type_id),
    booker_name: String(r.booker_name),
    booker_email: String(r.booker_email),
    booker_notes: (r.booker_notes as string | null) ?? undefined,
    start_time: iso(r.start_time),
    end_time: iso(r.end_time),
    timezone: String(r.timezone),
    status: r.status as Booking['status'],
    zoho_event_id: (r.zoho_event_id as string | null) ?? undefined,
    meet_link: (r.meet_link as string | null) ?? undefined,
    cancellation_token: String(r.cancellation_token),
    rescheduled_from: isoOrUndef(r.rescheduled_from),
    rescheduled_at: isoOrUndef(r.rescheduled_at),
    created_at: iso(r.created_at),
  }
}

// ---------------------------------------------------------------------------
// Event Types
// ---------------------------------------------------------------------------

export async function getEventTypes(): Promise<EventType[]> {
  await ready()
  const rows = await sql()`select * from booking_event_types order by created_at`
  return rows.map(toEventType)
}

export async function getEventTypeBySlug(slug: string): Promise<EventType | null> {
  await ready()
  const rows = await sql()`select * from booking_event_types where slug = ${slug} limit 1`
  return rows[0] ? toEventType(rows[0]) : null
}

export async function getEventTypeById(id: string): Promise<EventType | null> {
  await ready()
  const rows = await sql()`select * from booking_event_types where id = ${id} limit 1`
  return rows[0] ? toEventType(rows[0]) : null
}

export async function createEventType(
  data: Omit<EventType, 'id' | 'created_at'>
): Promise<EventType> {
  await ready()
  const id = crypto.randomUUID()
  const rows = await sql()`insert into booking_event_types
    (id, slug, name, description, duration_minutes, buffer_before_minutes, buffer_after_minutes, color, is_active, location_type, location_details)
    values (${id}, ${data.slug}, ${data.name}, ${data.description ?? ''}, ${data.duration_minutes}, ${data.buffer_before_minutes ?? 0}, ${data.buffer_after_minutes ?? 0}, ${data.color ?? '#00B4D8'}, ${data.is_active ?? true}, ${data.location_type ?? 'zoho_meeting'}, ${data.location_details ?? null})
    returning *`
  return toEventType(rows[0])
}

export async function updateEventType(
  id: string,
  data: Partial<EventType>
): Promise<EventType | null> {
  const existing = await getEventTypeById(id)
  if (!existing) return null
  const u: EventType = { ...existing, ...data, id }
  const rows = await sql()`update booking_event_types set
      slug = ${u.slug}, name = ${u.name}, description = ${u.description ?? ''},
      duration_minutes = ${u.duration_minutes}, buffer_before_minutes = ${u.buffer_before_minutes ?? 0},
      buffer_after_minutes = ${u.buffer_after_minutes ?? 0}, color = ${u.color}, is_active = ${u.is_active},
      location_type = ${u.location_type}, location_details = ${u.location_details ?? null}
    where id = ${id} returning *`
  return rows[0] ? toEventType(rows[0]) : null
}

export async function deleteEventType(id: string): Promise<boolean> {
  await ready()
  const rows = await sql()`delete from booking_event_types where id = ${id} returning id`
  return rows.length > 0
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

export async function getAvailability(): Promise<Availability[]> {
  await ready()
  const rows = await sql()`select * from booking_availability order by day_of_week`
  return rows.map(toAvailability)
}

export async function upsertAvailability(
  day_of_week: number,
  data: Partial<Availability>
): Promise<Availability> {
  await ready()
  const current = (await sql()`select * from booking_availability where day_of_week = ${day_of_week}`)[0]
  const base: Availability = current
    ? toAvailability(current)
    : { id: crypto.randomUUID(), day_of_week, start_time: '09:00', end_time: '17:00', is_active: false }
  const u: Availability = {
    ...base,
    start_time: data.start_time ?? base.start_time,
    end_time: data.end_time ?? base.end_time,
    is_active: data.is_active ?? base.is_active,
    day_of_week,
  }
  const rows = await sql()`insert into booking_availability (day_of_week, id, start_time, end_time, is_active)
    values (${day_of_week}, ${u.id}, ${u.start_time}, ${u.end_time}, ${u.is_active})
    on conflict (day_of_week) do update set start_time = excluded.start_time, end_time = excluded.end_time, is_active = excluded.is_active
    returning *`
  return toAvailability(rows[0])
}

// ---------------------------------------------------------------------------
// Blocked Dates
// ---------------------------------------------------------------------------

export async function getBlockedDates(): Promise<BlockedDate[]> {
  await ready()
  const rows = await sql()`select * from booking_blocked_dates order by date`
  return rows.map(toBlockedDate)
}

export async function addBlockedDate(date: string, reason?: string): Promise<BlockedDate> {
  await ready()
  const rows = await sql()`insert into booking_blocked_dates (id, date, reason)
    values (${crypto.randomUUID()}, ${date}, ${reason ?? null}) returning *`
  return toBlockedDate(rows[0])
}

export async function removeBlockedDate(id: string): Promise<boolean> {
  await ready()
  const rows = await sql()`delete from booking_blocked_dates where id = ${id} returning id`
  return rows.length > 0
}

export async function isDateBlocked(date: string): Promise<boolean> {
  await ready()
  const rows = await sql()`select 1 from booking_blocked_dates where date = ${date} limit 1`
  return rows.length > 0
}

// ---------------------------------------------------------------------------
// Blocked Times (one-off date, or weekly by day_of_week)
// ---------------------------------------------------------------------------

export async function getBlockedTimes(): Promise<BlockedTime[]> {
  await ready()
  const rows = await sql()`select * from booking_blocked_times order by day_of_week nulls last, date, start_time`
  return rows.map(toBlockedTime)
}

export async function addBlockedTime(
  data: Omit<BlockedTime, 'id' | 'created_at'>
): Promise<BlockedTime> {
  await ready()
  const rows = await sql()`insert into booking_blocked_times (id, date, day_of_week, start_time, end_time, reason)
    values (${crypto.randomUUID()}, ${data.date ?? null}, ${data.day_of_week ?? null}, ${data.start_time}, ${data.end_time}, ${data.reason ?? null})
    returning *`
  return toBlockedTime(rows[0])
}

export async function removeBlockedTime(id: string): Promise<boolean> {
  await ready()
  const rows = await sql()`delete from booking_blocked_times where id = ${id} returning id`
  return rows.length > 0
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

export async function getBookings(status?: string): Promise<Booking[]> {
  await ready()
  const rows = status
    ? await sql()`select * from booking_bookings where status = ${status} order by start_time desc`
    : await sql()`select * from booking_bookings order by start_time desc`
  return rows.map(toBooking)
}

export async function getBookingById(id: string): Promise<Booking | null> {
  await ready()
  const rows = await sql()`select * from booking_bookings where id = ${id} limit 1`
  return rows[0] ? toBooking(rows[0]) : null
}

export async function getBookingByToken(token: string): Promise<Booking | null> {
  await ready()
  const rows = await sql()`select * from booking_bookings where cancellation_token = ${token} limit 1`
  return rows[0] ? toBooking(rows[0]) : null
}

/** Confirmed bookings that overlap [start, end) (ISO8601 UTC). */
export async function getBookingsInRange(start: string, end: string): Promise<Booking[]> {
  await ready()
  const rows = await sql()`select * from booking_bookings
    where status = 'confirmed' and start_time < ${end}::timestamptz and end_time > ${start}::timestamptz
    order by start_time`
  return rows.map(toBooking)
}

export async function createBooking(
  data: Omit<Booking, 'id' | 'cancellation_token' | 'created_at'>
): Promise<Booking> {
  await ready()
  const rows = await sql()`insert into booking_bookings
    (id, event_type_id, booker_name, booker_email, booker_notes, start_time, end_time, timezone, status, zoho_event_id, meet_link, cancellation_token)
    values (${crypto.randomUUID()}, ${data.event_type_id}, ${data.booker_name}, ${data.booker_email}, ${data.booker_notes ?? null},
      ${data.start_time}::timestamptz, ${data.end_time}::timestamptz, ${data.timezone}, ${data.status ?? 'confirmed'},
      ${data.zoho_event_id ?? null}, ${data.meet_link ?? null}, ${crypto.randomUUID()})
    returning *`
  return toBooking(rows[0])
}

export async function updateBooking(id: string, data: Partial<Booking>): Promise<Booking | null> {
  const existing = await getBookingById(id)
  if (!existing) return null
  const u: Booking = { ...existing, ...data, id }
  const rows = await sql()`update booking_bookings set
      booker_name = ${u.booker_name}, booker_email = ${u.booker_email}, booker_notes = ${u.booker_notes ?? null},
      start_time = ${u.start_time}::timestamptz, end_time = ${u.end_time}::timestamptz, timezone = ${u.timezone},
      status = ${u.status}, zoho_event_id = ${u.zoho_event_id ?? null}, meet_link = ${u.meet_link ?? null},
      rescheduled_from = ${u.rescheduled_from ?? null}::timestamptz, rescheduled_at = ${u.rescheduled_at ?? null}::timestamptz
    where id = ${id} returning *`
  return rows[0] ? toBooking(rows[0]) : null
}

// ---------------------------------------------------------------------------
// CRM hook: keep the landing page's `people` table in step with bookings
// ---------------------------------------------------------------------------

/**
 * Called when a booking is created. Creates the person if new and moves early
 * stages forward to call_booked. Manual stages (proposal/won/lost) are kept.
 */
export async function upsertPersonFromBooking(booking: Booking): Promise<void> {
  await ready()
  await sql()`
    create table if not exists people (
      email text primary key,
      name text,
      phone text,
      business text,
      stage text not null default 'new',
      notes text,
      next_follow_up date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`
  await sql()`
    insert into people (email, name, stage)
    values (${booking.booker_email.toLowerCase()}, ${booking.booker_name}, 'call_booked')
    on conflict (email) do update set
      name = coalesce(people.name, excluded.name),
      stage = case when people.stage in ('new', 'contacted', 'call_done') then 'call_booked' else people.stage end,
      updated_at = now()`
}
