import { supabase } from '@/lib/supabase';
import { ADMIN_ACCOUNT_EMAIL } from '@/lib/adminUserManage';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';

const emailIsAdminAccount = (email: unknown): boolean =>
  typeof email === 'string' &&
  email.trim().toLowerCase() === ADMIN_ACCOUNT_EMAIL;

/**
 * Kya ye wahi ek Admin account hai? Email se pehchano, type se
 * nahi: panel check ke liye Admin apna role Student/Peer/Expert
 * kar le to bhi ye wahi account hai, isliye us par Block, Delete
 * ya Remove Authenticator kabhi nahi dikhna chahiye. Type ADMIN
 * ho to bhi Admin hi maano (email list mein na aaya ho to bhi
 * suraksha ke liye rok lagegi). Ye sirf rokne ke liye hai —
 * Admin hone ka saboot isVerifiedAdminAccount hai, ye nahi.
 */
export function isAdminAccount(
  target: { type?: unknown; email?: unknown } | null | undefined,
): boolean {
  if (!target) return false;
  return emailIsAdminAccount(target.email) || target.type === 'ADMIN';
}

export function isVerifiedAdminAccount(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
  profile: { id?: unknown; type?: unknown; email?: unknown } | null | undefined,
  authenticatedEmail?: string | null,
): boolean {
  if (!requestedId || requestedId !== authenticatedId ||
      profile?.id !== requestedId) {
    return false;
  }
  // Sirf type ADMIN hona kaafi nahi: wahi ek Admin account chahiye,
  // isliye profile email Admin account ka hona hi chahiye, aur auth
  // email mila ho to woh bhi wahi hona chahiye. Normal Admin login
  // (type ADMIN, dono email wahi) isse pass hota hai, aur panel
  // check ke liye role Student/Peer/Expert karne ke baad bhi wahi
  // account verify hota hai — type yahan jaan-boojh kar nahi dekha
  // jata. Dusra koi account, type ADMIN ho tab bhi, isse Admin
  // nahi banta.
  if (!emailIsAdminAccount(profile?.email)) return false;
  const authEmail = typeof authenticatedEmail === 'string'
    ? authenticatedEmail.trim()
    : '';
  return authEmail === '' || emailIsAdminAccount(authEmail);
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
