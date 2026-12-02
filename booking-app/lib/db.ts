import { neon, NeonQueryFunction } from '@neondatabase/serverless'

type Sql = NeonQueryFunction<false, false>

let client: Sql | null = null
let schemaReady: Promise<void> | null = null

export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL)
}

export function sql(): Sql {
  if (!client) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL
    if (!url) throw new Error('DATABASE_URL is not set')
    // Next.js patches global fetch with its data cache; without no-store a
    // route handler can keep serving a stale query result.
    client = neon(url, { fetchOptions: { cache: 'no-store' } })
  }
  return client
}

/**
 * Creates the booking tables on first use so there is no manual migration step.
 * Tables are prefixed with booking_ because the database is shared with the
 * landing page (waitlist, contractor leads).
 */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    const q = sql()
    schemaReady = (async () => {
      await q`
        create table if not exists booking_event_types (
          id text primary key,
          slug text not null unique,
          name text not null,
          description text not null default '',
          duration_minutes int not null,
          buffer_before_minutes int not null default 0,
          buffer_after_minutes int not null default 0,
          color text not null default '#00B4D8',
          is_active boolean not null default true,
          location_type text not null default 'zoho_meeting',
          location_details text,
          created_at timestamptz not null default now()
        )`
      await q`
        create table if not exists booking_availability (
          day_of_week int primary key check (day_of_week between 0 and 6),
          id text not null,
          start_time text not null default '09:00',
          end_time text not null default '17:00',
          is_active boolean not null default false
        )`
      await q`
        create table if not exists booking_blocked_dates (
          id text primary key,
          date text not null,
          reason text,
          created_at timestamptz not null default now()
        )`
      await q`
        create table if not exists booking_blocked_times (
          id text primary key,
          date text,
          day_of_week int check (day_of_week between 0 and 6),
          start_time text not null,
          end_time text not null,
          reason text,
          created_at timestamptz not null default now(),
          check (date is not null or day_of_week is not null)
        )`
      await q`
        create table if not exists booking_bookings (
          id text primary key,
          event_type_id text not null,
          booker_name text not null,
          booker_email text not null,
          booker_notes text,
          start_time timestamptz not null,
          end_time timestamptz not null,
          timezone text not null,
          status text not null default 'confirmed',
          zoho_event_id text,
          meet_link text,
          cancellation_token text not null unique,
          rescheduled_from timestamptz,
          rescheduled_at timestamptz,
          created_at timestamptz not null default now()
        )`
      await q`create index if not exists booking_bookings_start_idx on booking_bookings (start_time)`
    })().catch((err) => {
      schemaReady = null
      throw err
    })
  }
  return schemaReady
}
