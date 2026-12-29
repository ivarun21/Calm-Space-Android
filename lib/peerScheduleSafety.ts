/**
 * Peer schedule / booking slot rules. Pure helpers so the
 * overlap, past-slot, auto-generate and time-format rules are testable.
 */

export interface SlotTimeRange {
  start_time: string;
  end_time: string;
}

/** "9:00", "09:00:00", "09:00 AM", "2:00 PM" -> "HH:MM:SS", else null. */
export function normalizeSessionTimeToDb(time: unknown): string | null {
  if (typeof time !== 'string') return null;
  const match = time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;
  const meridiem = match[4]?.toUpperCase();
  if (minute > 59 || second > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'PM' && hour !== 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

export function slotsOverlap(a: SlotTimeRange, b: SlotTimeRange): boolean {
  // Normalize first: legacy rows may store "9:00 AM" instead of
  // "09:00:00", and raw string compare would miss the overlap.
  const aStart = normalizeSessionTimeToDb(a.start_time);
  const aEnd = normalizeSessionTimeToDb(a.end_time);
  const bStart = normalizeSessionTimeToDb(b.start_time);
  const bEnd = normalizeSessionTimeToDb(b.end_time);
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  return aStart < bEnd && bStart < aEnd;
}

export interface CustomSlotInput {
  /** Local date string YYYY-MM-DD. */
  date: string;
  start_time: string;
  end_time: string;
  existingSlots: readonly SlotTimeRange[];
  now?: Date;
}

/** Returns a user-facing error, or null when the custom slot is valid. */
export function validateCustomSlot(input: CustomSlotInput): string | null {
  const { date, start_time, end_time, existingSlots } = input;
  const now = input.now ?? new Date();
  const normalizedStart = normalizeSessionTimeToDb(start_time);
  const normalizedEnd = normalizeSessionTimeToDb(end_time);
  if (!normalizedStart || !normalizedEnd) {
    return 'Enter a valid start and end time.';
  }
  if (normalizedStart >= normalizedEnd) return 'End time must be after start time.';

  // Past check pehle: guzra hua Sunday/early slot bhi "already
  // passed" hi hai. Normalized time se, taaki "2:00 PM" 2 AM na bane.
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = normalizedStart.split(':').map(Number);
  const startsAt = new Date(year, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0);
  if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= now.getTime()) {
    return 'This time has already passed. Choose a future time.';
  }

  // Slots sirf 9:00 AM-4:00 PM, aur Sunday ko bilkul nahi.
  if (normalizedStart < '09:00:00' || normalizedEnd > '16:00:00') {
    return 'Slots are available from 9:00 AM to 4:00 PM only.';
  }
  if (year && month && day &&
      new Date(year, month - 1, day).getDay() === 0) {
    return 'Sunday slots are not available. Choose another day.';
  }

  if (existingSlots.some((slot) => slotsOverlap({ start_time, end_time }, slot))) {
    return 'This slot overlaps an existing slot on this date.';
  }
  return null;
}

export function isBookedSlot(slot: {
  is_available?: boolean | null;
  is_booked?: boolean | null;
  booked_by?: unknown;
}): boolean {
  // Same meaning as student booking (lib/bookingSlots): a slot is
  // booked only when a student actually holds it. is_available=false
  // alone means unavailable, not booked, so it can still be deleted.
  return slot.is_booked === true ||
    (slot.booked_by !== null && slot.booked_by !== undefined && slot.booked_by !== '');
}

/**
 * Default slots auto-generate only the first time a month is seen with no
 * slots at all. Once generated (or once the peer deletes slots), the marker
 * stops deleted defaults from resurrecting on the next visit.
 */
export function shouldAutoGenerateMonth(input: {
  hasMarker: boolean;
  existingSlotCount: number;
}): boolean {
  return !input.hasMarker && input.existingSlotCount === 0;
}

export function autoGenerateMarkerKey(
  peerRegistrationNumber: string | number,
  year: number,
  monthIndex: number,
): string {
  return `peer_schedule_autogen:${peerRegistrationNumber}:${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}
