import { neon } from '@neondatabase/serverless';

let sqlClient;
let schemaReady;

export function sql() {
  if (!sqlClient) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    sqlClient = neon(url);
  }
  return sqlClient;
}

// Creates tables on first use so no manual migration step is needed.
export async function ensureSchema() {
  if (!schemaReady) {
    const q = sql();
    schemaReady = (async () => {
      await q`
        create table if not exists waitlist (
          id bigserial primary key,
          email text not null unique,
          name text,
          intent text not null check (intent in ('signup', 'preorder', 'when_can_i_buy')),
          note text,
          source text,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        )`;
      await q`
        create table if not exists waitlist_events (
          id bigserial primary key,
          email text not null,
          intent text not null,
          created_at timestamptz not null default now()
        )`;
      await q`create index if not exists waitlist_events_created_idx on waitlist_events (created_at desc)`;
      // Added for the contractors page: a text number converts better than email for trades.
      await q`alter table waitlist add column if not exists phone text`;
      await q`alter table waitlist add column if not exists business text`;

      // Site traffic: one row per page view, no cookies. `visitor` is a daily
      // hash of ip + user agent so unique visitors can be counted per day.
      await q`
        create table if not exists page_views (
          id bigserial primary key,
          ts timestamptz not null default now(),
          host text,
          path text not null,
          referrer text,
          ref_host text,
          utm_source text,
          utm_medium text,
          utm_campaign text,
          country text,
          region text,
          city text,
          device text,
          visitor text not null
        )`;
      await q`create index if not exists page_views_ts_idx on page_views (ts desc)`;

      // Homepage contact form submissions (used to go to email only).
      await q`
        create table if not exists contacts (
          id bigserial primary key,
          name text,
          email text not null,
          phone text,
          company text,
          message text,
          page_url text,
          created_at timestamptz not null default now()
        )`;
      await q`create index if not exists contacts_email_idx on contacts (email)`;

      // CRM layer: one row per person (by email) holding what Raz adds by hand.
      // Everything else about them is derived from waitlist / contacts / bookings.
      await q`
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
        )`;

      // Bookings live in the booking app (same database). Same definition as
      // booking-app/lib/db.ts so the CRM queries work before the first booking.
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
        )`;
    })().catch(err => { schemaReady = undefined; throw err; });
  }
  return schemaReady;
}

export const INTENTS = ['signup', 'preorder', 'when_can_i_buy'];
// Higher rank wins when the same email submits more than once.
const RANK = { signup: 1, when_can_i_buy: 2, preorder: 3 };

export async function addToWaitlist({ email, name, phone, business, intent, note, source }) {
  await ensureSchema();
  const q = sql();
  const [existing] = await q`select intent from waitlist where email = ${email}`;
  const keep = existing && RANK[existing.intent] > RANK[intent] ? existing.intent : intent;
  const [row] = await q`
    insert into waitlist (email, name, phone, business, intent, note, source)
    values (${email}, ${name}, ${phone}, ${business}, ${intent}, ${note}, ${source})
    on conflict (email) do update set
      intent = ${keep},
      name = coalesce(excluded.name, waitlist.name),
      phone = coalesce(excluded.phone, waitlist.phone),
      business = coalesce(excluded.business, waitlist.business),
      note = coalesce(excluded.note, waitlist.note),
      updated_at = now()
    returning id, email, intent, created_at, (xmax = 0) as inserted`;
  await q`insert into waitlist_events (email, intent) values (${email}, ${intent})`;
  row.upgraded = !row.inserted && Boolean(existing) && keep !== existing.intent;
  return row;
}

export async function getStats() {
  await ensureSchema();
  const q = sql();
  const [[totals], [asks], days, recent] = await Promise.all([
    q`select
        count(*)::int as total,
        count(*) filter (where intent = 'preorder')::int as preorders,
        count(*) filter (where intent = 'when_can_i_buy')::int as want_to_buy,
        count(*) filter (where intent = 'signup')::int as signups_only,
        count(*) filter (where created_at > now() - interval '7 days')::int as last_7_days,
        count(*) filter (where created_at > now() - interval '30 days')::int as last_30_days
      from waitlist`,
    q`select count(*)::int as asks,
             count(distinct email)::int as askers
      from waitlist_events where intent = 'when_can_i_buy'`,
    q`select to_char(d, 'YYYY-MM-DD') as day,
             coalesce(w.n, 0)::int as signups
      from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d
      left join (
        select date_trunc('day', created_at) as day, count(*) as n
        from waitlist where created_at > now() - interval '30 days'
        group by 1
      ) w on w.day = d
      order by d`,
    q`select id, email, name, phone, business, intent, note, source, created_at, updated_at
      from waitlist order by created_at desc limit 100`,
  ]);
  return { ...totals, asks: asks.asks, askers: asks.askers, days, recent };
}

// Public numbers for the page: total on the list and founding spots claimed. No personal data.
// `segment` is the offer page the lead came from ('contractors' or 'coaches'); each has its own founding spots.
export async function getPublicCounts(segment = 'contractors') {
  await ensureSchema();
  const like = `%${segment}%`;
  const [row] = await sql()`select count(*)::int as total, count(*) filter (where intent = 'preorder')::int as preorders from waitlist where coalesce(source, '') ilike ${like}`;
  return row;
}

export async function getAllRows() {
  await ensureSchema();
  return sql()`select id, email, name, phone, business, intent, note, source, created_at, updated_at from waitlist order by created_at desc`;
}

// ---------------------------------------------------------------------------
// Traffic
// ---------------------------------------------------------------------------

export async function recordPageView(v) {
  await ensureSchema();
  await sql()`
    insert into page_views (host, path, referrer, ref_host, utm_source, utm_medium, utm_campaign, country, region, city, device, visitor)
    values (${v.host}, ${v.path}, ${v.referrer}, ${v.ref_host}, ${v.utm_source}, ${v.utm_medium}, ${v.utm_campaign}, ${v.country}, ${v.region}, ${v.city}, ${v.device}, ${v.visitor})`;
}

const TZ = 'America/Los_Angeles';

export async function getTraffic() {
  await ensureSchema();
  const q = sql();
  const [[totals], days, pages, refs, countries, sources] = await Promise.all([
    q`select
        count(*) filter (where ts >= date_trunc('day', now() at time zone ${TZ}) at time zone ${TZ})::int as views_today,
        count(distinct visitor) filter (where ts >= date_trunc('day', now() at time zone ${TZ}) at time zone ${TZ})::int as visitors_today,
        count(*) filter (where ts > now() - interval '7 days')::int as views_7d,
        count(distinct visitor) filter (where ts > now() - interval '7 days')::int as visitors_7d,
        count(*) filter (where ts > now() - interval '30 days')::int as views_30d,
        count(distinct visitor) filter (where ts > now() - interval '30 days')::int as visitors_30d,
        count(*) filter (where ts > now() - interval '30 days' and device = 'mobile')::int as mobile_30d
      from page_views`,
    q`select to_char(d, 'YYYY-MM-DD') as day,
             coalesce(v.views, 0)::int as views,
             coalesce(v.visitors, 0)::int as visitors
      from generate_series(date_trunc('day', now() at time zone ${TZ}) - interval '29 days', date_trunc('day', now() at time zone ${TZ}), interval '1 day') d
      left join (
        select date_trunc('day', ts at time zone ${TZ}) as day, count(*) as views, count(distinct visitor) as visitors
        from page_views where ts > now() - interval '31 days'
        group by 1
      ) v on v.day = d
      order by d`,
    q`select regexp_replace(coalesce(nullif(host, ''), 'buildark.dev'), '^www\\.', '') as host, path, count(*)::int as views, count(distinct visitor)::int as visitors
      from page_views where ts > now() - interval '30 days'
      group by 1, 2 order by views desc limit 10`,
    q`select coalesce(nullif(ref_host, ''), '(direct)') as source, count(*)::int as views, count(distinct visitor)::int as visitors
      from page_views where ts > now() - interval '30 days'
      group by 1 order by visitors desc, views desc limit 10`,
    q`select coalesce(nullif(country, ''), '??') as country, count(distinct visitor)::int as visitors
      from page_views where ts > now() - interval '30 days'
      group by 1 order by visitors desc limit 8`,
    q`select utm_source, utm_medium, utm_campaign, count(distinct visitor)::int as visitors
      from page_views where ts > now() - interval '30 days' and coalesce(utm_source, '') <> ''
      group by 1, 2, 3 order by visitors desc limit 10`,
  ]);
  return { ...totals, days, pages, referrers: refs, countries, campaigns: sources };
}

// ---------------------------------------------------------------------------
// Contacts (homepage form)
// ---------------------------------------------------------------------------

export async function addContact({ name, email, phone, company, message, page_url }) {
  await ensureSchema();
  const [row] = await sql()`
    insert into contacts (name, email, phone, company, message, page_url)
    values (${name}, ${email}, ${phone}, ${company}, ${message}, ${page_url})
    returning id, created_at`;
  return row;
}

// ---------------------------------------------------------------------------
// People (CRM)
// ---------------------------------------------------------------------------

export const STAGES = ['new', 'contacted', 'call_booked', 'call_done', 'proposal', 'won', 'lost'];

// Merged view of everyone who has touched the site, with the effective stage.
// Manual stages proposal/won/lost always win; otherwise an upcoming call means
// call_booked and a finished call means call_done.
const PEOPLE_SELECT = `
  with emails as (
    select email from waitlist
    union select email from contacts
    union select booker_email from booking_bookings
    union select email from people
  ),
  c as (
    select email, min(created_at) as first_at, max(created_at) as last_at, count(*)::int as n,
           (array_agg(name order by created_at desc))[1] as name,
           (array_agg(phone order by created_at desc))[1] as phone,
           (array_agg(company order by created_at desc))[1] as company,
           (array_agg(message order by created_at desc))[1] as last_message
    from contacts group by email
  ),
  b as (
    select booker_email as email, min(created_at) as first_at, max(created_at) as last_at, count(*)::int as n,
           (array_agg(booker_name order by created_at desc))[1] as name,
           min(start_time) filter (where status = 'confirmed' and start_time > now()) as next_start,
           max(end_time) filter (where status = 'confirmed' and end_time <= now()) as last_end,
           (array_agg(meet_link order by start_time desc) filter (where status = 'confirmed' and start_time > now()))[1] as next_link
    from booking_bookings group by 1
  )
  select e.email,
         coalesce(p.name, w.name, c.name, b.name) as name,
         coalesce(p.phone, w.phone, c.phone) as phone,
         coalesce(p.business, w.business, c.company) as business,
         w.intent, w.note as waitlist_note, w.source as waitlist_source,
         c.n as contacts, c.last_message,
         b.n as bookings, b.next_start, b.next_link, b.last_end,
         p.stage as manual_stage, p.notes, to_char(p.next_follow_up, 'YYYY-MM-DD') as next_follow_up,
         case
           when p.stage in ('proposal', 'won', 'lost') then p.stage
           when b.next_start is not null then 'call_booked'
           when b.last_end is not null and coalesce(p.stage, 'new') in ('new', 'contacted', 'call_booked', 'call_done') then 'call_done'
           else coalesce(p.stage, 'new')
         end as stage,
         least(w.created_at, c.first_at, b.first_at, p.created_at) as first_seen,
         greatest(w.updated_at, w.created_at, c.last_at, b.last_at, p.updated_at) as last_activity
  from emails e
  left join people p on p.email = e.email
  left join waitlist w on w.email = e.email
  left join c on c.email = e.email
  left join b on b.email = e.email
`;

export async function listPeople() {
  await ensureSchema();
  const rows = await sql().query(`${PEOPLE_SELECT} order by last_activity desc nulls last`);
  return rows;
}

export async function getPerson(email) {
  await ensureSchema();
  const q = sql();
  const [[person], waitlistEvents, contacts, bookings] = await Promise.all([
    q.query(`${PEOPLE_SELECT} where e.email = $1`, [email]),
    q`select 'waitlist' as kind, intent as detail, created_at as at from waitlist_events where email = ${email}`,
    q`select 'contact' as kind, message as detail, created_at as at, name, phone, company, page_url from contacts where email = ${email}`,
    q`select 'booking' as kind, status, start_time, end_time, timezone, meet_link, rescheduled_from, booker_notes, created_at as at, event_type_id
      from booking_bookings where booker_email = ${email}`,
  ]);
  if (!person) return null;
  const timeline = [...waitlistEvents, ...contacts, ...bookings].sort((a, b) => new Date(b.at) - new Date(a.at));
  return { ...person, timeline };
}

export async function updatePerson(email, { stage, notes, next_follow_up, name, phone, business }) {
  await ensureSchema();
  const q = sql();
  // Fill name/phone/business from what we already know so the row is useful on its own.
  const [known] = await q.query(`${PEOPLE_SELECT} where e.email = $1`, [email]);
  const [row] = await q`
    insert into people (email, name, phone, business, stage, notes, next_follow_up)
    values (${email}, ${name ?? known?.name ?? null}, ${phone ?? known?.phone ?? null}, ${business ?? known?.business ?? null},
            ${stage ?? known?.manual_stage ?? 'new'}, ${notes ?? known?.notes ?? null}, ${next_follow_up ?? known?.next_follow_up ?? null})
    on conflict (email) do update set
      name = coalesce(${name ?? null}, people.name),
      phone = coalesce(${phone ?? null}, people.phone),
      business = coalesce(${business ?? null}, people.business),
      stage = coalesce(${stage ?? null}, people.stage),
      notes = ${notes === undefined ? null : notes} ,
      next_follow_up = ${next_follow_up === undefined ? null : next_follow_up},
      updated_at = now()
    returning *`;
  return row;
}

export async function getCrmSummary() {
  await ensureSchema();
  const q = sql();
  const [[row]] = await Promise.all([
    q.query(`
      with pp as (${PEOPLE_SELECT})
      select count(*)::int as people,
             count(*) filter (where stage = 'new')::int as new_people,
             count(*) filter (where stage = 'call_booked')::int as calls_booked,
             count(*) filter (where stage = 'call_done')::int as calls_done,
             count(*) filter (where stage = 'proposal')::int as proposals,
             count(*) filter (where stage = 'won')::int as won,
             count(*) filter (where next_follow_up is not null and next_follow_up <= to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM-DD') and stage not in ('won','lost'))::int as follow_ups_due,
             count(*) filter (where first_seen > now() - interval '30 days')::int as new_30d,
             (select count(*)::int from booking_bookings where created_at > now() - interval '30 days' and status <> 'cancelled') as bookings_30d,
             (select count(*)::int from contacts where created_at > now() - interval '30 days') as contacts_30d
      from pp`),
  ]);
  return row;
}
