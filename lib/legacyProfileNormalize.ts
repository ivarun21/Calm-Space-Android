// Purane user ka data naye user jaisa saaf format mein dikhe aur
// save ho (Varun, 29 Dec 2026). Kuch delete nahi hota: jo asal
// value pehchani jaaye wahi naye format mein badalti hai, jo na
// pehchani jaaye woh waisi hi rehti hai taaki user khud theek kar
// sake. Khaali jagah par naye user wala default milta hai.
import { courseValueFromList } from '@/constants/courses';
import { normalizeRole } from '@/lib/rbac';
import { validatePhone } from '@/lib/validation';

function rawText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  return text === '0' || text.toLowerCase() === 'null' ? '' : text;
}

export function normalizeLegacyPhone(value: unknown): string {
  const raw = rawText(value).replace(/\.0+$/, '');
  const check = validatePhone(raw);
  if (check.ok) return check.value;
  const digits = raw.replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  const recheck = validatePhone(local);
  return recheck.ok ? recheck.value : raw.replace(/[\s()-]/g, '');
}

export function normalizeLegacyRegistration(value: unknown): string {
  return rawText(value).replace(/[\s-]/g, '').replace(/\.0+$/, '');
}

/** Har purana DOB format database wale YYYY-MM-DD mein. */
export function normalizeLegacyDob(value: unknown): string {
  const text = rawText(value);
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
      : null;
  if (!parts) return '';
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function normalizeLegacyUsername(value: unknown, id?: unknown): string {
  const cleaned = rawText(value).toLowerCase().replace(/\s/g, '')
    .replace(/[^a-z0-9._]/g, '');
  if (/^[a-z0-9][a-z0-9._]{2,49}$/.test(cleaned)) return cleaned;
  const suffix = rawText(id).replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase();
  return suffix ? `u_${suffix}` : cleaned;
}

export function normalizeLegacyName(value: unknown, fallback = 'User'): string {
  return rawText(value).replace(/\s+/g, ' ') || fallback;
}

export function normalizeLegacyEmail(value: unknown): string {
  return rawText(value).toLowerCase();
}

export function normalizeLegacyBio(value: unknown): string {
  return rawText(value).slice(0, 300);
}

export function normalizeLegacyCourse(value: unknown): string | null {
  const raw = rawText(value);
  if (!raw) return null;
  return courseValueFromList(raw) ?? raw;
}

export function normalizeLegacyPictureIndex(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(rawText(value));
  return Number.isInteger(number) && number >= 0 ? number : 0;
}

export interface LegacyProfileLike {
  id?: unknown;
  name?: unknown;
  username?: unknown;
  type?: unknown;
  registration_number?: unknown;
  course?: unknown;
  phone_number?: unknown;
  date_of_birth?: unknown;
  email?: unknown;
  profile_picture_index?: unknown;
  bio?: unknown;
  [key: string]: unknown;
}

/** Screen par har purana profile naye format/default ke saath. */
export function normalizeLegacyProfile<T extends LegacyProfileLike>(profile: T): T {
  const email = normalizeLegacyEmail(profile.email);
  const username = normalizeLegacyUsername(profile.username, profile.id);
  const registration = normalizeLegacyRegistration(profile.registration_number);
  const phone = normalizeLegacyPhone(profile.phone_number);
  return {
    ...profile,
    name: normalizeLegacyName(profile.name, username || email.split('@')[0] || 'User'),
    username,
    type: normalizeRole(rawText(profile.type)) ?? 'STUDENT',
    registration_number: /^\d+$/.test(registration) ? Number(registration) : profile.registration_number,
    course: normalizeLegacyCourse(profile.course),
    phone_number: /^\d+$/.test(phone) ? Number(phone) : profile.phone_number,
    date_of_birth: normalizeLegacyDob(profile.date_of_birth) || profile.date_of_birth,
    email,
    profile_picture_index: normalizeLegacyPictureIndex(profile.profile_picture_index),
    bio: normalizeLegacyBio(profile.bio),
  };
}

export interface LegacyProfilePatch {
  registrationNumber?: string;
  phoneNumber?: string;
  username?: string;
  course?: string;
  dateOfBirth?: string;
}

/**
 * Database mein peeche save karne wala patch. Sirf pehchani hui
 * asal value naye format mein jaati hai; khaali/galat value ko
 * chhua nahi jaata (gate wahi maangega), kuch delete nahi hota.
 */
export function legacyProfilePatch(profile: LegacyProfileLike): LegacyProfilePatch {
  const patch: LegacyProfilePatch = {};
  const registration = normalizeLegacyRegistration(profile.registration_number);
  if (/^\d+$/.test(registration) && Number(registration) > 0
    && rawText(profile.registration_number) !== registration) {
    patch.registrationNumber = registration;
  }
  const phone = normalizeLegacyPhone(profile.phone_number);
  if (validatePhone(phone).ok && rawText(profile.phone_number) !== phone) {
    patch.phoneNumber = phone;
  }
  const dob = normalizeLegacyDob(profile.date_of_birth);
  if (dob && rawText(profile.date_of_birth).slice(0, 10) !== dob) {
    patch.dateOfBirth = dob;
  }
  const username = normalizeLegacyUsername(profile.username, profile.id);
  if (username && rawText(profile.username) !== username) {
    patch.username = username;
  }
  const course = normalizeLegacyCourse(profile.course);
  if (course && rawText(profile.course) !== course
    && courseValueFromList(rawText(profile.course))) {
    patch.course = course;
  }
  return patch;
}
