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

// Email OTP flow (20 Dec 2026): email par Supabase OTP bhejta hai,
// OTP sahi ho tab details milao, sab sahi tab new password.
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


// OTP table flow (20 Dec 2026, Varun ka order): email server galat
// hai, isliye code email se nahi jata. Kram: pehle email, Send
// Code dabate hi database ki OTP table mein nayi row banti hai,
// uske baad security details (registration, date of birth, phone)
// poochhi jati hain. Code tabhi dikhta hai jab sawal sahi hon,
// app mein email jaisa, masked email ke saath. Har code ek baar,
// 5 minute valid, jitne banein sab kaam aayein. Ek user ko 5 code
// ke baad aadhe ghante ka lock, usi din wahi code dobara nahi,
// code bilkul random 6-digit.
export async function createResetOtpRow(
  email: string,
  client: any = supabase,
): Promise<boolean> {
  try {
    const { data, error } = (await withNetworkTimeout(
      client.rpc('create_password_reset_otp', {
        p_email: email.trim().toLowerCase(),
      }),
      AUTH_TIMEOUTS.lookupMs,
      'Password reset code',
    )) as { data: unknown; error: unknown };
    return !error && data === true;
  } catch {
    return false;
  }
}

// Security sawal sahi hon tabhi code dikhta hai.
export async function revealResetOtp(
  details: ForgotPasswordDetails,
  client: any = supabase,
): Promise<string | null> {
  try {
    const { data, error } = (await withNetworkTimeout(
      client.rpc('reveal_password_reset_otp', {
        p_email: details.email,
        p_registration_number: Number(details.registrationNumber),
        p_date_of_birth: details.dateOfBirth,
        p_phone_number: details.phoneNumber,
      }),
      AUTH_TIMEOUTS.lookupMs,
      'Password reset code',
    )) as { data: unknown; error: unknown };
    if (error || typeof data !== 'string' || !/^\d{6}$/.test(data)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function verifyTableResetOtp(
  email: string,
  otp: string,
  client: any = supabase,
): Promise<boolean> {
  if (!/^\d{6}$/.test(otp.trim())) return false;
  try {
    const { data, error } = (await withNetworkTimeout(
      client.rpc('verify_password_reset_otp', {
        p_email: email.trim().toLowerCase(),
        p_otp: otp.trim(),
      }),
      AUTH_TIMEOUTS.lookupMs,
      'Password reset code check',
    )) as { data: unknown; error: unknown };
    return !error && data === true;
  } catch {
    return false;
  }
}

// Code match ho tabhi password badalta hai, code ek baar use hokar
// band ho jata hai. Match na ho to aage kuch nahi badalta.
export async function resetPasswordWithOtp(
  email: string,
  otp: string,
  newPassword: string,
  client: any = supabase,
): Promise<boolean> {
  if (!/^\d{6}$/.test(otp.trim())) return false;
  try {
    const { data, error } = (await withNetworkTimeout(
      client.rpc('reset_password_with_otp', {
        p_email: email.trim().toLowerCase(),
        p_otp: otp.trim(),
        p_new_password: newPassword,
      }),
      AUTH_TIMEOUTS.authMs,
      'Password reset',
    )) as { data: unknown; error: unknown };
    return !error && data === true;
  } catch {
    return false;
  }
}
