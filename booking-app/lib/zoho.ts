import { getTokens, saveTokens } from './token-store'
import { ZohoTokens } from './types'

const ZOHO_API_BASE = 'https://calendar.zoho.com/api/v1'
const ZOHO_TOKEN_ENDPOINT = 'https://accounts.zoho.com/oauth/v2/token'

// ---------------------------------------------------------------------------
// Token management
// ---------------------------------------------------------------------------

export async function getAccessToken(): Promise<string> {
  const tokens = await getTokens()
  if (!tokens) throw new Error('Zoho not connected')

  const expiresAt = new Date(tokens.expires_at).getTime()
  const fiveMinutes = 5 * 60 * 1000

  if (Date.now() + fiveMinutes >= expiresAt) {
    await refreshToken()
    const refreshed = await getTokens()
    if (!refreshed) throw new Error('Failed to refresh Zoho token')
    return refreshed.access_token
  }

  return tokens.access_token
}

export async function refreshToken(): Promise<void> {
  const tokens = await getTokens()
  if (!tokens) throw new Error('Zoho not connected')

  const params = new URLSearchParams({
    refresh_token: tokens.refresh_token,
    client_id: process.env.ZOHO_CLIENT_ID ?? '',
    client_secret: process.env.ZOHO_CLIENT_SECRET ?? '',
    grant_type: 'refresh_token',
  })

  const res = await fetch(`${ZOHO_TOKEN_ENDPOINT}?${params.toString()}`, {
    method: 'POST',
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Zoho token refresh failed: ${text}`)
  }

  const data = await res.json()

  const updated: ZohoTokens = {
    ...tokens,
    access_token: data.access_token,
    expires_at: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
  }

  await saveTokens(updated)
}

/**
 * fetch() against a Zoho API with the current access token. If Zoho answers
 * 401 / INVALID_OAUTHTOKEN (stale token, bogus expiry), refresh once and retry.
 */
async function zohoFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const doFetch = async (token: string) =>
    fetch(url, {
      ...init,
      cache: 'no-store',
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Zoho-oauthtoken ${token}` },
    })

  let res = await doFetch(await getAccessToken())
  if (res.status === 401 || (res.status === 400 && (await res.clone().text()).includes('INVALID_OAUTHTOKEN'))) {
    console.warn('[zoho] token rejected, refreshing and retrying once')
    await refreshToken()
    const refreshed = await getTokens()
    if (!refreshed) throw new Error('Failed to refresh Zoho token')
    res = await doFetch(refreshed.access_token)
  }
  return res
}

// ---------------------------------------------------------------------------
// Calendar API calls
// ---------------------------------------------------------------------------

export async function getZohoBusyTimes(
  date: string,
  calendarId: string
): Promise<Array<{ start: string; end: string }>> {
  try {
    // Zoho wants `range` as URL-encoded JSON with basic-format UTC timestamps.
    // Widen by a day on each side so events that straddle midnight in LA still count.
    const d = new Date(`${date}T00:00:00Z`)
    const fmt = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
    const range = JSON.stringify({
      start: fmt(new Date(d.getTime() - 86400000)),
      end: fmt(new Date(d.getTime() + 2 * 86400000)),
    })
    const url = `${ZOHO_API_BASE}/calendars/${calendarId}/events?range=${encodeURIComponent(range)}`

    const res = await zohoFetch(url, { headers: { 'Content-Type': 'application/json' } })

    if (!res.ok) {
      console.error('[zoho] Failed to fetch busy times:', res.status, await res.text())
      return []
    }

    const data = await res.json()
    const events = data.events ?? []

    return events
      .map((event: { dateandtime?: { start: string; end: string }; start?: string; end?: string }) => ({
        start: zohoToIso(event.dateandtime?.start ?? event.start ?? ''),
        end: zohoToIso(event.dateandtime?.end ?? event.end ?? ''),
      }))
      .filter((e: { start: string; end: string }) => e.start && e.end)
  } catch (err) {
    console.error('[zoho] getZohoBusyTimes error:', err)
    return []
  }
}

/**
 * Zoho returns times like "20261209T100000-0800", "20261209T180000Z" or, for
 * all-day events, "20261209". Convert to something date-fns parseISO accepts.
 */
function zohoToIso(value: string): string {
  if (!value) return ''
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z|[+-]\d{2}:?\d{2})?)?$/)
  if (!m) return value
  const [, y, mo, da, h, mi, s, tz] = m
  if (!h) return `${y}-${mo}-${da}T00:00:00Z` // all-day: treat as a UTC day
  const off = !tz || tz === 'Z' ? 'Z' : tz.length === 5 ? `${tz.slice(0, 3)}:${tz.slice(3)}` : tz
  return `${y}-${mo}-${da}T${h}:${mi}:${s}${off}`
}

