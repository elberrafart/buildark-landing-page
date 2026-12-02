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
export async function getPublicCounts() {
  await ensureSchema();
  const [row] = await sql()`select count(*)::int as total, count(*) filter (where intent = 'preorder')::int as preorders from waitlist`;
  return row;
}

export async function getAllRows() {
  await ensureSchema();
  return sql()`select id, email, name, phone, business, intent, note, source, created_at, updated_at from waitlist order by created_at desc`;
}
