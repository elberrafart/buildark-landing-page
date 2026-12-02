/**
 * Data store facade. Uses Postgres (Neon) when DATABASE_URL is set, otherwise
 * falls back to the in-memory store for local development. Production must
 * have DATABASE_URL: without it, bookings and availability vanish on every
 * cold start and cancel/reschedule links stop working.
 */

import { hasDatabase } from './db'
import * as pg from './store-pg'
import * as mem from './store-memory'

if (!hasDatabase()) {
  console.warn('[store] DATABASE_URL not set — using the in-memory store (data is lost on restart)')
}

const impl: typeof pg = hasDatabase() ? pg : mem

export const {
  getEventTypes,
  getEventTypeBySlug,
  getEventTypeById,
  createEventType,
  updateEventType,
  deleteEventType,
  getAvailability,
  upsertAvailability,
  getBlockedDates,
  addBlockedDate,
  removeBlockedDate,
  isDateBlocked,
  getBlockedTimes,
  addBlockedTime,
  removeBlockedTime,
  getBookings,
  getBookingById,
  getBookingByToken,
  getBookingsInRange,
  createBooking,
  updateBooking,
  upsertPersonFromBooking,
} = impl
