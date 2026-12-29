// Login self-heal: a signed-in account whose profile row is missing
// (signup trigger clash, half-finished delete, legacy account) used
// to dead-end at "could not load your profile" forever. Rebuild the
// row from the account's own signup metadata, exactly like the
// registration safety net, so the user can get in. Only ever writes
// the signed-in user's own row (RLS also enforces id = auth.uid()).

import { supabase } from '@/lib/supabase';
import { ensureSession } from '@/lib/ensureSession';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';
import { normalizeRole, type Role } from '@/lib/rbac';
import { facultyProfilePictureIndex, randomProfilePictureIndex } from '@/lib/profilePhotoStorage';
import { isAccountNotFoundError } from '@/lib/userError';
import { courseValueFromList } from '@/constants/courses';
import { validateDateOfBirth } from '@/lib/validation';
import { normalizeLegacyDob, normalizeLegacyName, normalizeLegacyPhone, normalizeLegacyRegistration, normalizeLegacyUsername } from '@/lib/legacyProfileNormalize';

export type ProfileSeed = {
  id: string;
  email: string;
  name: string;
  username: string;
  type: Role;
  registration_number?: number;
  phone_number?: number;
  course?: string;
  date_of_birth?: string;
};

/** Profile pehli baar bani (email-confirmation ke baad pehla
 * login): Admin ko naye user ka push. Server account ki umar
 * verify karta hai, isliye purane account ki profile dobara
 * banne par galat push nahi jayega. */
