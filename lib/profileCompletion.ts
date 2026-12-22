// Profile kitni complete hai: 5 information jo user khud bhar
// sakta hai — bio, phone, username, faculty/course, date of birth.
// Har ek ke 20 percent. Naam/email/registration compulsory hain,
// woh isme nahi gine jate.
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
    profile.phone_number,
    profile.username,
    profile.course,
    profile.date_of_birth,
  ].filter((value) => value != null && String(value).trim() !== '').length;
  return filled * 20;
}
