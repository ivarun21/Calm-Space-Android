// Multi-factor authentication (TOTP authenticator app) via Supabase
// Auth MFA. Enrolling is opt-in per user from Settings; once a verified
// factor exists, every new sign-in must also enter the 6-digit code
// (the root layout gate enforces this before any protected screen).
//
// Supabase side: Authentication -> Providers/Settings -> enable
// "Multi-Factor Authentication (TOTP)" in the dashboard. Until that is
// on, enroll calls return an error and the UI says so plainly.

import { supabase } from './supabase';
import { validateTotpCode } from './validation';

export type MfaFactor = {
  id: string;
  friendlyName: string | null;
  status: 'verified' | 'unverified';
  createdAt: string | null;
};

export type MfaEnrollment = {
  factorId: string;
  /** SVG markup for the QR code (render with SvgXml). Never log it. */
  qrCodeSvg: string;
  /** Manual-entry secret for authenticator apps. Never log it. */
  secret: string;
  uri: string;
};

/**
 * Pure decision used by the root layout: a session that has a verified
 * factor (nextLevel aal2) but only password assurance (aal1) must pass
 * the OTP gate before protected screens render.
 */
export function needsMfaChallenge(aal: {
  currentLevel: string | null | undefined;
  nextLevel: string | null | undefined;
} | null | undefined): boolean {
  if (!aal) return false;
  return aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2';
}

export async function getMfaState(): Promise<{
  factors: MfaFactor[];
  needsChallenge: boolean;
  error: string | null;
}> {
  try {
    const [{ data: factorData, error: factorError }, { data: aal, error: aalError }] =
      await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
    if (factorError || aalError) {
      return { factors: [], needsChallenge: false, error: 'Authenticator status could not be loaded.' };
    }
    const factors = (factorData?.totp ?? []).map((f) => ({
      id: f.id,
      friendlyName: f.friendly_name ?? null,
      status: f.status,
      createdAt: f.created_at ?? null,
    }));
    return { factors, needsChallenge: needsMfaChallenge(aal), error: null };
  } catch {
    return { factors: [], needsChallenge: false, error: 'Authenticator status could not be loaded.' };
  }
}

export async function startMfaEnrollment(): Promise<
  { ok: true; enrollment: MfaEnrollment } | { ok: false; error: string }
> {
  // Clear stale unverified factors first: Supabase keeps them forever
  // and a half-finished setup would otherwise pile up duplicates.
  const { factors } = await getMfaState();
  for (const factor of factors.filter((f) => f.status === 'unverified')) {
    await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Calm Space authenticator',
    issuer: 'Calm Space',
  });
  if (error || !data) {
    return {
      ok: false,
      error: 'Authenticator setup is not available right now. It may need to be enabled for this app first.',
    };
  }
  return {
    ok: true,
    enrollment: {
      factorId: data.id,
      qrCodeSvg: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    },
  };
}

/** Verify a 6-digit code against a factor (enrollment or login gate). */
export async function verifyMfaCode(
  factorId: string,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const checked = validateTotpCode(code);
  if (!checked.ok) return checked;
  if (!factorId) return { ok: false, error: 'Authenticator not found. Please sign in again.' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: checked.value,
  });
  if (error) return { ok: false, error: 'That code did not match. Check your authenticator app and try again.' };
  return { ok: true };
}

/**
 * Turn MFA off. Supabase requires an aal2 session to unenroll a verified
 * factor; we additionally re-check the account password first so an
 * unlocked phone alone cannot strip the second factor.
 */
export async function disableMfa(input: {
  email: string;
  password: string;
  factorId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.password) return { ok: false, error: 'Enter your password to turn this off.' };
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: input.email.trim().toLowerCase(),
    password: input.password,
  });
  if (reauthError) return { ok: false, error: 'Password did not match.' };
  const { error } = await supabase.auth.mfa.unenroll({ factorId: input.factorId });
  if (error) {
    return { ok: false, error: 'Could not turn off the authenticator. Enter a fresh code first, then try again.' };
  }
  return { ok: true };
}
