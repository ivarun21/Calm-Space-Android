import { supabase } from '@/lib/supabase';
import { isAdminAccountEmail } from '@/lib/adminAccount';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';

export { isAdminAccount } from '@/lib/adminAccount';

export function isVerifiedAdminAccount(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
  profile: { id?: unknown; type?: unknown; email?: unknown } | null | undefined,
  authenticatedEmail?: string | null,
): boolean {
  if (!requestedId || requestedId !== authenticatedId) return false;
  // Dusre ki profile row kabhi saboot nahi banti.
  if (profile?.id && profile.id !== requestedId) return false;
  const authEmail = typeof authenticatedEmail === 'string'
    ? authenticatedEmail.trim()
    : '';
  // Asal Admin login ka auth email hi pakka saboot hai (Supabase
  // session se aata hai, type nahi dekha jata — role switch ke
  // baad bhi wahi account hai). Profile row load na ho, der se
  // aaye ya uski email purani/khaali ho, tab bhi Admin Overview
  // khulna chahiye; pehle profile email na milne par asal Admin
  // ko bhi "Support Team access required" dikh raha tha
  // (29 Dec 2026). Data ki asal rok server RLS hai.
  if (isAdminAccountEmail(authEmail)) return true;
  // Auth email mila hai par Admin wala nahi: dusra account hai,
  // type ADMIN ho tab bhi Admin nahi banta.
  if (authEmail !== '') return false;
  // Auth email hi na mila ho to profile row ka Admin email chahiye.
  return profile?.id === requestedId && isAdminAccountEmail(profile?.email);
}

export function isAllowedAdminRoleChange(
  requesterId: string | null | undefined,
  targetId: string | null | undefined,
  newType: string,
): boolean {
  return Boolean(requesterId && targetId && requesterId !== targetId &&
    ['STUDENT', 'PEER', 'EXPERT'].includes(newType));
}

export function isConfirmedAdminRoleUpdate(
  saved: { id?: unknown; type?: unknown } | null | undefined,
  targetId: string,
  newType: string,
): boolean {
  return Boolean(saved && targetId && saved.id === targetId && saved.type === newType);
}

/** Defense-in-depth: client checks never replace server-enforced ADMIN RLS/RPC rules.
 * Ek baar verify ho jaaye to 60 second tak wahi jawab chalta hai aur
 * ek saath aayi calls ek hi check share karti hain — pehle har fetch
 * se pehle aur baad mein 3-3 network roundtrip lagte the, isliye admin
 * panel slow khulta tha. Asli rok server RLS hai. */
const VERIFY_TTL_MS = 60_000;
let verified: { id: string; at: number } | null = null;
let inFlight: { id: string; promise: Promise<boolean> } | null = null;

export function verifyActiveAdminAccount(expectedId: string | null | undefined): Promise<boolean> {
  if (!expectedId) return Promise.resolve(false);
  if (verified?.id === expectedId && Date.now() - verified.at < VERIFY_TTL_MS) {
    return Promise.resolve(true);
  }
  if (inFlight?.id === expectedId) return inFlight.promise;
  const promise = (async (): Promise<boolean> => {
    try {
      // Timeout pakka: ye jaanch latke to role change ka button
      // hamesha band rehta tha, dobara try bhi nahi hota tha.
      const [identity, profile] = await Promise.all([
        withNetworkTimeout(supabase.auth.getUser(), AUTH_TIMEOUTS.guardMs, 'Admin check'),
        withNetworkTimeout(
          supabase.from('profiles').select('id, type, email').eq('id', expectedId).maybeSingle(),
          AUTH_TIMEOUTS.guardMs,
          'Admin check',
        ),
      ]);
      const ok = !identity.error && !profile.error &&
        isVerifiedAdminAccount(
          expectedId, identity.data.user?.id, profile.data,
          identity.data.user?.email,
        );
      if (ok) verified = { id: expectedId, at: Date.now() };
      else if (verified?.id === expectedId) verified = null;
      return ok;
    } catch {
      return false;
    } finally {
      if (inFlight?.id === expectedId) inFlight = null;
    }
  })();
  inFlight = { id: expectedId, promise };
  return promise;
}

export type AdminRequestStatus = 'approved' | 'pending' | 'rejected';

/**
 * Only a real status from the profile row may be shown. Profiles without
 * a request_status get null (no badge) instead of a fabricated APPROVED.
 */
export function normalizeAdminRequestStatus(value: unknown): AdminRequestStatus | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized === 'approved' || normalized === 'pending' || normalized === 'rejected'
    ? normalized
    : null;
}