export async function createZohoEvent(params: {
  calendarId: string
  title: string
  start: string
  end: string
  description: string
  attendeeEmail: string
  attendeeName?: string
  timezone: string
}): Promise<{ eventId: string; meetLink?: string }> {
  // Zoho requires format: 20260405T170000Z (no dashes or colons)
  const toZohoDate = (iso: string) =>
    iso.replace(/\.\d{3}Z$/, 'Z').replace(/-/g, '').replace(/:/g, '')

  const baseEvent = {
    title: params.title,
    dateandtime: {
      start: toZohoDate(params.start),
      end: toZohoDate(params.end),
      timezone: params.timezone,
    },
    description: params.description,
    attendees: [{ email: params.attendeeEmail, attendance: 1 }],
    reminders: [{ action: 'email', minutes: 60 }],
  }

  // First try with a Zoho Meeting attached (conference: zmeeting). If Zoho
  // rejects that (usually a missing ZohoMeeting scope on the OAuth grant),
  // fall back to a plain event so the booking still lands on the calendar.
  let data = await postEvent(params.calendarId, { ...baseEvent, conference: 'zmeeting' })
  if (!data.ok) {
    console.error('[zoho] createEvent with Zoho Meeting failed, retrying without conference:', data.text.slice(0, 300))
    data = await postEvent(params.calendarId, baseEvent)
    if (!data.ok) throw new Error(`Zoho createEvent failed: ${data.text}`)
  }

  const event = data.json.events?.[0] ?? data.json
  console.log('[zoho] createEvent response:', JSON.stringify(event).slice(0, 600))
  return { eventId: event.uid ?? '', meetLink: extractMeetLink(event) }
}

async function postEvent(
  calendarId: string,
  eventData: Record<string, unknown>
): Promise<{ ok: boolean; text: string; json: Record<string, any> }> {
  // Zoho Calendar API requires form-encoded body with eventdata as a JSON string
  const formBody = new URLSearchParams()
  formBody.append('eventdata', JSON.stringify(eventData))

  const res = await zohoFetch(`${ZOHO_API_BASE}/calendars/${calendarId}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
  })
  const text = await res.text()
  let json: Record<string, any> = {}
  try { json = JSON.parse(text) } catch { /* non-JSON error body */ }
  return { ok: res.ok, text, json }
}

/**
 * The join link for the Zoho Meeting attached to a calendar event. Zoho returns
 * the organizer's start link under meetinglink/meeting_link; attendees join with
 * https://meeting.zoho.com/join?key=<meeting id>.
 */
function extractMeetLink(event: Record<string, any>): string | undefined {
  const md = event.conference_data?.meetingdata ?? event.app_data?.meetingdata ?? {}
  const key: string | undefined =
    md.meeting_id ?? md.zoho_meeting_id ?? md.meetingKey ?? md.meeting_key ?? undefined
  if (key) return `https://meeting.zoho.com/join?key=${key}`

  const link: string | undefined = md.meeting_link ?? md.meetinglink ?? md.joinLink ?? md.join_link
  if (!link) return undefined
  // Turn a start link (meeting-start?key=123) into a join link when possible.
  const m = String(link).match(/[?&]key=(\d+)/)
  return m ? `https://meeting.zoho.com/join?key=${m[1]}` : String(link)
}

export async function deleteZohoEvent(calendarId: string, eventId: string): Promise<void> {
  try {
    // Zoho requires the event's current etag on delete.
    const getRes = await zohoFetch(`${ZOHO_API_BASE}/calendars/${calendarId}/events/${eventId}`)
    if (!getRes.ok) {
      console.error('[zoho] Could not load event before delete:', getRes.status, await getRes.text())
      return
    }
    const getData = await getRes.json()
    const etag = String(getData.events?.[0]?.etag ?? '')

    const res = await zohoFetch(`${ZOHO_API_BASE}/calendars/${calendarId}/events/${eventId}`, {
      method: 'DELETE',
      headers: etag ? { etag } : {},
    })

    if (!res.ok) {
      console.error('[zoho] Failed to delete event:', res.status, await res.text())
    }
  } catch (err) {
    console.error('[zoho] deleteZohoEvent error:', err)
  }
}

export async function listCalendars(): Promise<Array<{ id: string; name: string }>> {
  const res = await zohoFetch(`${ZOHO_API_BASE}/calendars`)

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Zoho listCalendars failed: ${text}`)
  }

  const data = await res.json()
  const calendars = data.calendars ?? []

  return calendars.map((c: { uid: string; calendarName: string; name?: string }) => ({
    id: c.uid,
    name: c.calendarName ?? c.name ?? c.uid,
  }))
}

export async function buildZohoAuthUrl(): Promise<string> {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.ZOHO_CLIENT_ID ?? '',
    scope: 'ZohoCalendar.event.ALL,ZohoCalendar.calendar.READ,ZohoMeeting.meeting.ALL',
    redirect_uri: process.env.ZOHO_REDIRECT_URI ?? '',
    access_type: 'offline',
    prompt: 'consent', // forces Zoho to always return a refresh_token
  })
  return `https://accounts.zoho.com/oauth/v2/auth?${params.toString()}`
}
