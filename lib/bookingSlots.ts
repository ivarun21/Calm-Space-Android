/** Pure slot helpers shared by student booking and expert schedule/clients. */

export interface BookableSlotLike {
  start_time?: unknown;
  end_time?: unknown;
  is_available?: unknown;
  is_booked?: unknown;
  booked_by?: unknown;
}

/** YYYY-MM-DD in the device's local timezone (never UTC-shifted). */
export function localDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Normalize "9:00 AM", "09:00" or "09:00:00" to "HH:MM:SS"; null if invalid. */
export function normalizeSessionTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/.exec(value.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? '0');
  const period = match[4]?.toUpperCase();
  if (minute > 59 || second > 59) return null;
  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'PM' && hour !== 12) hour += 12;
    if (period === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

/** "9:00 AM" for display; never throws on legacy null/garbage times. */
export function formatSlotTime(value: unknown): string {
  const normalized = normalizeSessionTime(value);
  if (!normalized) return 'Time not set';
  const hour = Number(normalized.slice(0, 2));
  const minute = normalized.slice(3, 5);
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  return `${displayHour}:${minute} ${period}`;
}

/** Sessions never start before 9:00 AM (Varun, 21 Dec 2026). */
export const SLOT_DAY_START = '09:00:00';
/** Sessions end by 4:00 PM; nothing after that (Varun, 29 Dec 2026). */
export const SLOT_DAY_END = '16:00:00';

/**
 * True only for a slot fully inside 9:00 AM-4:00 PM. A legacy row
 * with no usable end time counts only when a normal 50-minute
 * session starting then still ends by 4:00 PM.
 */
export function isSlotWithinDay(startValue: unknown, endValue?: unknown): boolean {
  const start = normalizeSessionTime(startValue);
  if (!start || start < SLOT_DAY_START || start >= SLOT_DAY_END) return false;
  const end = normalizeSessionTime(endValue);
  if (end) return end > start && end <= SLOT_DAY_END;
  return start <= '15:10:00';
}

/** True for a Sunday YYYY-MM-DD (local calendar day, never UTC). */
/** Purani slot date timestamp/DD-MM-YYYY ho to YYYY-MM-DD. */
export function normalizeSlotDate(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : '';
}

export function isSundayDateString(date: string): boolean {
  const [year, month, day] = normalizeSlotDate(date).split('-').map(Number);
  if (!year || !month || !day) return false;
  return new Date(year, month - 1, day).getDay() === 0;
}

/**
 * A date students may book and providers may add slots on: today or
 * later, never a Sunday. Past dates and Sundays stay unselectable in
 * every calendar (student booking, expert schedule, peer schedule).
 */
export function isBookableDate(date: string, now: Date = new Date()): boolean {
  const normalized = normalizeSlotDate(date);
  return !!normalized && normalized >= localDateString(now) && !isSundayDateString(normalized);
}

export function isBookedSlot(slot: BookableSlotLike): boolean {
  return slot.is_booked === true ||
    (slot.booked_by !== null && slot.booked_by !== undefined && slot.booked_by !== '');
}

/**
 * Slots a student may still book: available, not booked, not in the
 * past, never on a Sunday, and fully inside 9:00 AM-4:00 PM. Past
 * dates and Sundays yield none (old Sunday/8 AM rows already in the
 * database stay hidden); for today, start times at/before the local
 * current time are hidden.
 */
export function filterBookableSlots<T extends BookableSlotLike>(
  slots: readonly T[],
  date: string,
  now: Date = new Date(),
): T[] {
  const today = localDateString(now);
  const normalizedDate = normalizeSlotDate(date);
  if (!normalizedDate || normalizedDate < today || isSundayDateString(normalizedDate)) return [];
  const nowTime = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join(':');
  return slots.filter((slot) => {
    // Legacy rows may have NULL is_available/is_booked; only an explicit
    // false hides a slot, otherwise old experts show no times at all.
    if (slot.is_available === false || isBookedSlot(slot)) return false;
    const start = normalizeSessionTime(slot.start_time);
    if (!start || !isSlotWithinDay(slot.start_time, slot.end_time)) return false;
    return normalizedDate > today || start > nowTime;
  });
}

/**
 * Slots shown on a provider's own schedule. Old accounts can still
 * carry legacy 8 AM / Sunday / past-date rows in the database; those
 * never show again (sab slot 9:00 AM-4:00 PM, Sunday/past band — Varun,
 * 29 Dec 2026). Booked or not makes no difference here: a booked
 * legacy session still shows in the clients/session list, just not
 * as a schedule slot. Today's already-passed 9 AM+ slots stay, so
 * the provider can still see/manage today's booked slots.
 */
export function filterVisibleScheduleSlots<
  T extends BookableSlotLike & { date?: unknown },
>(slots: readonly T[], now: Date = new Date()): T[] {
  return slots.filter((slot) => {
    if (!isBookableDate(normalizeSlotDate(slot.date), now)) return false;
    return isSlotWithinDay(slot.start_time, slot.end_time);
  });
}

/** True when [start,end) overlaps any existing slot (exact dup included). */
export function overlapsExistingSlot(
  start: string,
  end: string,
  existing: readonly BookableSlotLike[],
): boolean {
  const normalizedStart = normalizeSessionTime(start);
  const normalizedEnd = normalizeSessionTime(end);
  if (!normalizedStart || !normalizedEnd) return true;
  return existing.some((slot) => {
    const slotStart = normalizeSessionTime(slot.start_time);
    const slotEnd = normalizeSessionTime(slot.end_time);
    return Boolean(slotStart && slotEnd &&
      normalizedStart < slotEnd && normalizedEnd > slotStart);
  });
}
