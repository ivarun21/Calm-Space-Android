import { supabase } from '@/lib/supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';
import { validateEmail, validateRegistrationNumber } from '@/lib/validation';

export interface ForgotPasswordDetails {
  email: string;
  registrationNumber: string;
  dateOfBirth: string;
  phoneNumber: string;
}

export type ForgotPasswordCheck =
  | { ok: true; value: ForgotPasswordDetails }
  | { ok: false; error: string };

// Format checks only. Whether the details match an account is decided
// by the database RPC, and the screen shows one generic message for
// every mismatch so nothing about an account is revealed.
export function validateForgotPasswordDetails(
  input: ForgotPasswordDetails,
): ForgotPasswordCheck {
  const email = validateEmail(input.email.trim());
  if (!email.ok) return { ok: false, error: 'Enter a valid email address.' };
  const reg = validateRegistrationNumber(input.registrationNumber.trim());
  if (!reg.ok || !/^\d+$/.test(reg.value)) {
    return { ok: false, error: 'Enter a valid registration number.' };
  }
  const dob = input.dateOfBirth.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob))) {
    return { ok: false, error: 'Enter your date of birth as YYYY-MM-DD.' };
  }
  const phoneDigits = input.phoneNumber.replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 13) {
    return { ok: false, error: 'Enter a valid phone number.' };
  }
  return {
    ok: true,
    value: {
      email: email.value.trim().toLowerCase(),
      registrationNumber: reg.value,
      dateOfBirth: dob,
      phoneNumber: phoneDigits,
    },
  };
}

export const FORGOT_PASSWORD_GENERIC_MESSAGE =
  'If those details match an account, a password reset link has been sent to the email address.';

export async function requestPasswordReset(
  details: ForgotPasswordDetails,
  client: any = supabase,
): Promise<{ sent: boolean }> {
  // Details must match the profile in the database first. A mismatch,
  // a missing account and a rate limit all look the same here.
  const { data: matched, error: matchError } = (await withNetworkTimeout(
    client.rpc('verify_password_reset_details', {
      p_email: details.email,
      p_registration_number: Number(details.registrationNumber),
      p_date_of_birth: details.dateOfBirth,
      p_phone_number: details.phoneNumber,
    }),
    AUTH_TIMEOUTS.lookupMs,
    'Password reset details check',
  )) as { data: unknown; error: unknown };
  if (matchError || matched !== true) return { sent: false };

  const { error } = (await withNetworkTimeout(
    client.auth.resetPasswordForEmail(details.email, {
      redirectTo: 'calmspace://reset-password',
    }),
    AUTH_TIMEOUTS.authMs,
    'Password reset email',
  )) as { error: unknown };
  return { sent: !error };
}

// Email OTP flow (20 Dec 2026): security details sahi hon tab
// Supabase recovery email bhejta hai, 6-digit code usi email mein
// aata hai, app mein code kabhi nahi dikhta.
export async function sendResetOtp(
  email: string,
  client: any = supabase,
): Promise<boolean> {
  // Sach batao: email bhejne wala raasta latke ya error de to false.
  // Pehle error chhup jata tha aur screen jhootha "code bhej diya"
  // bolti thi, jabki code gaya hi nahi hota tha.
  try {
    const { error } = (await withNetworkTimeout(
      client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: 'calmspace://reset-password',
      }),
      AUTH_TIMEOUTS.authMs,
      'Password reset email',
    )) as { error: unknown };
    return !error;
  } catch {
    return false;
  }
}

export async function verifyResetOtp(
  email: string,
  otp: string,
  client: any = supabase,
): Promise<boolean> {
  if (!/^\d{6}$/.test(otp.trim())) return false;
  const { data, error } = (await withNetworkTimeout(
    client.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: otp.trim(),
      type: 'recovery',
    }),
    AUTH_TIMEOUTS.authMs,
    'Password reset OTP',
  )) as { data: any; error: unknown };
  if (error || !data?.session) return false;
  // Ek OTP ek baar: use ka record database mein rakho.
  try {
    const marked = await client.rpc('mark_reset_otp_used');
    if (!marked.error && marked.data !== true) {
      await client.auth.signOut({ scope: 'local' });
      return false;
    }
  } catch {
    // Record RPC na ho to Supabase ka single-use OTP hi parat hai.
  }
  return true;
}

export async function verifyResetDetails(
  details: ForgotPasswordDetails,
  client: any = supabase,
): Promise<boolean> {
  const { data, error } = (await withNetworkTimeout(
    client.rpc('verify_password_reset_details', {
      p_email: details.email,
      p_registration_number: Number(details.registrationNumber),
      p_date_of_birth: details.dateOfBirth,
      p_phone_number: details.phoneNumber,
    }),
    AUTH_TIMEOUTS.lookupMs,
    'Password reset details check',
  )) as { data: unknown; error: unknown };
  return !error && data === true;
}

// Screen par poori email kabhi nahi: pehla akshar, teen X, domain.
// varunking@gmail.com -> vXXX@gmail.com, guess karna mushkil.
export function maskEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return 'your email';
  return `${trimmed[0]}XXX@${trimmed.slice(at + 1)}`;
}



// OTP sirf email par jata hai (20 Dec 2026, Varun ka order): code
// app mein kabhi nahi dikhta. Supabase Auth recovery email bhejta
// hai, usi email mein 6-digit code likha aata hai. User email app
// mein code dekh kar yahan daalta hai. Password tabhi badalta hai
// jab New Password screen poori karke Update dabaye. Code sahi ho,
// New screen tak pahunche aur back kar jaye to password nahi
// badalta, purana password hi rehta hai.
export async function updatePasswordAfterOtp(
  newPassword: string,
  client: any = supabase,
): Promise<boolean> {
  try {
    const { error } = (await withNetworkTimeout(
      client.auth.updateUser({ password: newPassword }),
      AUTH_TIMEOUTS.authMs,
      'Password update',
    )) as { error: unknown };
    return !error;
  } catch {
    return false;
  }
}

// Code sahi hone ke baad back karne par recovery session band kar
// do. Password yahan kabhi nahi badalta, isliye purana password
// waise hi chalta rehta hai.
export async function abandonPasswordReset(
  client: any = supabase,
): Promise<void> {
  try {
    await client.auth.signOut({ scope: 'local' });
  } catch {
    // Session band karna best effort hai, password nahi badla hai.
  }
}