function pushNewUser(userId: string): void {
  void import('./notificationService')
    .then((m) => m.requestEventPush('new_user', userId))
    .catch(() => undefined);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function digits(value: unknown): number | undefined {
  const raw = normalizeLegacyRegistration(value);
  return /^\d+$/.test(raw) ? Number(raw) : undefined;
}

function isoDob(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const iso = normalizeLegacyDob(raw);
  // Sirf asal calendar date aur sahi umar wali DOB hi save ho.
  return validateDateOfBirth(iso).ok ? iso : undefined;
}

/** Build the profile row for a signed-in user from signup metadata. */
export function profileSeedFromUser(user: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): ProfileSeed | null {
  const email = text(user.email);
  if (!user.id || !email) return null;
  const meta = user.user_metadata ?? {};
  const seed: ProfileSeed = {
    id: user.id,
    email: email.toLowerCase(),
    name: normalizeLegacyName(meta.name),
    username: normalizeLegacyUsername(meta.username, user.id),
    // Naya account hamesha STUDENT; peer/expert admin banata hai.
    type: 'STUDENT',
  };
  const reg = digits(meta.registration_number);
  // Registration number register page par nahi manga jata
  // (Varun, 25 Dec 2026); login ke baad Update Your Profile
  // page par bharna compulsory hai. Metadata me ho to seed karo.
  if (reg !== undefined && reg > 0 && Number.isSafeInteger(reg)) {
    seed.registration_number = reg;
  }
  const phone = digits(normalizeLegacyPhone(meta.phone_number));
  if (phone !== undefined && /^[6-9]\d{9}$/.test(String(phone))) seed.phone_number = phone;
  // Course list me se hi ho, list ke bahar wala save nahi hoga.
  const course = courseValueFromList(text(meta.course));
  if (course) seed.course = course;
  const dob = isoDob(meta.date_of_birth);
  if (dob) seed.date_of_birth = dob;
  return seed;
}

/**
 * Make sure the signed-in user's profile row exists. Returns the
 * profile type when the row is there (already or just rebuilt),
 * otherwise null so the caller can show its retry screen.
 */
export async function ensureOwnProfile(user: {
  id: string;
  email?: string | null;
  created_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): Promise<Role | 'ACCOUNT_NOT_FOUND' | null> {
  // Every step is time-bounded: a hung request used to leave login on
  // a spinner forever. Any timeout/failure returns null and the
  // caller shows its Retry screen instead of guessing a destination.
  // Session hi na ho ya dusre user ka ho to profiles ko haath
  // mat lagao: anon call log me "permission denied" deti hai aur
  // purani id se upsert foreign key todta hai.
  try {
    // Purana session pehle taaza karo, warna sahi login par bhi
    // profile lookup fail hokar retry screen atki rehti thi.
    const session = await ensureSession(user.id);
    if (!session) return null;
  } catch {
    return null;
  }
  let existing: { type?: unknown } | null;
  let error: unknown;
  try {
    ({ data: existing, error } = await withNetworkTimeout(
      supabase.from('profiles').select('type').eq('id', user.id).maybeSingle(),
      AUTH_TIMEOUTS.profileMs,
      'Profile lookup',
    ));
  } catch {
    return null;
  }
  if (!error && existing) {
    // Email-confirmation ke baad pehla login: profile trigger se
    // pehle hi bani hoti hai, register wala push gaya hi nahi.
    // Account 15 minute se naya ho to Admin push yahin se bhej
    // do; server umar phir verify karta hai aur dedupe ek hi
    // push rakhta hai.
    const accountAge = Date.now() - new Date(String(user.created_at)).getTime();
    if (Number.isFinite(accountAge) && accountAge >= 0 &&
        accountAge <= 15 * 60 * 1000) {
      pushNewUser(user.id);
    }
    return normalizeRole(existing.type as string);
  }
  if (isAccountNotFoundError(error)) return 'ACCOUNT_NOT_FOUND';
  if (error) return null; // fetch failed: do not guess, caller retries

  // Profile row nahi hai. Admin/database se account hi delete ho
  // gaya ho to profile dobara banana galat hoga: pehle server se
  // pakka karo ki auth account ab bhi hai. Network fail par null
  // (retry screen), pakka delete par ACCOUNT_NOT_FOUND.
  try {
    const { data, error: userError } = await withNetworkTimeout(
      supabase.auth.getUser(),
      AUTH_TIMEOUTS.profileMs,
      'Account check',
    );
    if (isAccountNotFoundError(userError)) return 'ACCOUNT_NOT_FOUND';
    if (userError || !data.user || data.user.id !== user.id) return null;
  } catch (err) {
    return isAccountNotFoundError(err) ? 'ACCOUNT_NOT_FOUND' : null;
  }

  const seed = profileSeedFromUser(user);
  if (!seed) return null;
  // Registration number na ho tab bhi profile row banti hai;
  // Update Your Profile gate use bharne par majboor karega.
  // Full seed first; on a clash (username/reg/phone taken by an old
  // row) fall back to the minimal row so login is never blocked.
  try {
    const full = await withNetworkTimeout(
      supabase
        .from('profiles')
        .upsert({ ...seed, profile_picture_index: facultyProfilePictureIndex(seed.course) }, { onConflict: 'id' })
        .select('type')
        .maybeSingle(),
      AUTH_TIMEOUTS.profileMs,
      'Profile creation',
    );
    if (!full.error && full.data) {
      pushNewUser(seed.id);
      return normalizeRole(full.data.type) ?? seed.type;
    }
  } catch {
    return null;
  }

  try {
    const minimal = await withNetworkTimeout(
      supabase
        .from('profiles')
        .upsert(
          { id: seed.id, email: seed.email, name: seed.name, username: `u_${seed.id.slice(0, 12)}`, type: seed.type, registration_number: seed.registration_number ?? null, profile_picture_index: randomProfilePictureIndex() },
          { onConflict: 'id' },
        )
        .select('type')
        .maybeSingle(),
      AUTH_TIMEOUTS.profileMs,
      'Profile creation',
    );
    if (!minimal.error && minimal.data) {
      pushNewUser(seed.id);
      return normalizeRole(minimal.data.type) ?? seed.type;
    }
  } catch {
    return null;
  }
  return null;
}
