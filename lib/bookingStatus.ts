// Ek hi booking status har jagah (Batch 1, 26 Dec 2026).
//
// Wajah: writer 'complete' likhta tha, student history 'completed'
// dhoondhti thi — isliye completed session history mein
// "Status not available" dikhta tha. Peer list cancelled ko
// pending bana deti thi. Ab canonical status sirf ye paanch hain,
// aur naye writer hamesha yahi likhte hain:
//
//   pending -> approved -> complete
//   pending/approved -> rejected / cancelled
//
// Purani rows (web/DB side se) 'completed', 'confirmed',
// 'declined' ya 'canceled' la sakti hain. Wo alias sirf PADHNE
// mein canonical bante hain, taaki purani row sahi dikhe; koi
// writer alias wapas nahi likhta. Anjaan status null hai —
// use pending kabhi mat banao, warna cancelled/anjaan booking
// par Approve/Reject button aa jaata hai.

export type BookingStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'complete'
  | 'cancelled';

export const BOOKING_STATUSES: readonly BookingStatus[] = [
  'pending',
  'approved',
  'rejected',
  'complete',
  'cancelled',
];

const LEGACY_ALIASES: Record<string, BookingStatus> = {
  completed: 'complete',
  confirmed: 'approved',
  declined: 'rejected',
  canceled: 'cancelled',
};

/** Raw DB status -> canonical status, ya null jab anjaan ho. */
export function normalizeBookingStatus(
  status: string | null | undefined,
): BookingStatus | null {
  const lower = String(status ?? '').trim().toLowerCase();
  if ((BOOKING_STATUSES as readonly string[]).includes(lower)) {
    return lower as BookingStatus;
  }
  return LEGACY_ALIASES[lower] ?? null;
}

/** Screen par dikhne wala saaf label; 'complete' hamesha Completed. */
export function bookingStatusLabel(
  status: string | null | undefined,
): string {
  switch (normalizeBookingStatus(status)) {
    case 'pending': return 'Pending';
    case 'approved': return 'Approved';
    case 'rejected': return 'Rejected';
    case 'complete': return 'Completed';
    case 'cancelled': return 'Cancelled';
    default: return 'Status not available';
  }
}
