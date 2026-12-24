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
/** Session token ke andar wala assurance level, bina network.
 *  Sirf aal2 par bharosa hota hai: woh tabhi milta hai jab
 *  authenticator code verify ho chuka ho. */
export function tokenAssuranceLevel(
  accessToken: string | null | undefined,
): string | null {
  try {
    const payload = accessToken?.split('.')[1];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const claims = JSON.parse(globalThis.atob(padded)) as { aal?: unknown };
    return typeof claims.aal === 'string' ? claims.aal : null;
  } catch {
    return null;
  }
}

export function needsMfaChallenge(aal: {
  currentLevel: string | null | undefined;
  nextLevel: string | null | undefined;
} | null | undefined): boolean {
  if (!aal) return false;
  return aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2';
}

export type MfaGateDecision =
  | { status: 'clear' }
  | { status: 'challenge'; factorId: string }
  | { status: 'error' };

/**
 * Pure gate decision for the root layout. A failed status check is an
 * error state (retry / sign out), never a silent pass: if we cannot
 * tell whether a verified factor exists, protected screens stay shut.
 * "Needs challenge but no verified factor found" is likewise treated
 * as an error rather than waved through.
 */
export function decideMfaGate(state: {
  factors: MfaFactor[];
  needsChallenge: boolean;
  error: string | null;
}): MfaGateDecision {
  if (state.error) return { status: 'error' };
  if (!state.needsChallenge) return { status: 'clear' };
  const verified = state.factors.find((f) => f.status === 'verified');
  return verified ? { status: 'challenge', factorId: verified.id } : { status: 'error' };
}

export async function getMfaState(includeFactors = false): Promise<{
  factors: MfaFactor[];
  needsChallenge: boolean;
  error: string | null;
}> {
  try {
    // AAL session token se hi padha jata hai, network nahi lagta.
    // Zyadaatar user ke paas authenticator hai hi nahi, unke liye
    // listFactors ka network round trip har login par Home ko
    // rokta tha. Factor list sirf tab maango jab sach me
    // challenge chahiye. AAL na mile to fail-closed hi raho.
    const { data: aal, error: aalError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalError) {
      return { factors: [], needsChallenge: false, error: 'Authenticator status could not be loaded.' };
    }
    if (!includeFactors && !needsMfaChallenge(aal)) {
      return { factors: [], needsChallenge: false, error: null };
    }
    const { data: factorData, error: factorError } =
      await supabase.auth.mfa.listFactors();
    if (factorError) {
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
  const { factors, error: stateError } = await getMfaState(true);
  // Unknown factor status must not start a duplicate enrollment on top
  // of a factor we failed to see.
  if (stateError) return { ok: false, error: stateError };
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
 * factor, and we additionally re-check the account password so an
 * unlocked phone alone cannot strip the second factor.
 *
 * Order matters: signInWithPassword replaces the session with a fresh
 * aal1 one (the same downgrade lib/changePassword.ts avoids), so
 * unenrolling straight after it always failed — and left the session
 * at aal1 with the gate already marked checked. Instead: password
 * first, then a fresh OTP challenge to raise the new session back to
 * aal2, then unenroll. If the code is wrong the session stays aal1
 * and the root-layout gate (which re-checks on session change)
 * challenges again before protected screens render.
 */
export async function disableMfa(input: {
  email: string;
  password: string;
  factorId: string;
  code: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.password) return { ok: false, error: 'Enter your password to turn this off.' };
  // Validate the code format before the password sign-in so a typo
  // never downgrades the session in the first place.
  const checked = validateTotpCode(input.code);
  if (!checked.ok) return { ok: false, error: 'Enter the 6-digit code from your authenticator app.' };
  if (!input.factorId) return { ok: false, error: 'Authenticator not found. Please sign in again.' };
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: input.email.trim().toLowerCase(),
    password: input.password,
  });
  if (reauthError) return { ok: false, error: 'Password did not match.' };
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
    factorId: input.factorId,
    code: checked.value,
  });
  if (verifyError) {
    return { ok: false, error: 'That code did not match. Check your authenticator app and try again.' };
  }
  const { error } = await supabase.auth.mfa.unenroll({ factorId: input.factorId });
  if (error) {
    return { ok: false, error: 'Could not turn off the authenticator. Please try again.' };
  }
  return { ok: true };
}
