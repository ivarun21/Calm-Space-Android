// Account settings validation + export helpers.
export const notificationsPrefKey = (userId: string) => `settings.v1.${userId}.notifications`;
export const reminderHourKey = (userId: string) => `settings.v1.${userId}.reminder_hour`;
export const reminderNotificationIdKey = (userId: string) => `settings.v1.${userId}.reminder_id`;
// Motivational quotes ke lage hue local notification id. Mood
// reminder wali key se alag hai taaki dono schedule ek dusre ko
// na todein; settings.v1 prefix ki wajah se logout cleanup mein
// ye key apne aap saaf ho jaati hai.
export const motivationalQuoteNotificationIdKey = (userId: string) =>
  `settings.v1.${userId}.motivational_quote_ids`;
// Mood reminder ke 6 slots: subah 8 se raat 9 se pehle tak
// (Varun, 22 Dec 2026).
export const REMINDER_HOURS = [8, 11, 14, 16, 18, 20] as const;

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}
export function isValidPhone(value: string): boolean {
  return /^[6-9]\d{9}$/.test(normalizePhone(value));
}
export function isValidCourse(value: string): boolean {
  const v = value.trim();
  return v.length >= 2 && v.length <= 80;
}
export function isValidReminderHour(hour: number): boolean {
  return (REMINDER_HOURS as readonly number[]).includes(hour);
}
/** Deletion needs the typed word AND the account password. */
export function deletionGateReady(typed: string, password: string): boolean {
  return typed.trim() === 'DELETE' && password.length > 0;
}
export function buildDataExport(parts: {
  profile: unknown; journal: unknown; gratitude: unknown; moods: unknown;
}): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...parts }, null, 2);
}

/** Age in whole years from a DD/MM/YYYY date of birth, or null if invalid. */
export function ageFromDob(dob: string, today = new Date()): number | null {
  const iso = dobToIso(dob);
  if (!iso) return null;
  const [year, month, day] = iso.split('-').map(Number);
  const birth = new Date(year, month - 1, day);
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null;
  let age = today.getFullYear() - year;
  const beforeBirthday = today.getMonth() < month - 1 ||
    (today.getMonth() === month - 1 && today.getDate() < day);
  if (beforeBirthday) age -= 1;
  return age;
}
export const MINIMUM_REGISTRATION_AGE = 16;

/** Form/purana DOB -> YYYY-MM-DD (database). Null when invalid. */
export function dobToIso(dob: string): string | null {
  const text = dob.trim();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (!iso && !dmy) return null;
  const [day, month, year] = iso
    ? [Number(iso[3]), Number(iso[2]), Number(iso[1])]
    : [Number(dmy![1]), Number(dmy![2]), Number(dmy![3])];
  const birth = new Date(year, month - 1, day);
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Duplicate par aasan shabdon wala message, technical shabd nahi. */
export function duplicateMessage(error: unknown): string | null {
  const e = error as { code?: string; message?: string; details?: string } | null;
  const text = `${e?.message ?? ''} ${e?.details ?? ''}`.toLowerCase();
  if (e?.code !== '23505' && !text.includes('duplicate') && !text.includes('already exists')) return null;
  if (text.includes('username')) return 'This username is already taken. Please choose another one.';
  if (text.includes('phone')) return 'This phone number is already used by another account.';
  if (text.includes('registration')) return 'This registration number is already used by another account.';
  if (text.includes('email')) return 'This email is already registered. Please log in instead.';
  return 'These details are already used by another account.';
}

/** Purani settings value naye default par: galat/khaali ho to
 * notification on aur reminder ke naye 6 slot hi chalenge. */
export function normalizeLegacyNotificationSetting(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const text = String(value ?? '').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(text);
}
export function normalizeLegacyReminderHour(value: unknown): number {
  const hour = Number(value);
  return isValidReminderHour(hour) ? hour : REMINDER_HOURS[0];
}
