// Profile kitni complete hai: 5 information jo user khud bhar
// sakta hai — bio, phone, username, faculty/course, date of birth.
// Purana format bhi bhara hua gina jayega, 0/khaali nahi.
// Har ek ke 20 percent. Naam/email/registration compulsory hain,
// woh isme nahi gine jate.
import { normalizeLegacyDob, normalizeLegacyPhone } from './legacyProfileNormalize';

export interface ProfileCompletionInput {
  bio?: string | null;
  phone_number?: string | number | null;
  username?: string | null;
  course?: string | null;
  date_of_birth?: string | null;
}

export function profileCompletionPercent(
  profile: ProfileCompletionInput | null | undefined,
): number {
  if (!profile) return 0;
  const filled = [
    profile.bio,
    /^[6-9]\d{9}$/.test(normalizeLegacyPhone(profile.phone_number)) ? 'phone' : '',
    profile.username,
    profile.course,
    normalizeLegacyDob(profile.date_of_birth),
  ].filter((value) => value != null && String(value).trim() !== ''
    && String(value).trim() !== '0').length;
  return filled * 20;
}
