// Admin overview helpers — booking rows ko saaf karke dikhana/filter karna.
// Privacy (20 Dec 2026): booking reason/notes kabhi admin tak nahi
// aata — na query mein, na is type mein, na screen par. Admin sirf
// metadata dekhta hai (kaun, kab, status).

import { normalizeBookingStatus } from './bookingStatus';

export interface AdminBooking {
  id: string;
  studentId: string | null;
  expertId: string | null;
  studentName: string;
  expertName: string;
  sessionDate: string;
  sessionTime: string;
  status: string;
  /** DB mein jo asal status hai; cancel guard usi se match kare,
   * warna purani 'confirmed' row cancel nahi hogi. */
  rawStatus: string;
  sessionType: string;
  createdAt: string;
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : value == null ? '' : String(value);

export function normalizeAdminBooking(row: Record<string, unknown>): AdminBooking {
  return {
    id: text(row.id),
    studentId: text(row.student_id) || null,
    expertId: text(row.expert_id) || null,
    studentName: text(row.student_name) || text(row.user_name) || 'Student',
    expertName: text(row.expert_name) || 'Expert / Peer',
    sessionDate: text(row.session_date),
    sessionTime: text(row.session_time),
    // Canonical: 'completed' wali purani row bhi Complete filter
    // mein aaye; anjaan status pending nahi banta.
    status: normalizeBookingStatus(text(row.status)) ?? 'unknown',
    rawStatus: text(row.status),
    sessionType: text(row.session_type),
    createdAt: text(row.created_at),
  };
}

// Booking rows store the finished status as 'complete' (not
// 'completed'), so the filter chip must use that exact value.
export const BOOKING_STATUS_FILTERS = [
  'all', 'pending', 'approved', 'rejected', 'cancelled', 'complete',
] as const;

export function filterAdminBookings(
  bookings: AdminBooking[],
  status: string,
  query: string,
): AdminBooking[] {
  const q = query.trim().toLowerCase();
  return bookings.filter((b) => {
    if (status !== 'all' && b.status !== status) return false;
    if (!q) return true;
    return [b.studentName, b.expertName, b.sessionDate, b.status]
      .some((field) => field.toLowerCase().includes(q));
  });
}

export function bookingStatusCounts(bookings: AdminBooking[]): Record<string, number> {
  const counts: Record<string, number> = { all: bookings.length };
  for (const b of bookings) counts[b.status] = (counts[b.status] ?? 0) + 1;
  return counts;
}

export function isCancellableBooking(booking: AdminBooking): boolean {
  return booking.status === 'pending' || booking.status === 'approved';
}

export function todayIsoDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
