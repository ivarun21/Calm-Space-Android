/**
 * Input limits + new-password policy for Calm Space (Varun Kumar).
 *
 * Every TextInput gets a maxLength so a pasted megabyte of text can
 * never reach AsyncStorage, Supabase, or a notification payload.
 * Limits are generous for real use and consistent with the caps the
 * app already had (community post 5000, comment 2000, chat 500,
 * notification title 120 / message 1000, gratitude 200).
 * The database schema uses unbounded text columns, so these are
 * client-side abuse/DoS guards, not schema mirrors.
 */

export const INPUT_LIMITS = {
  /** Display/full name. */
  name: 100,
  /** RFC 5321 maximum email length. */
  email: 254,
  username: 50,
  registrationNumber: 32,
  /** Login identifier: email or registration number. */
  loginId: 254,
  /** Existing-password fields (login / current password). Generous so
   *  no existing user is locked out by the cap. */
  existingPassword: 128,
  /** New passwords: Supabase Auth (bcrypt) only uses the first 72
   *  bytes, so longer input would silently not add security. */
  newPassword: 72,
  search: 100,
  userIdSearch: 64,
  chatAlias: 50,
  journalEntry: 10000,
  gratitudeItem: 200,
  helpMessage: 2000,
  toolkitWord: 50,
  toolkitShortText: 200,
  toolkitLongText: 500,
} as const;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = INPUT_LIMITS.newPassword;

export type PasswordValidation =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Policy for NEW passwords only (registration, reset, change).
 * Never apply this to login — existing users must always be able to
 * sign in with the password they already have.
 */
export function validateNewPassword(password: string): PasswordValidation {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return {
      ok: false,
      error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return {
      ok: false,
      error: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
    };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return {
      ok: false,
      error: 'Password must include letters, numbers, and a special character.',
    };
  }
  return { ok: true };
}

/** Trim and hard-cap free text before it is stored or sent. */
export function sanitizeFreeText(text: string, maxLength: number): string {
  if (typeof text !== 'string') return '';
  return text.trim().slice(0, maxLength);
}
