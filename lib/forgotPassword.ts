import { supabase } from '@/lib/supabase';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';
import { validateEmail, validateRegistrationNumber } from '@/lib/validation';

export interface ForgotPasswordDetails {
  email: string;
  registrationNumber: string;
  dateOfBirth: string;
  phoneNumber: string;
}

export type ForgotSecurityDetails = Omit<ForgotPasswordDetails, 'email'>;

export type ForgotPasswordCheck =
  | { ok: true; value: ForgotPasswordDetails }
  | { ok: false; error: string };

export type ForgotSecurityCheck =
  | { ok: true; value: ForgotSecurityDetails }
  | { ok: false; error: string };

// DOB calendar se DD/MM/YYYY aati hai (Settings wala hi format),
// purani YYYY-MM-DD bhi chalegi. Database ko hamesha YYYY-MM-DD
// jati hai, isliye format ki wajah se sahi DOB reject nahi hogi.
function normalizeDateOfBirth(input: string): string | null {
  const text = input.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const indian = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : indian
      ? [Number(indian[3]), Number(indian[2]), Number(indian[1])]
      : [0, 0, 0];
  if (!year) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900
    || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
    || date.getTime() > Date.now()
  ) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

// Phone +91, 91, 0 ya spaces ke saath aaye to bhi wahi 10 digit
// bante hain jo profile mein save hote hain.
function normalizePhoneNumber(input: string): string | null {
  let digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^\d{10}$/.test(digits) ? digits : null;
}

// Format checks only. Whether the details match an account is decided
// by the database RPC, and the screen shows one generic message for
// every mismatch so nothing about an account is revealed.
export function validateForgotSecurityDetails(
  input: ForgotSecurityDetails,
): ForgotSecurityCheck {
  const registrationNumber = input.registrationNumber.replace(/[\s-]/g, '');
  const reg = validateRegistrationNumber(registrationNumber);
  if (!reg.ok || !/^\d+$/.test(reg.value)) {
    return { ok: false, error: 'Enter a valid registration number.' };
  }
  const dateOfBirth = normalizeDateOfBirth(input.dateOfBirth);
  if (!dateOfBirth) {
    return { ok: false, error: 'Select your date of birth from the calendar.' };
  }
  const phoneNumber = normalizePhoneNumber(input.phoneNumber);
  if (!phoneNumber) {
    return { ok: false, error: 'Enter a valid 10-digit phone number.' };
  }
  return {
    ok: true,
    value: { registrationNumber: reg.value, dateOfBirth, phoneNumber },
  };
}

export function validateForgotPasswordDetails(
  input: ForgotPasswordDetails,
): ForgotPasswordCheck {
  const email = validateEmail(input.email.trim());
  if (!email.ok) return { ok: false, error: 'Enter a valid email address.' };
  const security = validateForgotSecurityDetails(input);
  if (!security.ok) return security;
  return {
    ok: true,
    value: { email: email.value.trim().toLowerCase(), ...security.value },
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
  const matched = await verifyResetDetails(details, client);
  if (matched !== 'matched') return { sent: false };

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
export type ResetOtpResult =
  | { sent: true }
  | { sent: false; reason: 'rate_limited' | 'email_not_ready' | 'network' | 'failed' };

// Code kyun nahi gaya, wajah saaf rakho. Supabase ka apna email
// sender sirf team ke email par bhejta hai aur ghante me 2 email
// ki limit hai: bina custom SMTP ke student ke Gmail par code
// jayega hi nahi, aur pehle app har wajah ko ek hi "wait and try
// again" bana deta tha, isliye asal dikkat dikhti hi nahi thi.
function resetOtpFailure(error: unknown): ResetOtpResult {
  const e = error as { code?: string; status?: number; message?: string } | null;
  const text = `${e?.code ?? ''} ${e?.message ?? ''}`.toLowerCase();
  if (e?.status === 429 || text.includes('rate limit')
      || text.includes('over_email_send_rate_limit')) {
    return { sent: false, reason: 'rate_limited' };
  }
  if (text.includes('email_address_not_authorized')
      || text.includes('email address not authorized')
      || text.includes('smtp')) {
    return { sent: false, reason: 'email_not_ready' };
  }
  if (text.includes('network') || text.includes('fetch')
      || text.includes('timed out')) {
    return { sent: false, reason: 'network' };
  }
  return { sent: false, reason: 'failed' };
}

export function resetOtpErrorMessage(result: ResetOtpResult): string {
  if (result.sent) return '';
  switch (result.reason) {
    case 'rate_limited':
      return 'Too many codes asked for. Please wait some time and try again.';
    case 'email_not_ready':
      return 'The email code service is not ready yet. Please contact the Support Team.';
    case 'network':
      return 'No connection. Please check your internet and try again.';
    default:
      return 'The code could not be sent to your email. Please wait a moment and try again.';
  }
}

export async function sendResetOtpDetailed(
  email: string,
  client: any = supabase,
): Promise<ResetOtpResult> {
  try {
    const { error } = (await withNetworkTimeout(
      client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: 'calmspace://reset-password',
      }),
      AUTH_TIMEOUTS.authMs,
      'Password reset email',
    )) as { error: unknown };
    return error ? resetOtpFailure(error) : { sent: true };
  } catch (error) {
    return resetOtpFailure(error);
  }
}

export async function sendResetOtp(
  email: string,
  client: any = supabase,
): Promise<boolean> {
  return (await sendResetOtpDetailed(email, client)).sent;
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

export type ResetDetailsResult =
  | 'matched' | 'mismatch' | 'rate_limited' | 'error';

function isMissingRpc(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === 'PGRST202' || e?.code === '42883'
    || /function .* does not exist|could not find the function/i
      .test(e?.message ?? '');
}

// Sahi details par bhi "galat information" isliye aata tha kyunki
// har nakami ek hi message ban jati thi: rate limit, network ya
// server error bhi mismatch dikhta tha. Ab wajah alag milti hai,
// lekin kaunsi detail galat hai ye ab bhi nahi bataya jata.
export async function verifyResetDetails(
  details: ForgotPasswordDetails,
  client: any = supabase,
): Promise<ResetDetailsResult> {
  const args = {
    p_email: details.email,
    p_registration_number: Number(details.registrationNumber),
    p_date_of_birth: details.dateOfBirth,
    p_phone_number: details.phoneNumber,
  };
  try {
    const { data, error } = (await withNetworkTimeout(
      client.rpc('verify_password_reset_details_v2', args),
      AUTH_TIMEOUTS.lookupMs,
      'Password reset details check',
    )) as { data: unknown; error: unknown };
    if (!error) {
      if (data === 'matched' || data === true) return 'matched';
      if (data === 'rate_limited') return 'rate_limited';
      if (data === 'mismatch' || data === false) return 'mismatch';
      return 'error';
    }
    if (!isMissingRpc(error)) return 'error';
  } catch {
    return 'error';
  }
  // Naya check server par abhi na ho to purana boolean wala chalega,
  // taaki app update aur server update alag-alag ho saken.
  try {
    const { data, error } = (await withNetworkTimeout(
      client.rpc('verify_password_reset_details', args),
      AUTH_TIMEOUTS.lookupMs,
      'Password reset details check',
    )) as { data: unknown; error: unknown };
    if (error) return 'error';
    return data === true ? 'matched' : 'mismatch';
  } catch {
    return 'error';
  }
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
